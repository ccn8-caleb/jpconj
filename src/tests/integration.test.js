import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { isJapanese } from "wanakana";

import { CONJUGATION_TYPES } from "../constants.js";
import { wordData } from "../data/dict/index.js";
import { getAllConjugations, getSubConjugationForm, toHiragana, toKanjiPlusHiragana } from "../modules/questionBuilder.js";
import { conjugateVerb, conjugateAdjective } from "../modules/conjEngine.js";

// Every question the app can ask, for every word in the dictionary, must have
// well-formed accepted answers. This is the guard against regressions like
// "[object Object]" answers or irregular rules leaking onto regular verbs.

const allWords = [...wordData.verbs, ...wordData.adjectives];
const label = (w, c) =>
	`${toKanjiPlusHiragana(w.kanji)} (${w.type}) ${c.type} aff=${c.affirmative} pol=${c.polite}`;

describe("Question builder — whole dictionary", () => {
	for (const word of allWords) {
		test(toKanjiPlusHiragana(word.kanji), () => {
			const conjugations = getAllConjugations(word);
			assert.ok(conjugations.length > 0, "word produced no questions");

			const seen = new Set();
			for (const c of conjugations) {
				const id = `${c.type}|${c.affirmative}|${c.polite}`;
				assert.ok(!seen.has(id), `duplicate question ${label(word, c)}`);
				seen.add(id);

				assert.ok(Array.isArray(c.validAnswers) && c.validAnswers.length > 0, `no answers: ${label(word, c)}`);
				assert.equal(new Set(c.validAnswers).size, c.validAnswers.length, `duplicate answers: ${label(word, c)}`);

				for (const ans of c.validAnswers) {
					assert.equal(typeof ans, "string", `non-string answer: ${label(word, c)}`);
					assert.ok(isJapanese(ans), `non-Japanese answer "${ans}": ${label(word, c)}`);
				}

				// An all-hiragana answer must always be accepted, since that's what the IME produces by default
				assert.ok(
					c.validAnswers.some((a) => /^[぀-ゟ]+$/.test(a)),
					`no all-hiragana answer: ${label(word, c)}`
				);
			}
		});
	}

	test("volitional questions are asked in both politeness levels", () => {
		const taberu = wordData.verbs.find((w) => toHiragana(w.kanji) === "たべる");
		const vol = getAllConjugations(taberu).filter((c) => c.type === CONJUGATION_TYPES.volitional);
		assert.deepEqual(
			vol.map((c) => [c.polite, c.validAnswers]),
			[
				[true, ["たべましょう", "食べましょう"]],
				[false, ["たべよう", "食べよう"]],
			]
		);
	});
});

describe("Sub-conjugation form hints", () => {
	const potentialOf = (kana) => {
		const wordJSON = wordData.verbs.find((w) => toHiragana(w.kanji) === kana);
		const conjugation = getAllConjugations(wordJSON).find(
			(c) => c.type === CONJUGATION_TYPES.potential && c.affirmative && !c.polite
		);
		return { wordJSON, conjugation };
	};

	test("flags ら-omitted potentials for ichidan verbs and 来る", () => {
		assert.equal(getSubConjugationForm(potentialOf("たべる"), "食べれる"), "ら-omitted short form");
		assert.equal(getSubConjugationForm(potentialOf("たべる"), "たべれる"), "ら-omitted short form");
		assert.equal(getSubConjugationForm(potentialOf("くる"), "これる"), "ら-omitted short form");
	});

	test("returns null for the standard form", () => {
		assert.equal(getSubConjugationForm(potentialOf("たべる"), "食べられる"), null);
		assert.equal(getSubConjugationForm(potentialOf("かく"), "書ける"), null);
	});
});

describe("Engine rejects requests it cannot answer", () => {
	test("standard forms without a form-only variant throw instead of returning garbage", () => {
		assert.throws(() => conjugateVerb("食べる", "ichidan", CONJUGATION_TYPES.present, null, null));
		assert.throws(() => conjugateAdjective("高い", "i_adj", CONJUGATION_TYPES.past, null, null));
	});

	test("an irregular verb with no matching rule throws", () => {
		assert.throws(() => conjugateVerb("ほげる", "irr_verb", CONJUGATION_TYPES.present, true, true));
	});

	test("irregular suffix rules do not apply to regular verbs", () => {
		assert.equal(conjugateVerb("つくる", "godan", CONJUGATION_TYPES.past, true, false), "つくった");
		assert.equal(conjugateVerb("おこる", "godan", CONJUGATION_TYPES.te, null, null), "おこって");
		assert.equal(conjugateVerb("こする", "godan", CONJUGATION_TYPES.present, true, true), "こすります");
	});
});
