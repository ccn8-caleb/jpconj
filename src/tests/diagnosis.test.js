import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { diagnose, DIAGNOSIS_KINDS } from "../modules/diagnosis.js";
import { getAllConjugations } from "../modules/questionBuilder.js";
import { wordData } from "../data/dict/index.js";

const all = [...wordData.verbs, ...wordData.adjectives];
const word = (w) => {
	const entry = all.find((e) => e.word === w && !e.id);
	assert.ok(entry, `${w} not in the dictionary`);
	return entry;
};
/** The real question the drill would ask, e.g. question("書く", "Past", true, false). */
function question(w, type, affirmative, polite) {
	const entry = word(w);
	const q = getAllConjugations(entry).find((c) => c.type === type && c.affirmative === affirmative && c.polite === polite);
	assert.ok(q, `${w} ${type} ${affirmative}/${polite} isn't asked`);
	return [entry, q];
}
const check = (w, type, aff, pol, answer) => diagnose(...question(w, type, aff, pol), answer);

describe("Diagnosis", () => {
	test("a correct answer, in any accepted spelling", () => {
		assert.deepEqual(check("書く", "Past", true, true, "かきました"), { correct: true });
		assert.deepEqual(check("書く", "Past", true, true, "書きました"), { correct: true });
	});

	test("katakana instead of hiragana", () => {
		assert.equal(check("書く", "Present", true, true, "カキマス").kind, "katakana");
	});

	test("the dictionary form, not conjugated", () => {
		assert.equal(check("書く", "Present", false, false, "書く").kind, "unchanged");
	});

	test("politeness and polarity slips", () => {
		assert.deepEqual(check("書く", "Past", true, true, "書いた"), {
			correct: false,
			kind: "variant",
			detail: { affirmative: true, polite: false, politeness: true, polarity: false },
		});
		const polarity = check("書く", "Past", false, true, "書きました");
		assert.deepEqual([polarity.kind, polarity.detail.polarity, polarity.detail.politeness], ["variant", true, false]);
		const both = check("食べる", "Present", false, true, "食べる");
		assert.equal(both.kind, "unchanged", "the plain affirmative present is the dictionary form");
		const plainNegative = check("食べる", "Past", true, true, "食べなかった");
		assert.deepEqual([plainNegative.detail.polarity, plainNegative.detail.politeness], [true, true]);
	});

	test("another form: passive for potential", () => {
		assert.deepEqual(check("書く", "Potential", true, false, "書かれる").detail, {
			formId: "passive",
			affirmative: true,
			polite: false,
		});
	});

	test("the wrong verb class", () => {
		// 帰る is an う-verb that looks like a る-verb
		assert.deepEqual(check("帰る", "Present", true, true, "帰ます"), { correct: false, kind: "verb-class", detail: { treatedAs: "ichidan" } });
		assert.deepEqual(check("食べる", "Present", false, false, "食べらない").detail, { treatedAs: "godan" });
		// Irregular verbs conjugated as if regular
		assert.equal(check("来る", "Present", false, false, "くない").kind, "verb-class");
		assert.equal(check("する", "Potential", true, false, "すれる").kind, "verb-class");
	});

	test("the wrong て/た sound change, or the ます-stem", () => {
		assert.deepEqual(check("書く", "て-form", null, null, "書って").detail, { used: "って", expected: "いて" });
		assert.deepEqual(check("飲む", "て-form", null, null, "のみて").detail, { used: "masu-stem", expected: "んで" });
		assert.deepEqual(check("書く", "Past", true, false, "書きた").detail, { used: "masu-stem", expected: "いた" });
		assert.deepEqual(check("話す", "Past", true, false, "話った").detail, { used: "った", expected: "した" });
		// 行く is irregular only in its て/た forms; the ます-stem mistake is still recognised
		assert.deepEqual(check("行く", "て-form", null, null, "いきて").detail, { used: "masu-stem", expected: "って" });
	});

	test("the wrong godan vowel row", () => {
		assert.deepEqual(check("書く", "Present", false, false, "書きない"), {
			correct: false,
			kind: "vowel-row",
			detail: { used: "i", expected: "a" },
		});
		assert.deepEqual(check("待つ", "Passive", true, false, "まちれる").detail, { used: "i", expected: "a" });
	});

	test("い/な adjective rules swapped", () => {
		assert.deepEqual(check("高い", "Present", false, false, "高いじゃない").detail, { treatedAs: "na_adj" });
		// きれい ends in い but is a な-adjective
		assert.deepEqual(check("きれい", "Present", false, false, "きれくない").detail, { treatedAs: "i_adj" });
		// いい conjugated like a regular い-adjective
		assert.deepEqual(check("いい", "Present", false, false, "いくない").detail, { treatedAs: "i_adj" });
	});

	test("a typo, compared in hiragana", () => {
		assert.deepEqual(check("書く", "Past", true, true, "かきまいた").detail, { closest: "かきました" });
	});

	test("anything else is unknown", () => {
		assert.equal(check("書く", "Past", true, true, "ねこ").kind, "unknown");
	});

	test("kinds are only ever from the documented list", () => {
		const answers = ["ああ", "かかない", "かいて", "かく", "カク", "かかれる", "かけ", "かこう", "かきます", "かかせる"];
		for (const entry of all.slice(0, 120)) {
			for (const q of getAllConjugations(entry).slice(0, 6)) {
				for (const a of answers) {
					const result = diagnose(entry, q, a);
					assert.ok(result.correct || DIAGNOSIS_KINDS.includes(result.kind), `${entry.word}: ${result.kind}`);
				}
			}
		}
	});
});
