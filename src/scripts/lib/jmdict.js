// Shared by the expand-words and import-jlpt scripts: loading JMdict, turning a JMdict entry
// into a drill dictionary entry, and reading/writing src/data/dict/*.json.
//
// JMdict is © the Electronic Dictionary Research and Development Group, CC BY-SA 4.0
// (https://www.edrdg.org/edrdg/licence.html).

import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

import { deriveFurigana, formatDictionary, validateEntry, partOfSpeech } from "../../modules/words.js";
import { getAllConjugations } from "../../modules/questionBuilder.js";
import { isJapanese } from "wanakana";

export const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
export const CACHE_ROOT = join(ROOT, ".cache");
const DICT_DIR = join(ROOT, "src", "data", "dict");
const JMDICT_CACHE = join(CACHE_ROOT, "jmdict");
const RELEASES_API = "https://api.github.com/repos/scriptin/jmdict-simplified/releases/latest";

// JMdict part-of-speech tags this app can conjugate
const GODAN = new Set(["v5b", "v5g", "v5k", "v5m", "v5n", "v5r", "v5s", "v5t", "v5u"]);
const SPECIAL = {
	"v5k-s": { type: "irr_verb", group: "iku" },
	"v5u-s": { type: "irr_verb", group: "tou" },
	"v5r-i": { type: "irr_verb", group: "aru" },
	vk: { type: "irr_verb", group: "kuru" },
	"vs-i": { type: "irr_verb", group: "suru" },
	v1: { type: "ichidan" },
	"adj-i": { type: "i_adj" },
	"adj-ix": { type: "irr_adj" },
	"adj-na": { type: "na_adj" },
};
// Tags that look like verb/adjective classes but aren't conjugation classes: transitivity,
// noun-like adjectives that take の / と / no inflection, and "vs" (a noun that can take する)
const NOT_A_CLASS = new Set(["vt", "vi", "vs", "adj-no", "adj-t", "adj-f", "adj-pn"]);
// Written forms JMdict marks as rare, irregular, outdated, search-only, or with irregular
// okurigana ("io": 下る as a spelling of 下がる, which would clash with 下る くだる)
const SKIP_FORM_TAGS = new Set(["rK", "iK", "oK", "sK", "io", "ik", "ok", "sk"]);
export const HIRAGANA = /^[ぁ-ゖー]+$/;

function typeFromPos(posList) {
	for (const pos of posList) {
		if (GODAN.has(pos)) return { type: "godan" };
		if (SPECIAL[pos]) return SPECIAL[pos];
	}
	return null;
}

// ---------------------------------------------------------------------------
// Loading JMdict
// ---------------------------------------------------------------------------

async function downloadJmdict() {
	mkdirSync(JMDICT_CACHE, { recursive: true });
	console.log("Downloading JMdict (about 12 MB, once)...");
	const release = await (await fetch(RELEASES_API, { headers: { Accept: "application/vnd.github+json" } })).json();
	const asset = release.assets?.find((a) => /^jmdict-eng-\d.*\.json\.tgz$/.test(a.name));
	if (!asset) throw new Error("Could not find the jmdict-eng .json.tgz asset in the latest release");

	const archive = join(JMDICT_CACHE, asset.name);
	const response = await fetch(asset.browser_download_url);
	if (!response.ok) throw new Error(`Download failed: ${response.status} ${response.statusText}`);
	writeFileSync(archive, Buffer.from(await response.arrayBuffer()));
	execFileSync("tar", ["-xzf", archive, "-C", JMDICT_CACHE]);
}

/** Loads JMdict from `path`, or from the cache (downloading it the first time). */
export async function loadJmdict(path) {
	if (!path) {
		const find = () => readdirSync(JMDICT_CACHE).find((f) => /^jmdict-eng-.*\.json$/.test(f));
		if (!existsSync(JMDICT_CACHE) || !find()) await downloadJmdict();
		path = join(JMDICT_CACHE, find());
	}
	const data = JSON.parse(readFileSync(path, "utf8"));
	const byText = new Map();
	for (const entry of data.words) {
		for (const form of [...entry.kanji, ...entry.kana]) {
			if (!byText.has(form.text)) byText.set(form.text, []);
			byText.get(form.text).push(entry);
		}
	}
	return { version: data.version, dictDate: data.dictDate, byText };
}

// ---------------------------------------------------------------------------
// Building entries
// ---------------------------------------------------------------------------

const usable = (form) => !form.tags.some((t) => SKIP_FORM_TAGS.has(t));
const isCommon = (entry) => entry.kanji.some((k) => k.common) || entry.kana.some((k) => k.common);

