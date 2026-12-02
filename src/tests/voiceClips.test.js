import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { clipAnswers, clipId } from "../modules/voiceClips.js";
import { getAllConjugations } from "../modules/questionBuilder.js";
import { wordData } from "../data/dict/index.js";
import { wordId } from "../modules/words.js";

const entry = (id) => [...wordData.verbs, ...wordData.adjectives].find((e) => wordId(e) === id);
const question = (e, label, affirmative, polite) =>
	getAllConjugations(e).find((c) => c.type === label && c.affirmative === affirmative && c.polite === polite);

describe("voice clip ids", () => {
	// Fixed vectors: ids of clips already generated and uploaded. If one of these changes,
	// every uploaded voice pack stops matching the app.
	test("id is the first 12 hex digits of SHA-1(kanji|kana)", async () => {
		assert.equal(await clipId("行きます", "いきます"), "6abc259d7fc0");
		assert.equal(await clipId("来させられる", "こさせられる"), "b7374ddfd6d4");
	});

	test("homographs get separate clips", async () => {
		assert.notEqual(await clipId("開かない", "あかない"), await clipId("開かない", "ひらかない"));
	});
});

describe("clip answers", () => {
	test("the kana answer is the one the app speaks (validAnswers[0])", () => {
		for (const list of Object.values(wordData)) {
			for (const e of list.slice(0, 50)) {
				for (const c of getAllConjugations(e)) {
					assert.equal(clipAnswers(e, c).kana, c.validAnswers[0].replace(/<[^>]*>/g, ""), `${wordId(e)} ${c.type}`);
				}
			}
		}
	});

	test("the kanji answer comes from the written form", () => {
		const kuru = entry("来る");
		assert.deepEqual(clipAnswers(kuru, question(kuru, "Causative-Passive", true, false)), {
			kanji: "来させられる",
			kana: "こさせられる",
		});
	});

	test("an adjective's answers", () => {
		const takai = entry("高い");
		assert.deepEqual(clipAnswers(takai, question(takai, "Past", true, false)), {
			kanji: "高かった",
			kana: "たかかった",
		});
	});
});
