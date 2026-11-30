import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { questionHistory, mistakeQueue, soundGroup, godanRow, weakSpotId, weakSpotFilter, weakSpots, DAY } from "../modules/review.js";
import { diagnose } from "../modules/diagnosis.js";
import { getAllConjugations } from "../modules/questionBuilder.js";
import { itemKey } from "../modules/progress.js";
import { wordId } from "../modules/words.js";
import { wordData } from "../data/dict/index.js";

const all = [...wordData.verbs, ...wordData.adjectives];
const byId = new Map(all.map((e) => [wordId(e), e]));
const lookup = (id) => byId.get(id);
const entryOf = (w) => {
	const entry = all.find((e) => e.word === w && !e.id);
	assert.ok(entry, `${w} not in the dictionary`);
	return entry;
};
/** A Word-shaped question, as the app builds them. */
function question(w, type, affirmative, polite) {
	const wordJSON = entryOf(w);
	const conjugation = getAllConjugations(wordJSON).find((c) => c.type === type && c.affirmative === affirmative && c.polite === polite);
	assert.ok(conjugation, `${w} ${type} ${affirmative}/${polite} isn't asked`);
	return { wordJSON, conjugation, key: itemKey(wordJSON, conjugation) };
}
/** An attempt-log record for answering `answer`, diagnosed like the app does. */
function attempt(q, answer, at = 1000) {
	const d = diagnose(q.wordJSON, q.conjugation, answer);
	const record = { at, key: q.key, answer, correct: d.correct };
	if (!d.correct) {
		record.kind = d.kind;
		if (d.detail && Object.keys(d.detail).length) record.detail = d.detail;
	}
	return record;
}
const spotOf = (q, answer) => {
	const a = attempt(q, answer);
	assert.equal(a.correct, false, `${answer} should be wrong`);
	return weakSpotId(a, q.wordJSON);
};
const allQuestions = all.flatMap((wordJSON) =>
	getAllConjugations(wordJSON).map((conjugation) => ({ wordJSON, conjugation, key: itemKey(wordJSON, conjugation) }))
);

describe("Mistake queue", () => {
	const now = 100 * DAY;
	test("per-question history", () => {
		const h = questionHistory([
			{ key: "a", at: 1, correct: false },
			{ key: "a", at: 2, correct: true },
			{ key: "b", at: 3, correct: false },
		]);
		assert.deepEqual(h.get("a"), { key: "a", attempts: 2, misses: 1, lastMissAt: 1, lastAt: 2, lastCorrect: true });
		assert.equal(h.get("b").lastCorrect, false);
	});

	test("missed and not yet put right, most recent first; leeches stay", () => {
		const t = now - DAY;
		const queue = mistakeQueue(
			[
				{ key: "fixed", at: t, correct: false },
				{ key: "fixed", at: t + 1, correct: true },
				{ key: "old-miss", at: t + 2, correct: false },
				{ key: "leech", at: t + 3, correct: false },
				{ key: "leech", at: t + 4, correct: false },
				{ key: "leech", at: t + 5, correct: false },
				{ key: "leech", at: t + 6, correct: true },
				{ key: "new-miss", at: t + 7, correct: false },
				{ key: "never-missed", at: t + 8, correct: true },
			],
			{ now }
		);
		assert.deepEqual(queue.map((q) => q.key), ["new-miss", "leech", "old-miss"]);
		assert.deepEqual(queue.map((q) => q.leech), [false, true, false]);
	});

	test("only mistakes within the window", () => {
		const queue = mistakeQueue([{ key: "ancient", at: now - 40 * DAY, correct: false }, { key: "recent", at: now - 2 * DAY, correct: false }], { now });
		assert.deepEqual(queue.map((q) => q.key), ["recent"]);
	});
});

describe("Weak-spot patterns", () => {
	test("sound-change groups from the last kana", () => {
		assert.equal(soundGroup(entryOf("書く")), "いて");
		assert.equal(soundGroup(entryOf("行く")), "って");
		assert.equal(soundGroup(entryOf("飲む")), "んで");
		assert.equal(soundGroup(entryOf("話す")), "して");
		assert.equal(soundGroup(entryOf("待つ")), "って");
	});

	test("godan rows by form", () => {
		const row = (type, aff, pol) => godanRow({ type, affirmative: aff, polite: pol });
		assert.equal(row("Present", false, false), "a");
		assert.equal(row("Present", true, false), null);
		assert.equal(row("Past", false, true), "i");
		assert.equal(row("Passive", true, true), "a");
		assert.equal(row("Potential", true, false), "e");
		assert.equal(row("Volitional", null, false), "o");
		assert.equal(row("Volitional", null, true), "i");
		assert.equal(row("て-form", null, null), null);
	});

	test("diagnosed mistakes map to weak spots", () => {
		assert.equal(spotOf(question("書く", "て-form", null, null), "かって"), "sound:いて");
		assert.equal(spotOf(question("書く", "Past", true, false), "書きた"), "sound:masu-stem");
		assert.equal(spotOf(question("帰る", "Present", true, true), "帰ます"), "class:godan-as-ichidan");
		assert.equal(spotOf(question("書く", "Present", false, false), "書きない"), "row:a");
		assert.equal(spotOf(question("書く", "Past", true, true), "書いた"), "variant:politeness");
		assert.equal(spotOf(question("書く", "Present", false, false), "書く"), "unchanged");
	});

	test("typos and unknown mistakes aren't weak spots", () => {
		assert.equal(weakSpotId({ kind: "typo", key: "x" }, entryOf("書く")), null);
		assert.equal(weakSpotId({ kind: "unknown", key: "x" }, entryOf("書く")), null);
		assert.equal(weakSpotId({ kind: "katakana", key: "x" }, entryOf("書く")), null);
	});

	test("a form mix-up names both forms, in either direction", () => {
		const id = weakSpotId({ kind: "form", key: "書く|potential|aff|plain", detail: { formId: "passive" } }, entryOf("書く"));
		assert.equal(id, "form:passive|potential");
		const filter = weakSpotFilter(id);
		assert.ok(filter(question("書く", "Passive", true, false)));
		assert.ok(filter(question("書く", "Potential", false, true)));
		assert.ok(!filter(question("書く", "Causative", true, false)));
	});
});

