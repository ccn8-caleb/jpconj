// Voice pack clips: which recorded clip belongs to an answer.
//
// A clip records the first answer built from the word's written form ("kanji", sent to the
// text-to-speech engine) and is identified together with the first answer built from its
// reading ("kana", what the app speaks with the system voice). The clip id is the first 12
// hex digits of SHA-1("<kanji>|<kana>"), so:
//   - the app needs no lookup table, only the conjugation engine it already has;
//   - when the dictionaries or rules change an answer, its id changes, and the app finds no
//     clip instead of playing a recording of the old answer;
//   - homographs (開く あく / ひらく) get separate clips.
// The generator (tools/voicebank/export_answers.mjs) imports this file, so the rule lives
// in one place. See docs/decisions/001-host-voice-packs-on-cloudflare-r2.md.
import { conjugateVerb, conjugateAdjective } from "./conjEngine.js";
import { partOfSpeech } from "./words.js";

const stripTags = (text) => text.replace(/<[^>]*>/g, "");

/** First answer built from one spelling of the word, for one question. */
export function firstAnswer(entry, spelling, { type, affirmative, polite }) {
	const result =
		partOfSpeech(entry) === "verb"
			? conjugateVerb(spelling, entry.type, type, affirmative, polite, entry.group)
			: conjugateAdjective(spelling, entry.type, type, affirmative, polite);
	return stripTags([].concat(result)[0]);
}

/** The answer pair a clip records: { kanji, kana } for a dictionary entry and a Conjugation. */
export function clipAnswers(entry, conjugation) {
	return {
		kanji: firstAnswer(entry, entry.word, conjugation),
		kana: firstAnswer(entry, entry.reading, conjugation),
	};
}

/** Clip id for an answer pair: first 12 hex digits of SHA-1("kanji|kana"). */
export async function clipId(kanji, kana) {
	const data = new TextEncoder().encode(`${kanji}|${kana}`);
	const digest = await globalThis.crypto.subtle.digest("SHA-1", data);
	return [...new Uint8Array(digest)]
		.map((b) => b.toString(16).padStart(2, "0"))
		.join("")
		.slice(0, 12);
}
