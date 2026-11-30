import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { ProgressStore, itemKey, parseItemKey, PROGRESS_KEY, LEGACY_STATS_KEY } from "../modules/progress.js";
import { FIRST_CORRECT_BOX } from "../modules/scheduler.js";

function memoryStorage(initial = {}) {
	const map = new Map(Object.entries(initial));
	return {
		getItem: (k) => (map.has(k) ? map.get(k) : null),
		setItem: (k, v) => map.set(k, String(v)),
		removeItem: (k) => map.delete(k),
		dump: () => Object.fromEntries(map),
	};
}

describe("Item keys", () => {
	test("encode word, form and variant", () => {
		const taberu = { word: "食べる" };
		assert.equal(itemKey(taberu, { type: "Past", affirmative: false, polite: true }), "食べる|past|neg|polite");
		assert.equal(itemKey(taberu, { type: "て-form", affirmative: null, polite: null }), "食べる|te|-|-");
		assert.equal(itemKey({ word: "開く", id: "開く(ひらく)" }, { type: "Volitional", affirmative: null, polite: false }), "開く(ひらく)|volitional|-|plain");
	});

	test("round-trip", () => {
		assert.deepEqual(parseItemKey("食べる|causativePassive|aff|plain"), {
			wordId: "食べる",
			formId: "causativePassive",
			affirmative: true,
			polite: false,
		});
		assert.deepEqual(parseItemKey("行く|te|-|-"), { wordId: "行く", formId: "te", affirmative: null, polite: null });
	});
});

describe("ProgressStore", () => {
	test("records answers and persists them", () => {
		const storage = memoryStorage();
		const store = new ProgressStore(storage);
		store.record("食べる|past|aff|polite", true, 1000);
		store.record("食べる|past|aff|polite", false, 2000);

		const reloaded = new ProgressStore(storage);
		assert.deepEqual(reloaded.get("食べる|past|aff|polite"), { box: 0, due: 2000, seen: 2, correct: 1, last: 2000 });
	});

	test("unreadable data is kept aside and the store starts fresh", () => {
		const storage = memoryStorage({ [PROGRESS_KEY]: "{not json" });
		const store = new ProgressStore(storage);
		assert.deepEqual(store.entries(), []);
		assert.equal(storage.getItem(`${PROGRESS_KEY}_unreadable`), "{not json");
	});

	test("keeps working when storage throws (private browsing, full quota)", () => {
		const broken = {
			getItem: () => {
				throw new Error("denied");
			},
			setItem: () => {
				throw new Error("quota");
			},
		};
		const store = new ProgressStore(broken);
		assert.equal(store.record("a|te|-|-", true, 5).box, FIRST_CORRECT_BOX);
	});

	test("reset forgets everything", () => {
		const storage = memoryStorage();
		const store = new ProgressStore(storage);
		store.record("a|te|-|-", true, 5);
		store.reset();
		assert.deepEqual(new ProgressStore(storage).entries(), []);
	});
});

describe("Migrating the old stats plugin data", () => {
	const legacy = {
		"食べる:ichidan:Past:polite:negative": { correct: 3, total: 4, english: "eat" },
		"行く:irr_verb:て-form:na:na": { correct: 1, total: 1, english: "go" },
		"始める:ichidan:Causative-Passive:plain:negative": { correct: 2, total: 3 },
		"bogus:godan:Nonsense:na:na": { correct: 1, total: 1 },
	};

	test("imports counts under the new keys, once, leaving the old data in place", () => {
		const storage = memoryStorage({ [LEGACY_STATS_KEY]: JSON.stringify(legacy) });
		const store = new ProgressStore(storage);
		assert.equal(store.migrateLegacyStats(), 3);
		assert.deepEqual(store.get("食べる|past|neg|polite"), { seen: 4, correct: 3 });
		assert.deepEqual(store.get("行く|te|-|-"), { seen: 1, correct: 1 });
		assert.deepEqual(store.get("始める|causativePassive|neg|plain"), { seen: 3, correct: 2 });

		// Not imported twice, including after a reload
		assert.equal(store.migrateLegacyStats(), 0);
		const reloaded = new ProgressStore(storage);
		assert.equal(reloaded.migrateLegacyStats(), 0);
		assert.deepEqual(reloaded.get("食べる|past|neg|polite"), { seen: 4, correct: 3 });
		assert.ok(storage.getItem(LEGACY_STATS_KEY));
	});

	test("does nothing for new users", () => {
		const store = new ProgressStore(memoryStorage());
		assert.equal(store.migrateLegacyStats(), 0);
		assert.deepEqual(store.entries(), []);
	});
});
