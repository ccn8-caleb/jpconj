import { test, describe } from "node:test";
import assert from "node:assert/strict";

import {
	packAttempt, unpackAttempt, mergeAttempts, mergeProgress, mergeMaxScores, buildSnapshot, readSnapshot,
	mergeData, describeData, syncText, gzipBase64url, gunzipBase64url, transferPayload,
} from "../modules/backup.js";

const rec = (at, key = "書く|te|-|-", correct = true, extra = {}) => ({ at, key, answer: "かいて", correct, session: "s1", ...extra });

describe("Attempts", () => {
	test("pack and unpack keep every field, and only those present", () => {
		const full = rec(5, "書く|te|-|-", false, { answer: "かって", kind: "sound-change", detail: { used: "って", expected: "いて" }, ms: 1834 });
		assert.deepEqual(unpackAttempt(packAttempt(full)), full);
		const bare = { at: 1, key: "k", answer: "x", correct: true };
		assert.deepEqual(unpackAttempt(packAttempt(bare)), bare);
	});

	test("merge is a union in time order, without duplicates", () => {
		const a = [rec(1), rec(3)];
		const b = [rec(2, "k2"), rec(3)];
		assert.deepEqual(mergeAttempts(a, b).map((r) => r.at), [1, 2, 3]);
	});

	test("merge drops answers before a reset, and keeps the newest when over the cap", () => {
		assert.deepEqual(mergeAttempts([rec(1), rec(5)], [rec(9)], { resetAt: 4 }).map((r) => r.at), [5, 9]);
		assert.deepEqual(mergeAttempts([rec(1), rec(2)], [rec(3)], { max: 2 }).map((r) => r.at), [2, 3]);
	});
});

describe("Progress", () => {
	test("the more recent review decides; counts never double", () => {
		const a = { q: { box: 3, due: 100, seen: 5, correct: 4, last: 10 }, onlyA: { box: 1, due: 1, seen: 1, correct: 1, last: 1 } };
		const b = { q: { box: 0, due: 20, seen: 6, correct: 4, last: 20 }, onlyB: { box: 2, due: 2, seen: 1, correct: 1, last: 2 } };
		const m = mergeProgress(a, b);
		assert.deepEqual(m.q, { box: 0, due: 20, seen: 6, correct: 4, last: 20 });
		assert.ok(m.onlyA && m.onlyB);
	});

	test("records from before a reset are dropped", () => {
		const m = mergeProgress({ old: { box: 2, last: 5, seen: 1 }, legacy: { seen: 3, correct: 2 } }, { fresh: { box: 1, last: 50, seen: 1 } }, { resetAt: 10 });
		assert.deepEqual(Object.keys(m), ["fresh"]);
	});

	test("best streaks take the higher score", () => {
		assert.deepEqual(mergeMaxScores({ 1: { score: 5 }, 2: { score: 1 } }, { 1: { score: 3 }, 3: { score: 9 } }), {
			1: { score: 5 },
			2: { score: 1 },
			3: { score: 9 },
		});
	});
});

