// JLPT levels for words (dictionary "jlpt-nX" tags) and conjugation forms (forms.json "jlpt").
// Levels are numbers where 5 is N5 (easiest) and 1 is N1. The levels are unofficial; see the
// README for sources.
import { formsFor } from "./forms.js";

export const JLPT_LEVELS = Object.freeze([5, 4, 3, 2, 1]);

/** A word's JLPT level from its tags, or null when it isn't on the lists. */
export function wordLevel(entry) {
	const tag = (entry.tags ?? []).find((t) => /^jlpt-n[1-5]$/.test(t));
	return tag ? Number(tag.slice(-1)) : null;
}

/** Settings key for a word level: "jlptn5" ... "jlptn1", or "jlptnone" for unlisted words. */
export function wordLevelSettingKey(level) {
	return level === null ? "jlptnone" : `jlptn${level}`;
}

export const WORD_LEVEL_SETTING_KEYS = Object.freeze([...JLPT_LEVELS, null].map(wordLevelSettingKey));

/** Whether the word-level filter in `settings` keeps this word. Missing settings mean "keep". */
export function keepsWord(settings, entry) {
	return settings[wordLevelSettingKey(wordLevel(entry))] !== false;
}

/** Forms of a part of speech at `level` or easier ("up to N4" = N5 and N4 forms). */
export function formsUpToLevel(partOfSpeech, level) {
	return formsFor(partOfSpeech).filter((form) => form.jlpt >= level);
}

/** The distinct levels of a part of speech's forms, easiest first, e.g. [5, 4]. */
export function formLevels(partOfSpeech) {
	return [...new Set(formsFor(partOfSpeech).map((form) => form.jlpt))].sort((a, b) => b - a);
}

/** Word counts per settings key, e.g. { jlptn5: 86, ..., jlptnone: 7 }. */
export function countWordsByLevel(entries) {
	const counts = Object.fromEntries(WORD_LEVEL_SETTING_KEYS.map((key) => [key, 0]));
	for (const entry of entries) counts[wordLevelSettingKey(wordLevel(entry))]++;
	return counts;
}
