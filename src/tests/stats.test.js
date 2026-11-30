import { test, describe } from "node:test";
import assert from "node:assert/strict";

import {
	dayKey, startOfDay, addDays, inRange, dailySeries, bucket, dayStreaks, summary, progressSummary,
	forecast, byForm, mistakeKinds, leeches, heatmapWeeks, heatLevels, MASTERED_BOX,
} from "../modules/stats.js";

// Wednesday 2026-11-25, 15:00 local time
const now = new Date(2026, 10, 25, 15, 0).getTime();
const at = (daysAgo, hour = 10) => {
	const d = new Date(now);
	d.setDate(d.getDate() - daysAgo);
	d.setHours(hour, 0, 0, 0);
	return d.getTime();
};
const a = (daysAgo, correct = true, extra = {}) => ({ at: at(daysAgo), key: "書く|past|aff|plain", correct, ...extra });

describe("Days", () => {
	test("local day keys and arithmetic", () => {
		assert.equal(dayKey(now), "2026-11-25");
		assert.equal(dayKey(addDays(startOfDay(now), -25)), "2026-10-31");
		assert.equal(dayKey(addDays(startOfDay(now), 7)), "2026-12-02");
	});

	test("range filter counts calendar days, today included", () => {
		const log = [a(0), a(6), a(7), a(40)];
		assert.equal(inRange(log, 7, now).length, 2);
		assert.equal(inRange(log, 30, now).length, 3);
		assert.equal(inRange(log, null, now).length, 4);
	});

	test("daily series fills empty days, oldest first", () => {
		const s = dailySeries([a(0), a(0, false), a(2)], 3, now);
		assert.deepEqual(s.map((d) => [d.day, d.answers, d.correct]), [["2026-11-23", 1, 1], ["2026-11-24", 0, 0], ["2026-11-25", 2, 1]]);
	});

	test("buckets end today", () => {
		const s = dailySeries([a(0), a(7), a(8)], 10, now);
		const b = bucket(s, 7);
		assert.equal(b.length, 2);
		assert.deepEqual(b.map((x) => x.answers), [2, 1]);
		assert.equal(dayKey(b[1].end), "2026-11-25");
	});

	test("day streaks: today or yesterday keeps it going", () => {
		assert.deepEqual(dayStreaks([a(0), a(1), a(2), a(5), a(6), a(7), a(8)], now), { current: 3, longest: 4 });
		assert.equal(dayStreaks([a(1), a(2)], now).current, 2, "not yet practised today");
		assert.equal(dayStreaks([a(2)], now).current, 0);
		assert.deepEqual(dayStreaks([], now), { current: 0, longest: 0 });
	});
});

describe("Summaries", () => {
	test("answers, accuracy, median time, distinct questions", () => {
		const s = summary([a(0, true, { ms: 1000 }), a(0, false, { ms: 3000 }), a(1, true, { ms: 2000, key: "x" })]);
		assert.equal(s.answers, 3);
		assert.equal(s.correct, 2);
		assert.equal(s.accuracy, 2 / 3);
		assert.equal(s.medianMs, 2000);
		assert.equal(s.questions, 2);
		assert.equal(summary([]).accuracy, null);
	});

	test("scheduler state", () => {
		const entries = [
			["a", { box: 0, due: now - 1 }],
			["b", { box: MASTERED_BOX, due: now + 7 * 86400000 }],
			["c", { box: 3, due: now - 5 }],
			["legacy", { seen: 4, correct: 2 }],
		];
		assert.deepEqual(progressSummary(entries, now), { due: 2, mastered: 1, learning: 2, maxBox: 7 });
	});

	test("forecast puts overdue reviews on today", () => {
		const f = forecast(
			[
				["overdue", { box: 1, due: now - 86400000 * 3 }],
				["later-today", { box: 2, due: now + 3600000 }],
				["tomorrow", { box: 3, due: at(-1, 9) }],
				["far", { box: 7, due: now + 86400000 * 60 }],
				["new", { seen: 1 }],
			],
			14,
			now
		);
		assert.equal(f.length, 14);
		assert.equal(f[0].day, "2026-11-25");
		assert.deepEqual(f.slice(0, 3).map((d) => d.due), [2, 1, 0]);
		assert.equal(f.reduce((n, d) => n + d.due, 0), 3);
	});

	test("accuracy by form, in registry order", () => {
		const log = [
			{ at: 1, key: "書く|te|-|-", correct: false },
			{ at: 2, key: "書く|past|aff|plain", correct: true },
			{ at: 3, key: "読む|past|neg|polite", correct: false },
		];
		assert.deepEqual(byForm(log, ["present", "past", "te"]), [
			{ formId: "past", answers: 2, correct: 1 },
			{ formId: "te", answers: 1, correct: 0 },
		]);
	});

	test("mistake kinds, most common first", () => {
		const log = [a(0, false, { kind: "typo" }), a(0, false, { kind: "variant" }), a(0, false, { kind: "variant" }), a(0, false), a(0, true)];
		assert.deepEqual(mistakeKinds(log), [{ kind: "variant", count: 2 }, { kind: "typo", count: 1 }, { kind: "unknown", count: 1 }]);
	});

	test("leeches: three or more misses, worst first", () => {
		const log = [];
		for (let i = 0; i < 3; i++) log.push({ at: i, key: "a", correct: false });
		for (let i = 0; i < 4; i++) log.push({ at: 10 + i, key: "b", correct: false });
		log.push({ at: 20, key: "b", correct: true });
		log.push({ at: 21, key: "c", correct: false }, { at: 22, key: "c", correct: false });
		assert.deepEqual(leeches(log).map((l) => [l.key, l.misses, l.lastCorrect]), [["b", 4, true], ["a", 3, false]]);
	});
});

describe("Heatmap", () => {
	test("weeks of seven days, Sunday first, nothing after today", () => {
		const grid = heatmapWeeks([a(0), a(0), a(3)], 4, now);
		assert.equal(grid.length, 4);
		assert.ok(grid.every((w) => w.length === 7));
		assert.equal(new Date(grid[0][0].start).getDay(), 0);
		const last = grid[3];
		assert.equal(last[3].day, "2026-11-25");
		assert.equal(last[3].answers, 2);
		assert.equal(last[4], null);
		assert.equal(last[0].answers, 1); // Sunday the 22nd
	});

	test("levels from quartiles; the busiest day is darkest", () => {
		const level = heatLevels([0, 1, 2, 3, 4, 5, 6, 7, 8, 100]);
		assert.equal(level(0), 0);
		assert.equal(level(1), 1);
		assert.equal(level(100), 4);
		assert.ok(level(5) >= 2 && level(5) <= 3);
		assert.equal(heatLevels([0, 0])(0), 0);
		assert.equal(heatLevels([5])(5), 4, "one active day is still clearly marked");
	});
});