describe("Snapshots", () => {
	const data = {
		progress: { "書く|te|-|-": { box: 2, due: 9, seen: 2, correct: 1, last: 8 } },
		attempts: [rec(1, "書く|te|-|-", false, { answer: "かって", kind: "sound-change" }), rec(8)],
		maxScores: { 12: { score: 4 } },
		settings: { verbte: true },
		resetAt: 0,
	};

	test("round trip through JSON", () => {
		const snap = buildSnapshot(data, { appVersion: "0.9.4", now: 123 });
		assert.equal(snap.app, "katachi");
		const back = readSnapshot(JSON.parse(JSON.stringify(snap)));
		assert.deepEqual(back.progress, data.progress);
		assert.deepEqual(back.attempts, data.attempts);
		assert.deepEqual(back.maxScores, data.maxScores);
		assert.deepEqual(back.settings, data.settings);
		assert.equal(back.exportedAt, 123);
		assert.equal(back.appVersion, "0.9.4");
	});

	test("rejects other files with a reason", () => {
		assert.throws(() => readSnapshot({ kanji: {} }), { code: "not-katachi" });
		assert.throws(() => readSnapshot({ app: "katachi", format: 99, progress: {}, attempts: [] }), { code: "newer-format" });
		assert.throws(() => readSnapshot({ app: "katachi", format: 1, progress: null, attempts: [] }), { code: "damaged" });
	});

	test("skips malformed entries rather than failing", () => {
		const back = readSnapshot({ app: "katachi", format: 1, progress: { bad: {}, "a|te|-|-": { seen: 1 } }, attempts: [["x"], [1, "a|te|-|-", "y", 1]] });
		assert.deepEqual(Object.keys(back.progress), ["a|te|-|-"]);
		assert.equal(back.attempts.length, 1);
	});

	test("merging keeps this device's settings and the latest reset", () => {
		const remote = { ...data, settings: { verbte: false }, resetAt: 5, resetDecidedAt: 5, attempts: [rec(9, "k")], progress: {} };
		const m = mergeData(data, remote);
		assert.deepEqual(m.settings, data.settings);
		assert.equal(m.resetAt, 5);
		assert.deepEqual(m.attempts.map((r) => r.at), [8, 9]);
		assert.deepEqual(Object.keys(m.progress), ["書く|te|-|-"]);
	});

	test("merging is idempotent and order-independent for what syncs", () => {
		const other = { ...data, attempts: [rec(3, "k")], progress: { k: { box: 1, last: 3, seen: 1, correct: 1, due: 4 } }, maxScores: { 1: { score: 2 } } };
		const ab = mergeData(data, other);
		const ba = mergeData(other, data);
		assert.equal(syncText(ab), syncText(ba));
		assert.equal(syncText(mergeData(ab, other)), syncText(ab));
	});

	test("description counts questions, answers and days", () => {
		const d = describeData({ progress: { a: { seen: 1 }, b: { seen: 0 } }, attempts: [rec(0), rec(86400000 * 2)] });
		assert.deepEqual([d.questions, d.answers, d.days], [1, 2, 2]);
	});
});

describe("Transfer links", () => {
	test("gzip + base64url round trip, URL-safe", async () => {
		const text = JSON.stringify({ word: "書く", n: "x".repeat(1000) });
		const b64 = await gzipBase64url(text);
		assert.match(b64, /^[A-Za-z0-9_-]+$/);
		assert.equal(await gunzipBase64url(b64), text);
	});

	test("keeps the newest history that fits", async () => {
		const attempts = Array.from({ length: 4000 }, (_, i) => rec(i * 1000, `語${i}|past|aff|plain`, i % 3 > 0, { answer: `こたえ${i * 7919}` }));
		const snap = buildSnapshot({ progress: {}, attempts });
		const all = await transferPayload(snap, { limit: 1_000_000 });
		assert.equal(all.attemptsIncluded, 4000);
		const small = await transferPayload(snap, { limit: 8000 });
		assert.ok(small.payload.length <= 8000 && small.attemptsIncluded < 4000 && small.attemptsIncluded > 0, `${small.attemptsIncluded}`);
		const back = JSON.parse(await gunzipBase64url(small.payload));
		assert.equal(back.attempts.at(-1)[0], 3999 * 1000, "the newest answers are the ones kept");
	});
});

import { latestReset } from "../modules/backup.js";

describe("Reset points", () => {
	test("a delete on one device beats older data elsewhere", () => {
		const deleted = { progress: {}, attempts: [], maxScores: {}, resetAt: 100, resetDecidedAt: 100 };
		const other = { progress: { k: { box: 1, last: 50, seen: 1 } }, attempts: [rec(50, "k")], maxScores: {}, resetAt: 0, resetDecidedAt: 0 };
		const m = mergeData(other, deleted);
		assert.equal(m.attempts.length, 0);
		assert.deepEqual(m.progress, {});
	});

	test("restoring a backup afterwards is a newer decision, so its data comes back", () => {
		// The backup was made before the delete; restoring it at t=200 brings back its reset point (0)
		const restored = { progress: { k: { box: 1, last: 50, seen: 1 } }, attempts: [rec(50, "k")], maxScores: {}, resetAt: 0, resetDecidedAt: 200 };
		const drive = { progress: {}, attempts: [], maxScores: {}, resetAt: 100, resetDecidedAt: 100 };
		const m = mergeData(restored, drive);
		assert.equal(m.attempts.length, 1);
		assert.deepEqual([m.resetAt, m.resetDecidedAt], [0, 200]);
		assert.deepEqual(latestReset(drive, restored), { resetAt: 0, resetDecidedAt: 200 });
	});
});