function readingFor(entry, written, preferred) {
	const candidates = entry.kana.filter(
		(k) => usable(k) && HIRAGANA.test(k.text) && (k.appliesToKanji.includes("*") || k.appliesToKanji.includes(written))
	);
	return (
		candidates.find((k) => preferred?.includes(k.text)) ??
		candidates.find((k) => k.common) ??
		candidates[0]
	)?.text;
}

/**
 * A short English meaning for the drill card: up to three glosses, without "to " on verbs and
 * without asides like "(e.g. a coat)" or "(a cigarette, etc.)". Clarifying asides such as
 * "put on (one's head)" are kept, since they tell かぶる from 着る and 履く.
 */
export function meaningFrom(sense, isVerb, maxLength = 40) {
	const glosses = [
		...new Set(
			sense.gloss
				.map((g) => (isVerb ? g.text.replace(/^to /, "") : g.text))
				.map((t) => t.replace(/\s*\((?:e\.g\.|i\.e\.)[^)]*\)|\s*\([^)]*\betc\.\)/g, "").trim())
				.filter(Boolean)
		),
	].slice(0, 3);
	let meaning = glosses[0] ?? "";
	for (const gloss of glosses.slice(1)) {
		if (meaning.length + gloss.length + 2 > maxLength) break;
		meaning += ", " + gloss;
	}
	return meaning;
}

/**
 * Finds JMdict entries for a query. Returns { matches, unsupported }: matches are entries this
 * app can conjugate (best first); unsupported are verbs/adjectives in classes it can't (愛する: vs-s).
 *
 * Only an entry's first (primary) sense counts, so いかが ("how", with a rare adj-na sense later)
 * isn't imported as an adjective. With `strict`, the first sense's *first* tag must be a
 * conjugation class, which also skips nouns that can act as な-adjectives (大人, 黄色).
 */
function findCandidates(jmdict, query, { strict = false } = {}) {
	const matches = [];
	const unsupported = [];
	for (const entry of jmdict.byText.get(query) ?? []) {
		const primary = entry.sense[0];
		const info = typeFromPos(strict ? primary.partOfSpeech.slice(0, 1) : primary.partOfSpeech);
		if (info) {
			matches.push({ entry, sense: primary, info, suffix: "" });
		} else {
			// Archaic classes (v2*, v4*) are left out: they're homographs like いつ "when" / 何時 v2t-s
			const pos = primary.partOfSpeech.filter((p) => /^(v|adj)/.test(p) && !NOT_A_CLASS.has(p) && !/^v[24]/.test(p));
			if (pos.length && (!strict || pos.includes(primary.partOfSpeech[0]))) unsupported.push({ entry, pos });
		}
	}
	// Nouns that take する (勉強 -> 勉強する) are listed under the noun with the "vs" tag
	if (matches.length === 0 && unsupported.length === 0 && query.endsWith("する") && query.length > 2) {
		for (const entry of jmdict.byText.get(query.slice(0, -2)) ?? []) {
			const sense = entry.sense.find((s) => s.partOfSpeech.includes("vs"));
			if (sense) matches.push({ entry, sense, info: { type: "irr_verb", group: "suru" }, suffix: "する" });
		}
	}
	// Prefer an exact written-form match, then common words
	const rank = ({ entry }) =>
		(entry.kanji.some((k) => k.text === query || k.text + "する" === query) ? 0 : 2) + (isCommon(entry) ? 0 : 1);
	return { matches: matches.sort((a, b) => rank(a) - rank(b)), unsupported };
}

const usuallyKana = (entry) => entry.kanji.length === 0 || entry.sense.some((s) => s.misc.includes("uk"));

/** Short description of a JMdict entry for listing choices: "書く (write, compose)". */
function describe(entry) {
	const written = entry.kanji.find(usable)?.text ?? entry.kana[0].text;
	const glosses = entry.sense[0].gloss.slice(0, 2).map((g) => g.text.replace(/^to /, ""));
	return `${written} (${glosses.join(", ")})`;
}

