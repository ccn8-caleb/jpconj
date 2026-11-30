import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { jmdictIdFor, resolveWord, findDuplicate, meaningFrom } from "../scripts/lib/jmdict.js";

// Small hand-written JMdict entries, so these tests don't need the real dictionary.
function entry(id, { kanji = [], kana, pos, misc = [], gloss = "x", common = true, senses }) {
	return {
		id,
		kanji: kanji.map((text) => ({ text, common, tags: [] })),
		kana: kana.map((text) => ({ text, common, tags: [], appliesToKanji: ["*"] })),
		sense: senses ?? [{ partOfSpeech: pos, misc, gloss: [{ text: gloss }] }],
	};
}
function dictionary(entries) {
	const byText = new Map();
	for (const e of entries) {
		for (const form of [...e.kanji, ...e.kana]) {
			if (!byText.has(form.text)) byText.set(form.text, []);
			byText.get(form.text).push(e);
		}
	}
	return { byText };
}

const jmdict = dictionary([
	entry("aru", { kanji: ["有る", "在る"], kana: ["ある"], pos: ["v5r-i"], misc: ["uk"], gloss: "to be" }),
	entry("aru-adj", { kanji: ["或る"], kana: ["ある"], pos: ["adj-pn"], misc: ["uk"], gloss: "a certain" }),
	entry("iru", { kanji: ["居る"], kana: ["いる"], pos: ["v1"], misc: ["uk"], gloss: "to be" }),
	entry("iru-rare", { kanji: ["癒る"], kana: ["いる"], pos: ["v1"], misc: ["uk"], common: false }),
	entry("iru-need", { kanji: ["要る"], kana: ["いる"], pos: ["v5r"], misc: ["uk"], gloss: "to need" }),
	entry("kaku-write", { kanji: ["書く"], kana: ["かく"], pos: ["v5k"], gloss: "to write" }),
	entry("kaku-draw", { kanji: ["描く"], kana: ["かく", "えがく"], pos: ["v5k"], gloss: "to draw" }),
	entry("rippa", { kanji: ["立派"], kana: ["りっぱ"], pos: ["adj-na"], gloss: "splendid" }),
	entry("rippa-rare", { kanji: ["立破"], kana: ["りっぱ"], pos: ["n"], common: false }),
	entry("otona", { kanji: ["大人"], kana: ["おとな"], pos: ["n", "adj-no", "adj-na"], gloss: "adult" }),
	entry("ikaga", {
		kana: ["いかが"],
		senses: [
			{ partOfSpeech: ["adv"], misc: ["uk"], gloss: [{ text: "how" }] },
			{ partOfSpeech: ["adj-na"], misc: [], gloss: [{ text: "questionable" }] },
		],
	}),
	entry("benkyou", { kanji: ["勉強"], kana: ["べんきょう"], pos: ["n", "vs"], gloss: "study" }),
	entry("dekiru", { kanji: ["出来る"], kana: ["できる"], pos: ["v1"], misc: ["uk"], gloss: "to be able" }),
	entry("dekiru-rare", { kanji: ["出切る"], kana: ["できる"], pos: ["v5r"], common: false }),
	entry("aisuru", { kanji: ["愛する"], kana: ["あいする"], pos: ["vs-s"], gloss: "to love" }),
	entry("over", { kana: ["オーバー"], pos: ["adj-na"], gloss: "over" }),
	{
		id: "kawaru",
		kanji: [
			{ text: "替わる", common: true, tags: [] },
			{ text: "代わる", common: true, tags: [] },
			{ text: "代る", common: false, tags: [] },
		],
		kana: [{ text: "かわる", common: true, tags: [], appliesToKanji: ["*"] }],
		sense: [{ partOfSpeech: ["v5r"], misc: [], gloss: [{ text: "to replace" }] }],
	},
	{
		id: "sagaru",
		kanji: [
			{ text: "下がる", common: true, tags: [] },
			{ text: "下る", common: false, tags: ["io"] },
		],
		kana: [{ text: "さがる", common: true, tags: [], appliesToKanji: ["*"] }],
		sense: [{ partOfSpeech: ["v5r"], misc: [], gloss: [{ text: "to come down" }] }],
	},
]);

describe("jmdictIdFor (matching JLPT rows and dictionary words to one JMdict entry)", () => {
	test("kanji forms match directly, including alternative spellings", () => {
		assert.equal(jmdictIdFor(jmdict, ["在る"], ["ある"]), "aru");
		assert.equal(jmdictIdFor(jmdict, ["書く"], ["かく"]), "kaku-write");
	});

	test("a word's type separates kana homographs (ある the verb vs 或る)", () => {
		assert.equal(jmdictIdFor(jmdict, ["ある"], ["ある"], { type: "irr_verb" }), "aru");
		assert.equal(jmdictIdFor(jmdict, ["ある"], ["ある"]), null);
	});

	test("the single common entry wins a tie (居る over 癒る, 立派 over 立破)", () => {
		assert.equal(jmdictIdFor(jmdict, ["いる"], ["いる"], { type: "ichidan" }), "iru");
		assert.equal(jmdictIdFor(jmdict, ["りっぱ"], ["りっぱ"]), "rippa");
	});

	test("common homophones stay unresolved", () => {
		assert.equal(jmdictIdFor(jmdict, ["かく"], ["かく"]), null);
	});

	test("する compounds fall back to their noun", () => {
		assert.equal(jmdictIdFor(jmdict, ["勉強する"], ["べんきょうする"], { type: "irr_verb" }), "benkyou");
	});
});

