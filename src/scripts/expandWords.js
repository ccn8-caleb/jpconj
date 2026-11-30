#!/usr/bin/env node
// Adds words to the drill dictionaries (src/data/dict/*.json) from JMdict.
//
//   npm run expand-words -- 書く 勉強する かわいい
//   npm run expand-words -- --dry-run 書く          print the entries without writing
//   npm run expand-words -- --jmdict ./jmdict-eng.json 書く
//
// Without --jmdict, the latest English JMdict release from scriptin/jmdict-simplified is
// downloaded once into .cache/jmdict/. Every new entry is validated and conjugated in every
// drilled form before it is written; words that can't be handled are reported and skipped.
//
// JMdict is © the Electronic Dictionary Research and Development Group, CC BY-SA 4.0
// (https://www.edrdg.org/edrdg/licence.html).

import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

import { deriveFurigana, formatDictionary, validateEntry, partOfSpeech } from "../modules/words.js";
import { getAllConjugations } from "../modules/questionBuilder.js";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const DICT_DIR = join(ROOT, "src", "data", "dict");
const CACHE_DIR = join(ROOT, ".cache", "jmdict");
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
// Written forms JMdict marks as rare, irregular, outdated or search-only
const SKIP_FORM_TAGS = new Set(["rK", "iK", "oK", "sK", "ik", "ok", "sk"]);
const HIRAGANA = /^[ぁ-ゖー]+$/;

// Tags that look like verb/adjective classes but aren't conjugation classes
// (transitivity, and noun-like adjectives that take の / と / no inflection)
const NOT_A_CLASS = new Set(["vt", "vi", "adj-no", "adj-t", "adj-f", "adj-pn"]);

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
	mkdirSync(CACHE_DIR, { recursive: true });
	console.log("Downloading JMdict (about 12 MB, once)...");
	const release = await (await fetch(RELEASES_API, { headers: { Accept: "application/vnd.github+json" } })).json();
	const asset = release.assets?.find((a) => /^jmdict-eng-\d.*\.json\.tgz$/.test(a.name));
	if (!asset) throw new Error("Could not find the jmdict-eng .json.tgz asset in the latest release");

	const archive = join(CACHE_DIR, asset.name);
	const response = await fetch(asset.browser_download_url);
	if (!response.ok) throw new Error(`Download failed: ${response.status} ${response.statusText}`);
	writeFileSync(archive, Buffer.from(await response.arrayBuffer()));
	execFileSync("tar", ["-xzf", archive, "-C", CACHE_DIR]);
}