function buildEntry(query, { entry, sense, info, suffix }, preferredReadings) {
	const stemQuery = suffix ? query.slice(0, -suffix.length) : query;
	const kanjiMatch = entry.kanji.find((k) => k.text === stemQuery);
	const kanaUsually = entry.sense.some((s) => s.misc.includes("uk"));

	// Show the standard spelling: the JLPT lists sometimes use dated okurigana (代る, 落す).
	// Prefer a common form sharing the query's kanji (代る -> 代わる rather than 替わる).
	const commonForms = entry.kanji
		.filter((k) => usable(k) && k.common)
		.sort((a, b) => Number(b.text[0] === stemQuery[0]) - Number(a.text[0] === stemQuery[0]));

	let written;
	if (kanjiMatch && usable(kanjiMatch) && (kanjiMatch.common || commonForms.length === 0)) written = kanjiMatch.text;
	else if (entry.kanji.length === 0 || (kanaUsually && !kanjiMatch)) written = stemQuery;
	else written = (commonForms[0] ?? entry.kanji.find(usable) ?? { text: stemQuery }).text;

	const isKanaWritten = entry.kana.some((k) => k.text === written);
	const reading = isKanaWritten ? written : readingFor(entry, written, preferredReadings);
	if (!reading || !HIRAGANA.test(reading)) {
		const error = new Error(
			/[\u30a1-\u30fa]/.test(reading ?? written) ? "katakana words aren't supported yet" : `no hiragana reading for ${written}`
		);
		error.reason = /[\u30a1-\u30fa]/.test(reading ?? written) ? "katakana" : "no-reading";
		throw error;
	}

	const word = written + suffix;
	const fullReading = reading + suffix;
	const result = {
		word,
		reading: fullReading,
		furigana: deriveFurigana(word, fullReading),
		type: info.type,
		meaning: meaningFrom(sense, partOfSpeech({ type: info.type }) === "verb"),
	};
	if (info.group) result.group = info.group;

	// Alternatives the answer box would reject (e.g. 𠮟る, whose kanji is outside the BMP) are left out
	const alternatives = isKanaWritten
		? []
		: entry.kanji
				.filter((k) => usable(k) && k.text !== written && isJapanese(k.text))
				.map((k) => k.text + suffix);
	if (alternatives.length) result.altSpellings = alternatives;
	if (isCommon(entry)) result.tags = ["common"];
	result.jmdict = entry.id;
	return result;
}

/**
 * Resolves a word to a drill dictionary entry, or throws an Error (with a `reason`) explaining why not.
 *   readings     narrows homophones: a JLPT row 書く/かく resolves to 書く
 *   strict       only entries whose primary sense is first and foremost a verb/adjective (bulk imports)
 *   preferUsual  a kana query picks the one common word normally written in kana (できる -> 出来る)
 * Returns { entry, others } where others are further matches worth mentioning.
 */
export function resolveWord(jmdict, query, { readings, strict = false, preferUsual = false } = {}) {
	let { matches, unsupported } = findCandidates(jmdict, query, { strict });
	if (readings?.length) {
		const hasReading = (e) => e.kana.some((k) => readings.includes(k.text));
		matches = matches.filter((m) => hasReading(m.entry));
		unsupported = unsupported.filter((u) => hasReading(u.entry));
	}

	const kanaQuery = HIRAGANA.test(query);
	if (kanaQuery && preferUsual && matches.length + unsupported.length > 1) {
		const usual = (m) => usuallyKana(m.entry) && isCommon(m.entry);
		if ([...matches, ...unsupported].filter(usual).length === 1) {
			matches = matches.filter(usual);
			unsupported = unsupported.filter(usual);
		}
	}

	const fail = (reason, message) => Object.assign(new Error(message), { reason });
	if (matches.length === 0) {
		if (unsupported.length) {
			const pos = [...new Set(unsupported.flatMap((u) => u.pos))].join(", ");
			throw fail("unsupported", `found, but its conjugation class (${pos}) isn't supported yet`);
		}
		throw fail("not-found", "not found as a verb or adjective");
	}

	// A kana query like かく matches several words (書く, 描く, 欠く, ...); don't guess
	if (kanaQuery && matches.length + unsupported.length > 1) {
		const options = [
			...matches.map((m) => describe(m.entry)),
			...unsupported.map((u) => `${describe(u.entry)} [unsupported: ${u.pos.join(", ")}]`),
		];
		throw fail("ambiguous", `ambiguous; type the written form instead:\n    ${options.join("\n    ")}`);
	}

	return {
		entry: buildEntry(query, matches[0], readings),
		others: matches.slice(1, 4).map((m) => `JMdict ${m.entry.id}: ${meaningFrom(m.sense, false)}`),
	};
}

/**
 * Identifies the JMdict entry for a word given its written forms and readings, whatever its part
 * of speech (the JLPT lists include nouns). Returns the entry id, or null unless exactly one fits:
 *   - a form written with kanji (有る, 綺麗) must be one of the entry's kanji forms;
 *   - a kana-only form (つまらない, りっぱ) must be the entry's usual written form (JMdict "uk"),
 *     or else compete with every entry that has that reading, so common homophones like はく
 *     (履く, 掃く, 吐く) stay unresolved;
 *   - the entry must have one of the readings;
 *   - with `type` (godan, i_adj, ...), the entry must conjugate as that type, which separates
 *     ある the verb from 或る "a certain", and いる (居る) from 要る;
 *   - if several entries still fit, the common one wins when there is exactly one
 *     (居る over the rare 癒る, 立派 over 立破).
 * A form ending in する also tries the noun before it (勉強する -> 勉強), without the type check.
 */