describe("resolveWord", () => {
	test("builds an entry with furigana and JMdict provenance", () => {
		const { entry } = resolveWord(jmdict, "書く");
		assert.deepEqual(entry, {
			word: "書く",
			reading: "かく",
			furigana: [["書", "か"], ["く"]],
			type: "godan",
			meaning: "write",
			tags: ["common"],
			jmdict: "kaku-write",
		});
	});

	test("readings disambiguate, kana alone does not", () => {
		assert.throws(() => resolveWord(jmdict, "かく"), (e) => e.reason === "ambiguous");
		assert.equal(resolveWord(jmdict, "描く", { readings: ["えがく"] }).entry.reading, "えがく");
	});

	test("preferUsual picks the common word normally written in kana", () => {
		assert.throws(() => resolveWord(jmdict, "できる"), (e) => e.reason === "ambiguous");
		const { entry } = resolveWord(jmdict, "できる", { preferUsual: true });
		assert.equal(entry.jmdict, "dekiru");
		assert.equal(entry.word, "できる");
	});

	test("only the primary sense counts: いかが is an adverb, not a な-adjective", () => {
		assert.throws(() => resolveWord(jmdict, "いかが"), (e) => e.reason === "not-found");
	});

	test("strict skips nouns that can act as な-adjectives", () => {
		assert.equal(resolveWord(jmdict, "大人").entry.type, "na_adj");
		assert.throws(() => resolveWord(jmdict, "大人", { strict: true }), (e) => e.reason === "not-found");
		assert.equal(resolveWord(jmdict, "立派", { strict: true }).entry.type, "na_adj");
	});

	test("reasons for refusing", () => {
		assert.throws(() => resolveWord(jmdict, "愛する"), (e) => e.reason === "unsupported" && /vs-s/.test(e.message));
		assert.throws(() => resolveWord(jmdict, "オーバー"), (e) => e.reason === "katakana");
		// 勉強 is a noun that takes する; that's not an unsupported verb class
		assert.throws(() => resolveWord(jmdict, "勉強"), (e) => e.reason === "not-found");
		assert.equal(resolveWord(jmdict, "勉強する").entry.group, "suru");
	});
});

describe("Spelling and meaning", () => {
	test("dated okurigana resolves to the standard spelling sharing its kanji", () => {
		const { entry } = resolveWord(jmdict, "代る", { readings: ["かわる"] });
		assert.equal(entry.word, "代わる");
		assert.deepEqual(entry.altSpellings, ["替わる", "代る"]);
	});

	test("irregular-okurigana forms (io) are not used as spellings", () => {
		const { entry } = resolveWord(jmdict, "下る", { readings: ["さがる"] });
		assert.equal(entry.word, "下がる");
		assert.equal(entry.altSpellings, undefined);
	});

	test("meanings drop e.g./etc. asides, keep clarifying ones, and stay short", () => {
		const sense = (...texts) => ({ gloss: texts.map((text) => ({ text })) });
		assert.equal(
			meaningFrom(sense("to dash over oneself (e.g. water)", "to take (e.g. shower)", "to bask in (e.g. the sun)"), true),
			"dash over oneself, take, bask in"
		);
		assert.equal(meaningFrom(sense("to smoke (a cigarette, etc.)"), true), "smoke");
		assert.equal(meaningFrom(sense("to put on (one's head)", "to wear"), true), "put on (one's head), wear");
		assert.equal(
			meaningFrom(sense("to hang up", "to let hang", "to suspend from something very long"), true),
			"hang up, let hang"
		);
	});
});

describe("findDuplicate", () => {
	const existing = [
		{ word: "ある", reading: "ある", type: "irr_verb" },
		{ word: "上がる", reading: "あがる", type: "godan", altSpellings: ["上る"] },
		{ word: "書く", reading: "かく", type: "godan" },
	];
	test("catches other spellings of the same word", () => {
		assert.equal(findDuplicate(existing, { word: "有る", reading: "ある", type: "irr_verb" })?.word, "ある");
		assert.equal(findDuplicate(existing, { word: "上る", reading: "あがる", type: "godan" })?.word, "上がる");
	});
	test("homophones, and words that only share a spelling, are different words", () => {
		assert.equal(findDuplicate(existing, { word: "描く", reading: "かく", type: "godan" }), undefined);
		assert.equal(findDuplicate(existing, { word: "上る", reading: "のぼる", type: "godan" }), undefined);
	});
});
