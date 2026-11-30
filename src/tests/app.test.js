// tests/app.test.js
import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { evaluateAnswer } from "../modules/conjEngine.js";
import { EventBus } from "../eventBus.js";

// Mock global localStorage for Node test runner
if (typeof globalThis.localStorage === "undefined") {
	const storageMap = new Map();
	globalThis.localStorage = {
		getItem: (key) => storageMap.get(key) ?? null,
		setItem: (key, value) => storageMap.set(key, String(value)),
		removeItem: (key) => storageMap.delete(key),
		clear: () => storageMap.clear(),
	};
}

import { StatsManager } from "../plugins/stats/statsManager.js";
import { ProgressStore, itemKey } from "../modules/progress.js";

describe("Headless Stats Manager", () => {
	test("session stats come from answers; all-time stats from the progress store", () => {
		const progress = new ProgressStore(globalThis.localStorage);
		progress.reset();
		const statsManager = new StatsManager();
		const entry = { word: "飲む", reading: "のむ", type: "godan", meaning: "drink" };
		statsManager.attach(progress, (id) => (id === "飲む" ? entry : undefined));

		const mockWord = { wordJSON: entry, conjugation: { type: "Present", polite: true, affirmative: true } };
		progress.record(itemKey(mockWord.wordJSON, mockWord.conjugation), true, 1000);
		statsManager.recordAnswer(mockWord, true);

		assert.deepEqual(statsManager.getSessionSummary(), { total: 1, correct: 1, percentage: 100 });
		const [row] = statsManager.getAggregateBreakdown();
		assert.equal(row.wordBase, "飲む");
		assert.equal(row.english, "drink");
		assert.equal(row.partOfSpeech, "godan");
		assert.equal(row.conjugationType, "Present");
		assert.deepEqual([row.polite, row.affirmative, row.correct, row.total, row.percentage], ["polite", "affirmative", 1, 1, 100]);
		assert.ok(row.box > 0 && row.due > 1000);

		statsManager.resetAllData();
		assert.deepEqual(statsManager.getAggregateBreakdown(), []);
	});
});

describe("Conjugation Engine", () => {
  test("correctly evaluates valid furigana-stripped conjugation answers", () => {
    const validAnswers = ["<ruby>買<rt>か</rt></ruby>わなかった", "かわなかった"];

    assert.equal(evaluateAnswer(validAnswers, "かわなかった"), true);
    assert.equal(evaluateAnswer(validAnswers, "買わなかった"), false); // IF exact target requires kana
    assert.equal(evaluateAnswer(validAnswers, "かいました"), false);
  });
});

describe("Headless EventBus & Stats Integration", () => {
  test("records session accuracy and updates aggregate breakdown on event emission", () => {
    const eventBus = new EventBus();
    const progress = new ProgressStore(globalThis.localStorage);
    progress.reset();
    const statsManager = new StatsManager();
    statsManager.attach(progress, () => undefined);

    // As in the app: the app records progress, then plugins hear about the answer
    eventBus.on("answer:submitted", ({ word, isCorrect }) => {
      statsManager.recordAnswer(word, isCorrect);
    });
    const answer = (word, userInput, isCorrect) => {
      progress.record(itemKey(word.wordJSON, word.conjugation), isCorrect);
      eventBus.emit("answer:submitted", { word, userInput, isCorrect });
    };

    const mockWord = {
      wordJSON: { word: "始める", reading: "はじめる", furigana: [["始", "はじ"], ["める"]], type: "ichidan", meaning: "begin" },
      conjugation: { type: "Causative-Passive", polite: false, affirmative: false }
    };

    // Emit 3 simulated answer events
    answer(mockWord, "はじめさせられない", true);
    answer(mockWord, "はじめさせる", false);
    answer(mockWord, "はじめさせられない", true);

    // Assert session summary stats directly in memory
    const session = statsManager.getSessionSummary();
    assert.equal(session.total, 3);
    assert.equal(session.correct, 2);
    assert.equal(session.percentage, 67);

    // Assert aggregate breakdown key calculations
    const breakdown = statsManager.getAggregateBreakdown();
    const targetItem = breakdown.find((b) => b.wordBase === "始める");
    assert.ok(targetItem);
    assert.equal(targetItem.correct, 2);
    assert.equal(targetItem.total, 3);
  });
});