async function loadJmdict(path) {
	if (!path) {
		const find = () => readdirSync(CACHE_DIR).find((f) => /^jmdict-eng-.*\.json$/.test(f));
		if (!existsSync(CACHE_DIR) || !find()) await downloadJmdict();
		path = join(CACHE_DIR, find());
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

function readingFor(entry, written) {
	const candidates = entry.kana.filter(
		(k) => usable(k) && HIRAGANA.test(k.text) && (k.appliesToKanji.includes("*") || k.appliesToKanji.includes(written))
	);
	return (candidates.find((k) => k.common) ?? candidates[0])?.text;
}

function meaningFrom(sense, isVerb) {
	return sense.gloss
		.slice(0, 3)
		.map((g) => (isVerb ? g.text.replace(/^to /, "") : g.text))
		.join(", ");
}

/**
 * Finds JMdict entries for a query. Returns { matches, unsupported }: matches are entries this
 * app can conjugate (best first); unsupported are verbs/adjectives in classes it can't (愛する: vs-s).
 */
function findCandidates(jmdict, query) {
	const matches = [];
	const unsupported = [];
	for (const entry of jmdict.byText.get(query) ?? []) {
		const sense = entry.sense.find((s) => typeFromPos(s.partOfSpeech));
		if (sense) {
			matches.push({ entry, sense, info: typeFromPos(sense.partOfSpeech), suffix: "" });
		} else {
			const pos = [...new Set(entry.sense.flatMap((s) => s.partOfSpeech))].filter(
				(p) => /^(v|adj)/.test(p) && !NOT_A_CLASS.has(p)
			);
			if (pos.length) unsupported.push({ entry, pos });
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

/** Short description of a JMdict entry for listing choices: "書く (write, compose)". */
function describe(entry) {
	const written = entry.kanji.find(usable)?.text ?? entry.kana[0].text;
	const glosses = entry.sense[0].gloss.slice(0, 2).map((g) => g.text.replace(/^to /, ""));
	return `${written} (${glosses.join(", ")})`;
}

function buildEntry(query, { entry, sense, info, suffix }) {
	const stemQuery = suffix ? query.slice(0, -suffix.length) : query;
	const kanjiMatch = entry.kanji.find((k) => k.text === stemQuery);
	const usuallyKana = entry.sense.some((s) => s.misc.includes("uk"));

	let written;
	if (kanjiMatch) written = kanjiMatch.text;
	else if (entry.kanji.length === 0 || usuallyKana) written = stemQuery;
	else written = (entry.kanji.find((k) => usable(k) && k.common) ?? entry.kanji.find(usable) ?? { text: stemQuery }).text;

	const isKanaWritten = entry.kana.some((k) => k.text === written);
	const reading = isKanaWritten ? written : readingFor(entry, written);
	if (!reading) throw new Error(`no hiragana reading for ${written}`);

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

	const alternatives = entry.kanji
		.filter((k) => usable(k) && k.text !== written && (isKanaWritten ? false : true))
		.map((k) => k.text + suffix);
	if (alternatives.length) result.altSpellings = alternatives;
	if (isCommon(entry)) result.tags = ["common"];
	result.jmdict = entry.id;
	return result;
}

/** Throws with a readable message if the app can't drill the entry. */
function checkEntry(entry) {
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
// Main
// ---------------------------------------------------------------------------

async function main() {
	const args = process.argv.slice(2);
	const dryRun = args.includes("--dry-run");
	const jmdictFlag = args.indexOf("--jmdict");
	const jmdictPath = jmdictFlag >= 0 ? args[jmdictFlag + 1] : null;
	const queries = args.filter((a, i) => !a.startsWith("--") && !(jmdictFlag >= 0 && i === jmdictFlag + 1));

	if (queries.length === 0) {
		console.log("Usage: npm run expand-words -- [--dry-run] [--jmdict file.json] <word> [<word> ...]");
		process.exit(1);
	}

	const dicts = {
		verb: { file: join(DICT_DIR, "verbs.json") },
		adjective: { file: join(DICT_DIR, "adjectives.json") },
	};
	for (const d of Object.values(dicts)) d.entries = JSON.parse(readFileSync(d.file, "utf8"));
	// Note: homophones such as 書く and 描く (both かく) are different words, so readings alone don't make a duplicate
	const allEntries = () => Object.values(dicts).flatMap((d) => d.entries);

	const jmdict = await loadJmdict(jmdictPath);
	console.log(`JMdict ${jmdict.version} (${jmdict.dictDate})\n`);

	let added = 0;
	for (const query of queries) {
		try {
			const { matches, unsupported } = findCandidates(jmdict, query);
			if (matches.length === 0) {
				if (unsupported.length) {
					const pos = [...new Set(unsupported.flatMap((u) => u.pos))].join(", ");
					throw new Error(`found, but its conjugation class (${pos}) isn't supported yet`);
				}
				throw new Error("not found as a verb or adjective");
			}

			// A kana query like かく matches several words (書く, 描く, 欠く, ...); don't guess
			const isKanaQuery = HIRAGANA.test(query);
			if (isKanaQuery && matches.length + unsupported.length > 1) {
				const options = [
					...matches.map((m) => describe(m.entry)),
					...unsupported.map((u) => `${describe(u.entry)} [unsupported: ${u.pos.join(", ")}]`),
				];
				throw new Error(`ambiguous; type the written form instead:\n    ${options.join("\n    ")}`);
			}

			const entry = buildEntry(query, matches[0]);
			// Same word under another spelling: 有る when ある is already in, or the same JMdict entry
			const duplicate = allEntries().find(
				(e) =>
					e.word === entry.word ||
					(entry.jmdict && e.jmdict === entry.jmdict) ||
					(e.type === entry.type &&
						(e.word === entry.reading ||
							entry.word === e.reading ||
							e.altSpellings?.includes(entry.word) ||
							entry.altSpellings?.includes(e.word)))
			);
			if (duplicate) {
				console.log(`- ${query}: already in the dictionary as ${duplicate.word}`);
				continue;
			}
			const count = checkEntry(entry);

			const pos = partOfSpeech(entry);
			dicts[pos].entries.push(entry);
			added++;
			console.log(`+ ${entry.word} (${entry.reading}) ${entry.type}: ${entry.meaning}  [${count} questions, JMdict ${entry.jmdict}]`);
			if (dryRun) console.log("  " + JSON.stringify(entry));
			for (const other of matches.slice(1, 4)) {
				console.log(`  also matched JMdict ${other.entry.id}: ${meaningFrom(other.sense, false)}`);
			}
		} catch (err) {
			console.log(`! ${query}: ${err.message}`);
		}
	}

	if (dryRun) {
		console.log(`\nDry run: ${added} word(s) would be added.`);
		return;
	}
	for (const d of Object.values(dicts)) writeFileSync(d.file, formatDictionary(d.entries));
	console.log(`\nAdded ${added} word(s). Review the diff, then run npm test.`);
}

main().catch((err) => {
	console.error(err);
	process.exit(1);
});
