import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { wordData } from "../data/dict/index.js";
import { deriveFurigana, furiganaHtml, spellings, validateEntry, partOfSpeech, wordId } from "../modules/words.js";

const allWords = [...wordData.verbs, ...wordData.adjectives];

describe("Dictionary data", () => {
	test("every entry is valid", () => {
		const problems = allWords.flatMap(validateEntry);
		assert.deepEqual(problems, []);
	});

	test("word ids are unique (the key for stats and scheduling)", () => {
		const seen = new Set();
		for (const entry of allWords) {
			assert.ok(!seen.has(wordId(entry)), `duplicate id ${wordId(entry)}; a homograph needs an "id"`);
			seen.add(wordId(entry));
		}
	});

	test("homographs share a spelling but not a reading", () => {
		for (const entry of allWords.filter((e) => e.id)) {
			const original = allWords.find((e) => e.word === entry.word && !e.id);
			assert.ok(original, `${entry.id} has an id but no plain entry with the same spelling`);
			assert.notEqual(original.reading, entry.reading);
		}
	});

	test("verbs.json only holds verbs and adjectives.json only adjectives", () => {
		assert.ok(wordData.verbs.every((e) => partOfSpeech(e) === "verb"));
		assert.ok(wordData.adjectives.every((e) => partOfSpeech(e) === "adjective"));
	});
});

describe("validateEntry", () => {
	const good = { word: "書く", reading: "かく", furigana: [["書", "か"], ["く"]], type: "godan", meaning: "write" };

	test("accepts a well-formed entry", () => {
		assert.deepEqual(validateEntry(good), []);
	});

	test("reports specific problems", () => {
		const problems = validateEntry({ ...good, reading: "カク", group: "nope", excludeForms: ["future"], extra: 1 });
		assert.ok(problems.some((p) => p.includes('unknown field "extra"')));

		const detailed = validateEntry({ ...good, reading: "カク", group: "nope", excludeForms: ["future"] });
		assert.ok(detailed.some((p) => p.includes("not hiragana")));
		assert.ok(detailed.some((p) => p.includes('group "nope"')));
		assert.ok(detailed.some((p) => p.includes('"future" is not a form id')));
	});

	test("furigana must spell the word and its reading", () => {
		const problems = validateEntry({ ...good, furigana: [["書", "が"], ["く"]] });
		assert.ok(problems.some((p) => p.includes('reads "がく"')));
	});
});

describe("Furigana", () => {
	test("derived by anchoring on kana", () => {
		assert.deepEqual(deriveFurigana("持って行く", "もっていく"), [["持", "も"], ["って"], ["行", "い"], ["く"]]);
		assert.deepEqual(deriveFurigana("勉強する", "べんきょうする"), [["勉強", "べんきょう"], ["する"]]);
		assert.deepEqual(deriveFurigana("食べる", "たべる"), [["食", "た"], ["べる"]]);
		assert.deepEqual(deriveFurigana("する", "する"), [["する"]]);
	});

	test("refuses ambiguous or impossible alignments", () => {
		// The か anchor can sit after either か of the reading, so 語 could read か or かか
		assert.throws(() => deriveFurigana("語か語", "かかかか"), /Ambiguous/);
		assert.throws(() => deriveFurigana("食べる", "のむ"), /Cannot align/);
	});

	test("renders the same markup the app has always used", () => {
		assert.equal(
			furiganaHtml({ furigana: [["行", "い"], ["く"]] }),
			'<ruby>行<span class="rt">い</span></ruby>く'
		);
	});

	test("escapes HTML in dictionary text", () => {
		assert.equal(furiganaHtml({ furigana: [["<b>"]] }), "&#60;b&#62;");
	});
});

test("spellings: reading first, then the written form and alternatives, without duplicates", () => {
	assert.deepEqual(spellings({ word: "上がる", reading: "あがる", altSpellings: ["上る"] }), ["あがる", "上がる", "上る"]);
	assert.deepEqual(spellings({ word: "する", reading: "する" }), ["する"]);
});
