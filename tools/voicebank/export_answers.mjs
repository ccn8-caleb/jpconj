#!/usr/bin/env node
// Exports every question Katachi can ask, one JSON object per line, using the app's own
// engine and its clip id rule (src/modules/voiceClips.js):
//   { word_id, word, reading, type, form_id, form_label, affirmative, polite,
//     kana,     what the app speaks with the system voice (validAnswers[0])
//     kanji,    the same answer from the written form, which the TTS engine is given
//     clip_id } the voice pack clip for this answer
//
// Usage: node tools/voicebank/export_answers.mjs > questions.jsonl
import { getAllConjugations } from "../../src/modules/questionBuilder.js";
import { getForm } from "../../src/modules/forms.js";
import { wordId } from "../../src/modules/words.js";
import { clipAnswers, clipId } from "../../src/modules/voiceClips.js";
import { wordData } from "../../src/data/dict/index.js";

let n = 0;
for (const list of Object.values(wordData)) {
	for (const entry of list) {
		for (const c of getAllConjugations(entry)) {
			const { kanji, kana } = clipAnswers(entry, c);
			if (kana !== c.validAnswers[0].replace(/<[^>]*>/g, "")) {
				throw new Error(`${wordId(entry)} ${c.type}: kana answer ${kana} is not validAnswers[0] ${c.validAnswers[0]}`);
			}
			const form = getForm(c.type);
			process.stdout.write(
				JSON.stringify({
					word_id: wordId(entry),
					word: entry.word,
					reading: entry.reading,
					type: entry.type,
					form_id: form.id,
					form_label: form.label,
					affirmative: c.affirmative,
					polite: c.polite,
					kana,
					kanji,
					clip_id: await clipId(kanji, kana),
				}) + "\n"
			);
			n++;
		}
	}
}
console.error(`export_answers: ${n} questions`);
