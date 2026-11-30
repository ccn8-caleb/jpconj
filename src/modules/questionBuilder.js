// Builds the drill questions (Conjugation objects with every accepted answer) for a word.
// Kept free of DOM access so it can be exercised directly by tests.
import { conjugateVerb, conjugateAdjective } from "./conjEngine.js";
import { CONJUGATION_TYPES, PARTS_OF_SPEECH } from "../constants.js";
import { formsFor, variantsFor } from "./forms.js";
import { partOfSpeech, spellings } from "./words.js";

function dropFinalLetter(word) {
	return word.slice(0, -1);
}

/** Part of speech ("verb" / "adjective") of a dictionary entry. */
export function getPartOfSpeech(wordJSON) {
	return partOfSpeech(wordJSON);
}

function getConjugation(
	wordJSON,
	partOfSpeech,
	conjugationType,
	validBaseWordSpellings,
	affirmative,
	polite
) {
	const validConjugatedAnswers = [];

	validBaseWordSpellings?.forEach((baseWord) => {
		if (partOfSpeech === PARTS_OF_SPEECH.verb) {
			const answer = conjugateVerb(
				baseWord,
				wordJSON.type,
				conjugationType,
				affirmative,
				polite,
				wordJSON.group
			);
			validConjugatedAnswers.push(answer);
		} else if (partOfSpeech === PARTS_OF_SPEECH.adjective) {
			const answer = conjugateAdjective(
				baseWord,
				wordJSON.type,
				conjugationType,
				affirmative,
				polite
			);
			validConjugatedAnswers.push(answer);
		}
	});

	// Hiragana and kanji spellings can produce identical answers (e.g. "する"), so de-duplicate.
	return new Conjugation(
		[...new Set(validConjugatedAnswers.flat())],
		conjugationType,
		affirmative,
		polite
	);
}

/**
 * Every question the app can ask about a word, one Conjugation per form/variant.
 * Forms come from the registry (data/forms.json); a dictionary entry can opt out of
 * forms it doesn't have with "excludeForms", e.g. 分かる has no potential.
 */
export function getAllConjugations(wordJSON) {
	const partOfSpeech = getPartOfSpeech(wordJSON);
	const excluded = new Set(wordJSON.excludeForms ?? []);

	// Every valid spelling of the base word, e.g. ["あがる", "上がる", "上る"]
	const validBaseWordSpellings = spellings(wordJSON);

	return formsFor(partOfSpeech)
		.filter((form) => !excluded.has(form.id))
		.flatMap((form) =>
			variantsFor(form, wordJSON).map(({ affirmative, polite }) =>
				getConjugation(wordJSON, partOfSpeech, form.label, validBaseWordSpellings, affirmative, polite)
			)
		);
}

export class Conjugation {
	// conjugationType is CONJUGATION_TYPES enum
	constructor(validAnswers, conjugationType, affirmative, polite) {
		this.validAnswers = validAnswers;
		this.type = conjugationType;
		this.affirmative = affirmative;
		this.polite = polite;
	}
}

// If this valid answer is in a non-standard form worth pointing out to the user,
// return a string containing that form's name.
// This applies to conjugation types that allow multiple correct answers for the same question,
// where the user may enter a correct answer without realizing why it was correct.
export function getSubConjugationForm(word, validAnswer) {
	const kanjiWord = word.wordJSON.word;
	const hiraganaWord = word.wordJSON.reading;

	// Check for potential "れる" short form
	if (
		word.conjugation.type === CONJUGATION_TYPES.potential &&
		(word.wordJSON.type === "ichidan" || kanjiWord === "来る")
	) {
		const shortFormStems = [];

		shortFormStems.push(dropFinalLetter(kanjiWord) + "れ");
		if (word.wordJSON.type === "ichidan") {
			shortFormStems.push(dropFinalLetter(hiraganaWord) + "れ");
		} else if (kanjiWord === "来る") {
			shortFormStems.push("これ");
		}

		if (shortFormStems.some((stem) => validAnswer.startsWith(stem))) {
			return "ら-omitted short form";
		}
	}

	return null;
}
