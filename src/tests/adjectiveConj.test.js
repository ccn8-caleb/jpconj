import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { conjugateAdjective } from "../modules/conjEngine.js";
import { CONJUGATION_TYPES } from "../constants.js";

describe("Adjective Conjugations — Comprehensive Coverage", () => {

	describe("i-Adjectives (高い / 安い)", () => {
		test("Present (Affirmative & Negative, Plain & Polite)", () => {
			assert.equal(conjugateAdjective("高い", "i_adj", CONJUGATION_TYPES.present, true, false), "高い");
			assert.equal(conjugateAdjective("高い", "i_adj", CONJUGATION_TYPES.present, true, true), "高いです");
			assert.equal(conjugateAdjective("高い", "i_adj", CONJUGATION_TYPES.present, false, false), "高くない");
			assert.deepEqual(
				conjugateAdjective("高い", "i_adj", CONJUGATION_TYPES.present, false, true),
				["高くないです", "高くありません"]
			);
		});

		test("Past (Affirmative & Negative, Plain & Polite)", () => {
			assert.equal(conjugateAdjective("高い", "i_adj", CONJUGATION_TYPES.past, true, false), "高かった");
			assert.equal(conjugateAdjective("高い", "i_adj", CONJUGATION_TYPES.past, true, true), "高かったです");
			assert.equal(conjugateAdjective("高い", "i_adj", CONJUGATION_TYPES.past, false, false), "高くなかった");
			assert.deepEqual(
				conjugateAdjective("高い", "i_adj", CONJUGATION_TYPES.past, false, true),
				["高くなかったです", "高くありませんでした"]
			);
		});

		test("Te-form & Adverbial", () => {
			assert.equal(conjugateAdjective("高い", "i_adj", CONJUGATION_TYPES.te, null, null), "高くて");
			assert.equal(conjugateAdjective("高い", "i_adj", "adverb", null, null), "高く");
		});
	});

	describe("na-Adjectives (静か / 有名)", () => {
		test("Present (Affirmative & Negative, Plain & Polite)", () => {
			assert.equal(conjugateAdjective("静か", "na_adj", CONJUGATION_TYPES.present, true, false), "静かだ");
			assert.equal(conjugateAdjective("静か", "na_adj", CONJUGATION_TYPES.present, true, true), "静かです");
			assert.deepEqual(
				conjugateAdjective("静か", "na_adj", CONJUGATION_TYPES.present, false, false),
				["静かじゃない", "静かではない"]
			);
			assert.deepEqual(
				conjugateAdjective("静か", "na_adj", CONJUGATION_TYPES.present, false, true),
				["静かじゃないです", "静かじゃありません", "静かではないです", "静かではありません"]
			);
		});

		test("Past (Affirmative & Negative, Plain & Polite)", () => {
			assert.equal(conjugateAdjective("静か", "na_adj", CONJUGATION_TYPES.past, true, false), "静かだった");
			assert.equal(conjugateAdjective("静か", "na_adj", CONJUGATION_TYPES.past, true, true), "静かでした");
			assert.deepEqual(
				conjugateAdjective("静か", "na_adj", CONJUGATION_TYPES.past, false, false),
				["静かじゃなかった", "静かではなかった"]
			);
			assert.deepEqual(
				conjugateAdjective("静か", "na_adj", CONJUGATION_TYPES.past, false, true),
				["静かじゃなかったです", "静かじゃありませんでした", "静かではなかったです", "静かではありませんでした"]
			);
		});

		test("Te-form & Adverbial", () => {
			assert.equal(conjugateAdjective("静か", "na_adj", CONJUGATION_TYPES.te, null, null), "静かで");
			assert.equal(conjugateAdjective("静か", "na_adj", "adverb", null, null), "静かに");
		});
	});

	// いい is accepted in both its kana (よ-) and kanji (良-) spellings, as in the original app
	describe("Irregular Adjectives (いい / 良い / かっこいい)", () => {
		test("Present", () => {
			assert.deepEqual(conjugateAdjective("いい", "irr_adj", CONJUGATION_TYPES.present, true, false), ["いい", "良い"]);
			assert.deepEqual(conjugateAdjective("いい", "irr_adj", CONJUGATION_TYPES.present, true, true), ["いいです", "良いです"]);
			assert.deepEqual(conjugateAdjective("いい", "irr_adj", CONJUGATION_TYPES.present, false, false), ["よくない", "良くない"]);
			assert.deepEqual(
				conjugateAdjective("いい", "irr_adj", CONJUGATION_TYPES.present, false, true),
				["よくないです", "よくありません", "良くないです", "良くありません"]
			);
		});

		test("Past", () => {
			assert.deepEqual(conjugateAdjective("いい", "irr_adj", CONJUGATION_TYPES.past, true, false), ["よかった", "良かった"]);
			assert.deepEqual(conjugateAdjective("良い", "irr_adj", CONJUGATION_TYPES.past, true, false), ["よかった", "良かった"]);
			assert.deepEqual(conjugateAdjective("いい", "irr_adj", CONJUGATION_TYPES.past, true, true), ["よかったです", "良かったです"]);
			assert.deepEqual(conjugateAdjective("いい", "irr_adj", CONJUGATION_TYPES.past, false, false), ["よくなかった", "良くなかった"]);
			assert.deepEqual(
				conjugateAdjective("いい", "irr_adj", CONJUGATION_TYPES.past, false, true),
				["よくなかったです", "よくありませんでした", "良くなかったです", "良くありませんでした"]
			);
		});

		test("Te-form & Adverbial", () => {
			assert.deepEqual(conjugateAdjective("いい", "irr_adj", CONJUGATION_TYPES.te, null, null), ["よくて", "良くて"]);
			assert.deepEqual(conjugateAdjective("良い", "irr_adj", "adverb", null, null), ["よく", "良く"]);
		});

		test("Compounds keep their prefix (かっこいい)", () => {
			assert.deepEqual(conjugateAdjective("かっこいい", "irr_adj", CONJUGATION_TYPES.past, true, false), ["かっこよかった", "かっこ良かった"]);
			assert.deepEqual(conjugateAdjective("かっこいい", "irr_adj", "adverb", null, null), ["かっこよく", "かっこ良く"]);
		});

		test("Regular adjectives ending in いい are not treated as irregular (かわいい)", () => {
			assert.equal(conjugateAdjective("かわいい", "i_adj", CONJUGATION_TYPES.past, true, false), "かわいかった");
		});
	});

});