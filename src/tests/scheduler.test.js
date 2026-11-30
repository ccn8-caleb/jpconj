import { test, describe } from "node:test";
import assert from "node:assert/strict";

import {
	schedule,
	pickNext,
	INTERVALS,
	MAX_BOX,
	FIRST_CORRECT_BOX,
	RECENT_GAP,
	MINUTE,
	HOUR,
	DAY,
} from "../modules/scheduler.js";

// Deterministic randomness for tests
function seeded(seed = 1) {
	let s = seed;
	return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

describe("schedule", () => {
	const now = 1_000_000;

	test("a new item answered correctly waits an hour", () => {
		const r = schedule(undefined, true, now);
		assert.equal(r.box, FIRST_CORRECT_BOX);
		assert.equal(r.due, now + HOUR);
		assert.deepEqual([r.seen, r.correct, r.last], [1, 1, now]);
	});

	test("correct answers climb the boxes and spread out, capped at the last box", () => {
		let r = { box: 1, due: 0, seen: 1, correct: 1 };
		const waits = [];
		for (let i = 0; i < 10; i++) {
			r = schedule(r, true, now);
			waits.push(r.due - now);
		}
		assert.deepEqual(waits.slice(0, 3), [HOUR, DAY, 3 * DAY]);
		assert.equal(r.box, MAX_BOX);
		assert.equal(waits.at(-1), INTERVALS[MAX_BOX]);
	});

	test("a wrong answer drops to box 0, due again immediately", () => {
		const r = schedule({ box: 5, due: 0, seen: 9, correct: 9 }, false, now);
		assert.deepEqual([r.box, r.due, r.seen, r.correct], [0, now, 10, 9]);
	});

	test("records migrated from old stats (counts, no box) are scheduled like new items", () => {
		const r = schedule({ seen: 4, correct: 3 }, true, now);
		assert.equal(r.box, FIRST_CORRECT_BOX);
		assert.deepEqual([r.seen, r.correct], [5, 4]);
	});
});

describe("pickNext", () => {
	const now = 10 * DAY;
	const items = (...keys) => keys.map((key) => ({ key, groupKey: null }));
	const store = (records) => (key) => records[key];

	test("missed items come back first, oldest miss first", () => {
		const records = {
			a: { box: 0, due: now - 2 * MINUTE },
			b: { box: 0, due: now - 5 * MINUTE },
			c: { box: 3, due: now - DAY },
		};
		const result = pickNext(items("a", "b", "c", "d"), store(records), { now, random: seeded() });
		assert.equal(result.item.key, "b");
		assert.equal(result.reason, "relearn");
		assert.deepEqual(result.counts, { relearn: 2, review: 1, new: 1 });
	});

	test(`the last ${RECENT_GAP} questions are never repeated immediately`, () => {
		const records = { a: { box: 0, due: now }, b: { box: 0, due: now } };
		const result = pickNext(items("a", "b", "c"), store(records), { now, recent: ["a", "b"], random: seeded() });
		assert.equal(result.item.key, "c");
	});

	test("related words aren't asked in the same form back to back", () => {
		const candidates = [
			{ key: "する|past|aff|polite", groupKey: "suru|past|aff|polite" },
			{ key: "勉強する|past|aff|polite", groupKey: "suru|past|aff|polite" },
			{ key: "食べる|past|aff|polite", groupKey: null },
		];
		const result = pickNext(candidates, () => undefined, {
			now,
			recent: ["する|past|aff|polite"],
			lastGroupKey: "suru|past|aff|polite",
			random: seeded(),
		});
		assert.equal(result.item.key, "食べる|past|aff|polite");
	});

	test("items not yet due aren't reviewed while new items remain", () => {
		const records = { a: { box: 3, due: now + DAY } };
		for (let seed = 1; seed < 20; seed++) {
			const result = pickNext(items("a", "b"), store(records), { now, random: seeded(seed) });
			assert.equal(result.item.key, "b");
		}
	});

	test("with reviews due, about a quarter of questions are new", () => {
		const records = Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`r${i}`, { box: 2, due: now - 1 }]));
		const candidates = items(...Object.keys(records), ...Array.from({ length: 50 }, (_, i) => `n${i}`));
		const random = seeded(7);
		let fresh = 0;
		for (let i = 0; i < 2000; i++) {
			if (pickNext(candidates, store(records), { now, random }).reason === "new") fresh++;
		}
		assert.ok(fresh > 400 && fresh < 600, `${fresh} of 2000 were new`);
	});

	test("when everything is seen and nothing is due, the soonest-due items are practised", () => {
		const records = Object.fromEntries(
			Array.from({ length: 30 }, (_, i) => [`k${i}`, { box: 4, due: now + (i + 1) * HOUR }])
		);
		const result = pickNext(items(...Object.keys(records)), store(records), { now, random: seeded(3) });
		assert.equal(result.reason, "ahead");
		assert.ok(Number(result.item.key.slice(1)) < 10);
	});

	test("tiny pools still produce a question", () => {
		assert.equal(pickNext(items("a"), () => undefined, { now, recent: ["a"] }).item.key, "a");
		assert.equal(pickNext(items("a", "b"), () => undefined, { now, recent: ["b", "a"], random: seeded() }).item.key, "b");
	});
});

describe("A simulated learner", () => {
	test("missed items return after a short gap, known ones are spaced out, new items keep coming", () => {
		const candidates = Array.from({ length: 200 }, (_, i) => ({ key: `item${i}`, groupKey: null }));
		const records = {};
		const random = seeded(42);
		const recent = [];
		const askedAt = {};
		let now = 0;
		const gapsAfterMiss = [];
		let missedKey = null;
		let missedAt = 0;

		const perDay = [];

		// Five days of 60 questions a day; this learner gets items with a 3 in their key wrong once
		for (let q = 0; q < 300; q++) {
			if (q % 60 === 0) {
				if (q > 0) now += DAY;
				perDay.push({ new: 0, review: 0, relearn: 0, ahead: 0 });
			}
			now += 20 * 1000;
			const { item, reason } = pickNext(candidates, (k) => records[k], { now, random, recent });
			perDay.at(-1)[reason]++;
			if (missedKey === item.key) {
				gapsAfterMiss.push(q - missedAt);
				missedKey = null;
			}
			const firstTime = records[item.key] === undefined;
			const correct = !(firstTime && item.key.includes("3"));
			if (!correct) {
				missedKey = item.key;
				missedAt = q;
			}
			records[item.key] = schedule(records[item.key], correct, now);
			(askedAt[item.key] ??= []).push(now);
			recent.push(item.key);
		}

		assert.ok(gapsAfterMiss.length > 5, "misses were retried");
		assert.ok(gapsAfterMiss.every((g) => g > RECENT_GAP), `retried after the gap: ${gapsAfterMiss}`);
		assert.ok(gapsAfterMiss.every((g) => g <= RECENT_GAP + 2), `and soon: ${gapsAfterMiss}`);

		// An item answered correctly isn't asked again within the hour
		for (const times of Object.values(askedAt)) {
			for (let i = 1; i < times.length; i++) {
				const key = Object.keys(askedAt).find((k) => askedAt[k] === times);
				if (!key.includes("3")) assert.ok(times[i] - times[i - 1] >= HOUR, `${key} repeated too soon`);
			}
		}
		// Day one is mostly new items; afterwards reviews lead, but new items still come every day
		assert.ok(perDay[0].new > 40, JSON.stringify(perDay[0]));
		for (const day of perDay.slice(1)) {
			assert.ok(day.review > day.new, JSON.stringify(day));
			assert.ok(day.new >= 10, JSON.stringify(day));
		}
	});
});