describe("Weak-spot drills cover the dictionary", () => {
	const drill = (id) => allQuestions.filter(weakSpotFilter(id));
	const words = (qs) => new Set(qs.map((q) => q.wordJSON.word));

	test("every weak spot found in real mistakes has questions to drill", () => {
		for (const id of ["sound:いて", "sound:って", "sound:んで", "sound:して", "sound:いで", "sound:masu-stem", "class:godan-as-ichidan",
			"class:ichidan-as-godan", "class:irregular", "row:a", "row:e", "row:i", "row:o", "variant:politeness", "variant:polarity",
			"variant:both", "adj:ii", "adj:na-as-i", "adj:i-as-na", "unchanged", "form:passive|potential"]) {
			assert.ok(drill(id).length >= 3, `${id} has ${drill(id).length} questions`);
		}
		assert.equal(drill("nonsense").length, 0);
	});

	test("drills reach words beyond the ones missed", () => {
		const looksIchidan = words(drill("class:godan-as-ichidan"));
		for (const w of ["帰る", "走る", "入る"]) assert.ok(looksIchidan.has(w), w);
		assert.ok(!looksIchidan.has("食べる") && !looksIchidan.has("書く"));
		const tte = drill("sound:って");
		assert.ok(tte.every((q) => q.conjugation.type === "て-form" || q.conjugation.type === "Past"));
		assert.ok(words(tte).has("行く") && words(tte).has("待つ") && !words(tte).has("書く"));
		const naLookalikes = words(drill("adj:na-as-i"));
		assert.ok(naLookalikes.has("きれい") && !naLookalikes.has("静か"));
	});

	test("row drills only ask godan questions on that row", () => {
		for (const q of drill("row:e")) {
			assert.ok(["Potential", "Imperative"].includes(q.conjugation.type), q.key);
			assert.notEqual(q.wordJSON.type, "ichidan");
		}
	});
});

describe("Weak spots", () => {
	test("grouped, counted and illustrated with the learner's own words", () => {
		const now = 50 * DAY;
		const at = now - DAY;
		const log = [
			attempt(question("書く", "て-form", null, null), "かって", at),
			attempt(question("聞く", "て-form", null, null), "きって", at),
			attempt(question("書く", "Past", true, false), "かった", at),
			attempt(question("書く", "Present", false, false), "書きない", at),
			attempt(question("書く", "Past", true, true), "書きました", at), // correct
			attempt(question("書く", "て-form", null, null), "かって", now - 60 * DAY), // too old
			{ at, key: "消えた語|present|aff|plain", answer: "x", correct: false, kind: "unchanged" }, // not in the dictionary
		];
		const spots = weakSpots(log, lookup, { now });
		assert.deepEqual(spots, [
			{ id: "sound:いて", count: 3, examples: ["書く", "聞く"] },
			{ id: "row:a", count: 1, examples: ["書く"] },
		]);
		assert.deepEqual(weakSpots(log, lookup, { now, minCount: 2 }).map((s) => s.id), ["sound:いて"]);
	});
});

import { spotLabel } from "../modules/reviewText.js";

describe("Weak-spot names", () => {
	test("every weak spot has a name in both languages", () => {
		const ids = ["sound:いて", "sound:masu-stem", "class:godan-as-ichidan", "class:ichidan-as-godan", "class:irregular", "row:a", "row:i",
			"row:e", "row:o", "form:passive|potential", "variant:politeness", "variant:polarity", "variant:both", "adj:ii", "adj:na-as-i",
			"adj:i-as-na", "unchanged"];
		for (const id of ids) {
			const { ja, en } = spotLabel(id);
			assert.ok(ja && en && ja !== id && en !== id, `${id}: ${ja} / ${en}`);
			assert.match(ja, /[ぁ-んァ-ン一-龯]/, `${id} has Japanese`);
		}
		assert.deepEqual(spotLabel("form:passive|potential"), { ja: "受身形と可能形", en: "Passive vs Potential" });
	});
});