export function jmdictIdFor(jmdict, forms, readings, { type } = {}) {
	const found = new Map();
	const ofType = (entry) => !type || entry.sense.some((s) => typeFromPos(s.partOfSpeech)?.type === type);

	const tryForm = (form, formReadings, checkType) => {
		const kanaOnly = HIRAGANA.test(form) || /^[\u30a1-\u30fa\u30fc]+$/.test(form);
		const candidates = (jmdict.byText.get(form) ?? []).filter(
			(e) => e.kana.some((k) => formReadings.includes(k.text)) && (!checkType || ofType(e))
		);
		if (kanaOnly) {
			const usuallyKana = candidates.filter((e) => e.kanji.length === 0 || e.sense.some((s) => s.misc.includes("uk")));
			// Prefer entries usually written in kana; otherwise every entry with this reading competes
			// and the common-entry rule below decides (or leaves it unresolved)
			const chosen = usuallyKana.length ? usuallyKana : candidates;
			chosen.forEach((e) => found.set(e.id, e));
		} else {
			candidates.filter((e) => e.kanji.some((k) => k.text === form)).forEach((e) => found.set(e.id, e));
		}
	};

	for (const form of forms) tryForm(form, readings, true);
	if (found.size === 0) {
		for (const form of forms.filter((f) => f.endsWith("する") && f.length > 2)) {
			tryForm(form.slice(0, -2), readings.filter((r) => r.endsWith("する")).map((r) => r.slice(0, -2)), false);
		}
	}
	if (found.size === 1) return [...found.keys()][0];
	const common = [...found.values()].filter(isCommon);
	return common.length === 1 ? common[0].id : null;
}

/** Throws with a readable message if the app can't drill the entry; returns its question count. */
export function checkEntry(entry) {
	const problems = validateEntry(entry);
	if (problems.length) throw new Error(problems.join("; "));
	const questions = getAllConjugations(entry);
	for (const q of questions) {
		if (!q.validAnswers.length || q.validAnswers.some((a) => typeof a !== "string" || !a)) {
			throw new Error(`bad answers for ${q.type}`);
		}
	}
	return questions.length;
}

// ---------------------------------------------------------------------------
// The drill dictionaries
// ---------------------------------------------------------------------------

/**
 * Finds an existing entry for the same word, including other spellings: 有る when ある is already
 * in, or the same JMdict entry. Homophones (書く / 描く, both かく) and words that merely share a
 * spelling (下る くだる / 降る ふる) are different words.
 */
export function findDuplicate(entries, entry) {
	return entries.find(
		(e) =>
			(e.word === entry.word && e.reading === entry.reading) ||
			(entry.jmdict && e.jmdict === entry.jmdict) ||
			(e.type === entry.type &&
				// a kana-written entry for the same word (ある vs 有る)
				(e.word === entry.reading ||
					entry.word === e.reading ||
					// a shared spelling only counts with the same reading: 降る is a spelling of both
					// 下る (くだる) and 降る (ふる), which are different words
					(e.reading === entry.reading &&
						(e.altSpellings?.includes(entry.word) || entry.altSpellings?.includes(e.word)))))
	);
}

/**
 * Gives an entry an explicit id when an existing word has the same spelling but a different
 * reading (開く あく vs 開く ひらく), since the written form alone is the default key.
 */
export function withHomographId(entries, entry) {
	if (!entries.some((e) => e.word === entry.word)) return entry;
	const { word, reading, ...rest } = entry;
	return { word, reading, id: `${word}(${reading})`, ...rest };
}

/** Loads verbs.json and adjectives.json for editing. */
export function loadDictionaries() {
	const files = { verb: join(DICT_DIR, "verbs.json"), adjective: join(DICT_DIR, "adjectives.json") };
	const dicts = Object.fromEntries(
		Object.entries(files).map(([pos, file]) => [pos, JSON.parse(readFileSync(file, "utf8"))])
	);
	return {
		all: () => [...dicts.verb, ...dicts.adjective],
		add: (entry) => dicts[partOfSpeech(entry)].push(entry),
		/** Replaces entries in place (keeps file order); `update` returns the new entry. */
		update: (update) => {
			for (const pos of Object.keys(dicts)) dicts[pos] = dicts[pos].map(update);
		},
		save: () => {
			for (const [pos, file] of Object.entries(files)) writeFileSync(file, formatDictionary(dicts[pos]));
		},
	};
}
