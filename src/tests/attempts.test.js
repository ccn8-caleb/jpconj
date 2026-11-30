import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { AttemptLog } from "../modules/attempts.js";

describe("AttemptLog", () => {
	test("records answers with their diagnosis, in order", async () => {
		const log = AttemptLog.inMemory({ session: "s1" });
		await log.add({ key: "書く|past|aff|plain", answer: "かいた", correct: true, ms: 1834.6, at: 1 });
		await log.add({
			key: "書く|te|-|-",
			answer: "かって",
			correct: false,
			diagnosis: { correct: false, kind: "sound-change", detail: { used: "って", expected: "いて" } },
			at: 2,
		});
		assert.deepEqual(await log.all(), [
			{ at: 1, key: "書く|past|aff|plain", answer: "かいた", correct: true, session: "s1", ms: 1835 },
			{ at: 2, key: "書く|te|-|-", answer: "かって", correct: false, session: "s1", kind: "sound-change", detail: { used: "って", expected: "いて" } },
		]);
	});

	test("unknown mistakes keep the kind without an empty detail", async () => {
		const log = AttemptLog.inMemory();
		const record = await log.add({ key: "k", answer: "ねこ", correct: false, diagnosis: { correct: false, kind: "unknown", detail: {} } });
		assert.equal(record.kind, "unknown");
		assert.ok(!("detail" in record));
	});

	test("recent and per-question history", async () => {
		const log = AttemptLog.inMemory();
		for (let i = 0; i < 5; i++) await log.add({ key: i % 2 ? "a" : "b", answer: String(i), correct: true, at: i });
		assert.deepEqual((await log.recent(2)).map((r) => r.answer), ["3", "4"]);
		assert.deepEqual((await log.forKey("a")).map((r) => r.answer), ["1", "3"]);
		assert.equal(await log.count(), 5);
	});

	test("keeps at most `max` attempts, dropping the oldest", async () => {
		const log = AttemptLog.inMemory({ max: 3 });
		for (let i = 0; i < 6; i++) await log.add({ key: "k", answer: String(i), correct: true, at: i });
		await log.prune();
		assert.deepEqual((await log.all()).map((r) => r.answer), ["3", "4", "5"]);
	});

	test("falls back to memory without IndexedDB", async () => {
		const log = await AttemptLog.open({ indexedDB: undefined });
		assert.equal(log.persistent, false);
		await log.add({ key: "k", answer: "x", correct: false });
		assert.equal(await log.count(), 1);
	});
});

describe("AttemptLog.replaceAll", () => {
	test("replaces the history, keeping the newest within the cap", async () => {
		const log = AttemptLog.inMemory({ max: 2 });
		await log.add({ key: "old", answer: "x", correct: true, at: 0 });
		await log.replaceAll([1, 2, 3].map((at) => ({ at, key: "k", answer: String(at), correct: true })));
		assert.deepEqual((await log.all()).map((r) => r.at), [2, 3]);
	});
});
