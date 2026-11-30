import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { parseCsv, parseJlptCsv, levelFor, withJlptTag, JLPT_SOURCE } from "../scripts/lib/jlpt.js";

describe("CSV parsing", () => {
	test("handles quotes, escaped quotes, commas and CRLF", () => {
		const rows = parseCsv('a,b,c\r\n1,"x, y","say ""hi"""\r\n2,,\r\n');
		assert.deepEqual(rows, [
			{ a: "1", b: "x, y", c: 'say "hi"' },
			{ a: "2", b: "", c: "" },
		]);
	});

	test("JLPT rows split alternatives and skip affixes", () => {
		const csv = [
			"expression,reading,meaning,tags,guid",
			'会う,あう,"to meet, to see",JLPT JLPT_N5,x1',
			"川; 河,かわ,river,JLPT_N5,x2",
			"行く,いく; ゆく,to go,JLPT_N5,x3",
			"心配,しんぱいする,worry,JLPT_N4,x6",
			"～円,～えん,yen,JLPT_N5,x4",
			"お～,お～,honorific,JLPT_N5,x5",
		].join("\n");
		assert.deepEqual(parseJlptCsv(csv, 5), [
			{ expressions: ["会う"], readings: ["あう"], level: 5 },
			{ expressions: ["川", "河"], readings: ["かわ"], level: 5 },
			{ expressions: ["行く"], readings: ["いく", "ゆく"], level: 5 },
			{ expressions: ["心配"], readings: ["しんぱい"], level: 5 },
		]);
	});
});

describe("Levels", () => {
	const rows = [
		{ expressions: ["する"], readings: ["する"], level: 2 },
		{ expressions: ["する"], readings: ["する"], level: 5 },
		{ expressions: ["上がる"], readings: ["あがる"], level: 4 },
		{ expressions: ["書く"], readings: ["かく"], level: 5 },
	];

	test("a word listed at several levels gets the easiest one", () => {
		assert.equal(levelFor({ word: "する" }, rows), 5);
	});

	test("alternative spellings count", () => {
		assert.equal(levelFor({ word: "上る", altSpellings: ["上がる"] }, rows), 4);
	});

	test("homographs don't share levels: the reading must match too", () => {
		const rows2 = [
			{ expressions: ["下る"], readings: ["さがる"], level: 4 },
			{ expressions: ["下る"], readings: ["くだる"], level: 3 },
		];
		assert.equal(levelFor({ word: "下る", reading: "くだる" }, rows2), 3);
		assert.equal(levelFor({ word: "下がる", reading: "さがる", altSpellings: ["下る"] }, rows2), 4);
	});

	test("homophones don't share levels", () => {
		assert.equal(levelFor({ word: "描く", reading: "かく" }, rows), null);
	});
});

describe("Tagging", () => {
	test("adds, replaces and removes the jlpt tag, keeping other tags", () => {
		const base = { word: "書く", reading: "かく", tags: ["common"], jmdict: "1" };
		const n5 = withJlptTag(base, 5);
		assert.deepEqual(n5.tags, ["common", "jlpt-n5"]);
		assert.deepEqual(withJlptTag(n5, 4).tags, ["common", "jlpt-n4"]);
		assert.deepEqual(withJlptTag(n5, null).tags, ["common"]);
		assert.deepEqual(Object.keys(n5), ["word", "reading", "tags", "jmdict"]);
	});

	test("drops the tags field when nothing is left, and adds it at the end otherwise", () => {
		assert.ok(!("tags" in withJlptTag({ word: "a", tags: ["jlpt-n3"] }, null)));
		assert.deepEqual(Object.keys(withJlptTag({ word: "a", meaning: "b" }, 3)), ["word", "meaning", "tags"]);
	});

	test("is idempotent", () => {
		const once = withJlptTag({ word: "a" }, 2);
		assert.deepEqual(withJlptTag(once, 2), once);
	});
});

test("source is pinned to a commit", () => {
	assert.match(JLPT_SOURCE.commit, /^[0-9a-f]{40}$/);
	assert.equal(JLPT_SOURCE.url(5).includes(JLPT_SOURCE.commit), true);
});
