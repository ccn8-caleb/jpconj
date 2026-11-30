import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
	wordLevel,
	keepsWord,
	formsUpToLevel,
	formLevels,
	countWordsByLevel,
	WORD_LEVEL_SETTING_KEYS,
} from "../modules/levels.js";
import { FORMS } from "../modules/forms.js";
import { maxScoreIndexFor } from "../modules/scores.js";
import { orderedMaxScoreSettings } from "../constants.js";
import { wordData } from "../data/dict/index.js";

const indexHtml = readFileSync(new URL("../index.html", import.meta.url), "utf8");

describe("Word levels", () => {
	test("read from jlpt-nX tags", () => {
		assert.equal(wordLevel({ tags: ["common", "jlpt-n4"] }), 4);
		assert.equal(wordLevel({ tags: ["common"] }), null);
		assert.equal(wordLevel({}), null);
	});

	test("the filter keeps words whose level is on, and treats missing settings as on", () => {
		const n5 = { tags: ["jlpt-n5"] };
		const unlisted = { word: "寛ぐ" };
		assert.equal(keepsWord({ jlptn5: true }, n5), true);
		assert.equal(keepsWord({ jlptn5: false }, n5), false);
		assert.equal(keepsWord({}, n5), true);
		assert.equal(keepsWord({ jlptnone: false }, unlisted), false);
	});

	test("counts cover every dictionary word", () => {
		const all = [...wordData.verbs, ...wordData.adjectives];
		const counts = countWordsByLevel(all);
		assert.deepEqual(Object.keys(counts), [...WORD_LEVEL_SETTING_KEYS]);
		assert.equal(Object.values(counts).reduce((a, b) => a + b), all.length);
	});

	for (const key of WORD_LEVEL_SETTING_KEYS) {
		test(`${key} has a checkbox in index.html`, () => {
			assert.match(indexHtml, new RegExp(`name="${key}"`));
		});
	}
});

describe("Conjugation levels", () => {
	test("every form has a JLPT level", () => {
		for (const form of FORMS) {
			assert.ok([1, 2, 3, 4, 5].includes(form.jlpt), `${form.id} needs "jlpt": 1-5 in forms.json`);
		}
	});

	test("'up to N5' keeps only N5 forms; 'up to N4' adds the N4 ones", () => {
		const ids = (forms) => forms.map((f) => f.id);
		assert.deepEqual(ids(formsUpToLevel("verb", 5)), ["present", "past", "te"]);
		assert.deepEqual(ids(formsUpToLevel("verb", 4)), [
			"present", "past", "te", "volitional", "passive", "causative", "potential", "imperative", "causativePassive",
		]);
		assert.deepEqual(formLevels("verb"), [5, 4]);
		assert.deepEqual(formLevels("adjective"), [5]);
	});

	test("the options screen has preset containers", () => {
		assert.match(indexHtml, /id="verb-jlpt-presets"/);
		assert.match(indexHtml, /id="adjective-jlpt-presets"/);
	});
});

describe("Max-streak index", () => {
	// The index as computed before JLPT settings existed: one bit per setting, set when truthy.
	const ORIGINAL_SETTINGS = orderedMaxScoreSettings.filter((s) => !s.startsWith("!"));
	function originalIndex(settings) {
		let bit = 1n;
		let index = 0n;
		for (const name of ORIGINAL_SETTINGS) {
			if (settings[name]) index |= bit;
			bit <<= 1n;
		}
		return index.toString();
	}
	const someSettings = {
		verbu: true, verbru: false, verbirregular: true, verbpresent: true, verbpast: true, verbte: false,
		verbaffirmative: true, verbnegative: true, verbplain: false, verbpolite: true, verbvolitional: true,
		adjectivei: true, adjectivena: true, adjectivepresent: true, verbcausativepassive: true,
	};

	test("new settings are only ever appended (existing bits never move)", () => {
		assert.deepEqual(ORIGINAL_SETTINGS.slice(0, 3), ["verbu", "verbru", "verbirregular"]);
		assert.equal(ORIGINAL_SETTINGS.at(-1), "verbcausativepassive");
		const firstInverted = orderedMaxScoreSettings.findIndex((s) => s.startsWith("!"));
		assert.ok(orderedMaxScoreSettings.slice(firstInverted).every((s) => s.startsWith("!")));
	});

	test("existing users keep their index (and so their max streak)", () => {
		// Saved settings from before the JLPT filter have no jlpt keys
		assert.equal(maxScoreIndexFor(someSettings), originalIndex(someSettings));
		// After loading, the additive defaults turn every JLPT level on: still the same index
		const withJlpt = { ...someSettings, ...Object.fromEntries(WORD_LEVEL_SETTING_KEYS.map((k) => [k, true])) };
		assert.equal(maxScoreIndexFor(withJlpt), originalIndex(someSettings));
	});

	test("excluding a JLPT level gives a separate max streak", () => {
		const n5Only = {
			...someSettings,
			...Object.fromEntries(WORD_LEVEL_SETTING_KEYS.map((k) => [k, k === "jlptn5"])),
		};
		assert.notEqual(maxScoreIndexFor(n5Only), originalIndex(someSettings));
	});

	test("every word-level setting is tracked, inverted", () => {
		for (const key of WORD_LEVEL_SETTING_KEYS) {
			assert.ok(orderedMaxScoreSettings.includes(`!${key}`), `append "!${key}" to orderedMaxScoreSettings`);
		}
	});
});
