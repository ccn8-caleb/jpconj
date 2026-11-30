import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { DrillSession, pickQuestions, shuffle } from "../modules/session.js";

const q = (key, word = key) => ({ key, wordJSON: { word } });
/** A repeatable random sequence */
function seeded(seed = 1) {
	return () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
}

describe("Picking questions", () => {
	test("shuffle keeps every item", () => {
		const items = [1, 2, 3, 4, 5, 6];
		assert.deepEqual([...shuffle(items, seeded())].sort(), items);
	});

	test("priority questions first, then the rest, up to the size", () => {
		const candidates = Array.from({ length: 30 }, (_, i) => q(`k${i}`));
		const picked = pickQuestions(candidates, { size: 10, priority: [candidates[7], candidates[3]], random: seeded() });
		assert.equal(picked.length, 10);
		assert.deepEqual(picked.slice(0, 2).map((x) => x.key), ["k7", "k3"]);
		assert.equal(new Set(picked.map((x) => x.key)).size, 10, "no repeats");
	});

	test("spreads across words before repeating one", () => {
		const candidates = [];
		for (const w of ["書く", "読む", "見る"]) for (let i = 0; i < 5; i++) candidates.push(q(`${w}|${i}`, w));
		const picked = pickQuestions(candidates, { size: 5, random: seeded(3) });
		assert.deepEqual(new Set(picked.slice(0, 3).map((x) => x.wordJSON.word)).size, 3);
		assert.equal(picked.length, 5);
	});

	test("fewer candidates than the size", () => {
		assert.equal(pickQuestions([q("a"), q("b")], { size: 20 }).length, 2);
	});
});

describe("DrillSession", () => {
	test("a perfect run", () => {
		const s = new DrillSession([q("a"), q("b"), q("c")], { kind: "mistakes" });
		const asked = [];
		for (let x; (x = s.next()); ) {
			asked.push(x.key);
			assert.equal(s.position, asked.length);
			s.answer(true);
		}
		assert.deepEqual(asked, ["a", "b", "c"]);
		assert.ok(s.finished);
		assert.deepEqual(s.summary(), { total: 3, asked: 3, answered: 3, correct: 3, firstTry: 3, stillMissed: [] });
	});

	test("a miss comes back after two others, up to twice", () => {
		const s = new DrillSession([q("a"), q("b"), q("c"), q("d")], { kind: "weak-spot", spotId: "row:a" });
		assert.equal(s.spotId, "row:a");
		const asked = [];
		for (let x; (x = s.next()); ) {
			asked.push(x.key);
			s.answer(x.key !== "a"); // "a" is always wrong
		}
		assert.deepEqual(asked, ["a", "b", "c", "a", "d", "a"]);
		const summary = s.summary();
		assert.equal(summary.answered, 6);
		assert.equal(summary.firstTry, 3);
		assert.deepEqual(summary.stillMissed.map((x) => x.key), ["a"]);
	});

	test("put right on the retry", () => {
		const s = new DrillSession([q("a"), q("b")]);
		s.next();
		s.answer(false);
		assert.equal(s.position, 1, "still on the first question");
		const order = [];
		for (let x; (x = s.next()); ) {
			order.push(x.key);
			s.answer(true);
		}
		assert.deepEqual(order, ["b", "a"]);
		assert.deepEqual(s.summary().stillMissed, []);
		assert.equal(s.summary().firstTry, 1);
	});
});
