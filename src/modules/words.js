// Word model for the dictionaries in data/dict/*.json.
//
// An entry looks like:
//   {
//     "word": "行く",                        written form; also the word's stable key unless "id" is set
//     "reading": "いく",                     hiragana reading
//     "furigana": [["行", "い"], ["く"]],    segments of `word`; [text, reading] for kanji, [text] for kana
//     "type": "irr_verb",                   godan | ichidan | irr_verb | i_adj | na_adj | irr_adj
//     "meaning": "go",
//     "group": "iku",                       optional: irregular rule key in irregularRules.json
//     "altSpellings": ["上る"],             optional: other accepted written forms
//     "excludeForms": ["potential"],        optional: form ids (data/forms.json) this word lacks
//     "tags": ["common"],                   optional: free-form labels
//     "jmdict": "1578850",                  optional: JMdict entry id the data came from
//     "id": "開く(ひらく)"                    optional: unique key, only needed for a homograph of
//                                           an existing word (開く あく / ひらく); see wordId()
//   }

import irregularRules from "../data/irregularRules.json" with { type: "json" };
import { getForm } from "./forms.js";

export const WORD_TYPES = Object.freeze({
	godan: "verb",
	ichidan: "verb",
	irr_verb: "verb",
	i_adj: "adjective",
	na_adj: "adjective",
	irr_adj: "adjective",
});

const OPTIONAL_FIELDS = ["id", "group", "altSpellings", "excludeForms", "tags", "jmdict"];
const KNOWN_FIELDS = new Set(["word", "reading", "furigana", "type", "meaning", ...OPTIONAL_FIELDS]);

const HIRAGANA = /^[ぁ-ゖー]+$/;
const HAS_KANA_ONLY = /^[ぁ-ゖァ-ヺー]+$/;

/** Part of speech ("verb" / "adjective") for an entry. */
export function partOfSpeech(entry) {
	return WORD_TYPES[entry.type];
}

/**
 * A word's unique, stable key (stats, scheduling). It's the written form, except for homographs,
 * which carry an explicit id such as "開く(ひらく)" so the earlier word keeps its existing key.
 */
export function wordId(entry) {
	return entry.id ?? entry.word;
}

/** Every accepted spelling of the dictionary form, reading first (what the IME produces by default). */
export function spellings(entry) {
	return [...new Set([entry.reading, entry.word, ...(entry.altSpellings ?? [])])];
}

function escapeHtml(text) {
	return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/**
 * Furigana markup for display. Uses <span class="rt"> rather than <rt> because <rt>
 * padding differs between browsers (see .rt in style.css).
 */
export function furiganaHtml(entry) {
	return entry.furigana
		.map(([text, reading]) =>
			reading === undefined
				? escapeHtml(text)
				: `<ruby>${escapeHtml(text)}<span class="rt">${escapeHtml(reading)}</span></ruby>`
		)
		.join("");
}

/**
 * Splits a written form into furigana segments by anchoring on its kana, e.g.
 *   deriveFurigana("持って行く", "もっていく") -> [["持", "も"], ["って"], ["行", "い"], ["く"]]
 * Consecutive kanji share one reading (勉強 -> べんきょう). Throws when the split is
 * ambiguous or impossible; such words need their furigana written by hand.
 */
export function deriveFurigana(word, reading) {
	const runs = word.match(/[ぁ-ゖァ-ヺー]+|[^ぁ-ゖァ-ヺー]+/g) ?? [];
	const isKana = (run) => HAS_KANA_ONLY.test(run);
	const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

	const pattern = (lazy) =>
		new RegExp("^" + runs.map((run) => (isKana(run) ? `(${escape(run)})` : lazy ? "(.+?)" : "(.+)")).join("") + "$");

	const lazy = reading.match(pattern(true));
	const greedy = reading.match(pattern(false));
	if (!lazy) {
		throw new Error(`Cannot align reading "${reading}" with "${word}"`);
	}
	if (lazy.slice(1).join("|") !== greedy.slice(1).join("|")) {
		throw new Error(`Ambiguous furigana for "${word}" (${reading}); write "furigana" by hand`);
	}
	return runs.map((run, i) => (isKana(run) ? [run] : [run, lazy[i + 1]]));
}

/** Returns a list of problems with an entry; empty when it is valid. */
export function validateEntry(entry) {
	const problems = [];
	const where = entry?.word ?? JSON.stringify(entry);

	for (const field of ["word", "reading", "furigana", "type", "meaning"]) {
		if (entry[field] === undefined || entry[field] === "") problems.push(`missing "${field}"`);
	}
	for (const field of Object.keys(entry)) {
		if (!KNOWN_FIELDS.has(field)) problems.push(`unknown field "${field}"`);
	}
	if (problems.length) return problems.map((p) => `${where}: ${p}`);

	if (!WORD_TYPES[entry.type]) problems.push(`unknown type "${entry.type}"`);
	if (!HIRAGANA.test(entry.reading)) problems.push(`reading "${entry.reading}" is not hiragana`);

	if (!Array.isArray(entry.furigana) || entry.furigana.some((s) => !Array.isArray(s) || s.length < 1 || s.length > 2)) {
		problems.push("furigana must be a list of [text] or [text, reading] segments");
	} else {
		const text = entry.furigana.map(([t]) => t).join("");
		const read = entry.furigana.map(([t, r]) => r ?? t).join("");
		if (text !== entry.word) problems.push(`furigana spells "${text}", not "${entry.word}"`);
		if (read !== entry.reading) problems.push(`furigana reads "${read}", not "${entry.reading}"`);
	}

	if (entry.id !== undefined && (entry.id === entry.word || entry.id.includes(":"))) {
		problems.push(`id "${entry.id}" must differ from the word and contain no ":"`);
	}
	if (entry.group !== undefined && !irregularRules[entry.group]) {
		problems.push(`group "${entry.group}" is not a rule in irregularRules.json`);
	}
	for (const id of entry.excludeForms ?? []) {
		if (!getForm(id)) problems.push(`excludeForms: "${id}" is not a form id in forms.json`);
	}
	for (const field of ["altSpellings", "excludeForms", "tags"]) {
		if (entry[field] !== undefined && !Array.isArray(entry[field])) problems.push(`"${field}" must be a list`);
	}

	return problems.map((p) => `${where}: ${p}`);
}

/** Serializes a dictionary with one entry per line, which keeps diffs readable. */
export function formatDictionary(entries) {
	return "[\n" + entries.map((e) => "  " + JSON.stringify(e)).join(",\n") + "\n]\n";
}
