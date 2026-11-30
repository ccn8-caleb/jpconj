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

import { ProgressStore, itemKey } from "../modules/progress.js";

describe("Conjugation Engine", () => {
  test("correctly evaluates valid furigana-stripped conjugation answers", () => {
    const validAnswers = ["<ruby>買<rt>か</rt></ruby>わなかった", "かわなかった"];

    assert.equal(evaluateAnswer(validAnswers, "かわなかった"), true);
    assert.equal(evaluateAnswer(validAnswers, "買わなかった"), false); // IF exact target requires kana
    assert.equal(evaluateAnswer(validAnswers, "かいました"), false);
  });
});

describe("Headless EventBus & progress", () => {
  test("plugins hear each answer after the app has recorded it", () => {
    const eventBus = new EventBus();
    const progress = new ProgressStore(globalThis.localStorage);
    progress.reset();
    const heard = [];
    eventBus.on("answer:submitted", ({ word, isCorrect }) => heard.push([progress.get(itemKey(word.wordJSON, word.conjugation)).seen, isCorrect]));
    const answer = (word, userInput, isCorrect) => {
      progress.record(itemKey(word.wordJSON, word.conjugation), isCorrect);
      eventBus.emit("answer:submitted", { word, userInput, isCorrect });
    };

    const mockWord = {
      wordJSON: { word: "始める", reading: "はじめる", furigana: [["始", "はじ"], ["める"]], type: "ichidan", meaning: "begin" },
      conjugation: { type: "Causative-Passive", polite: false, affirmative: false }
    };
    answer(mockWord, "はじめさせられない", true);
    answer(mockWord, "はじめさせる", false);
    answer(mockWord, "はじめさせられない", true);

    assert.deepEqual(heard, [[1, true], [2, false], [3, true]]);
    const record = progress.get(itemKey(mockWord.wordJSON, mockWord.conjugation));
    assert.equal(record.correct, 2);
    assert.equal(record.seen, 3);
  });
});
