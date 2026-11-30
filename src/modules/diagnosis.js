// Mistake diagnosis: works out *why* an answer was wrong by conjugating the word every other
// plausible way and seeing which one the learner typed. Pure; the engine does all the work.
//
//   diagnose(entry, conjugation, answer) ->
//     { correct: true }                                             or
//     { correct: false, kind, detail }   kind is one of DIAGNOSIS_KINDS
//
// Checks run from the most specific explanation to the least, so a real slip (polite instead
// of plain) is never reported as a typo.
import { toHiragana, isKatakana, isMixed } from "wanakana";
import { conjugateVerb, conjugateStandard, conjugateAdjective } from "./conjEngine.js";
import { formsFor, getForm, variantsFor } from "./forms.js";
import { partOfSpeech, spellings } from "./words.js";
import kanaShifts from "../data/kanaShifts.json" with { type: "json" };
import adjectiveRules from "../data/adjectiveRules.json" with { type: "json" };

export const DIAGNOSIS_KINDS = Object.freeze([
	"katakana", //      カキマス for かきます
	"unchanged", //     the dictionary form, not conjugated at all
	"variant", //       right form, wrong politeness and/or polarity          detail: { politeness, polarity, polite, affirmative }
	"form", //          another form of the word (passive for potential)      detail: { formId, affirmative, polite }
	"verb-class", //    conjugated as the wrong verb class (帰ます)            detail: { treatedAs }
	"sound-change", //  wrong て/た sound change (書って), or the ます-stem (書きた)   detail: { used, expected }
	"vowel-row", //     wrong godan row (書きない)                             detail: { used, expected }
	"adjective-type", // い/な rules swapped (高いじゃない, きれくない)            detail: { treatedAs }
	"typo", //          one keystroke from a correct answer                   detail: { closest }
	"unknown",
]);

const flatten = (value) => [].concat(value ?? []).flat();

function tryConjugate(fn) {
	try {
		return flatten(fn());
	} catch {
		return [];
	}
}

/** Every answer the engine gives for this word in a form/variant, across all spellings. */
function answersFor(entry, form, affirmative, polite, { verbClass, adjType } = {}) {
	const isVerb = partOfSpeech(entry) === "verb";
	return spellings(entry).flatMap((spelling) =>
		tryConjugate(() => {
			if (isVerb) {
				return verbClass && verbClass !== entry.type
					? conjugateStandard(spelling, verbClass, form.label, affirmative, polite)
					: conjugateVerb(spelling, entry.type, form.label, affirmative, polite, entry.group);
			}
			return adjType ? conjugateWithAdjRules(spelling, adjType, form, affirmative, polite) : conjugateAdjective(spelling, entry.type, form.label, affirmative, polite);
		})
	);
}

/** An adjective conjugated with another type's rules (no irregular handling: いい -> いくない). */
function conjugateWithAdjRules(base, adjType, form, affirmative, polite) {
	const key = affirmative == null || polite == null ? "all" : `${affirmative ? "aff" : "neg"}_${polite ? "polite" : "plain"}`;
	const entries = adjectiveRules.endings[adjType]?.[form.id]?.[key] ?? [];
	const stem = adjType === "i_adj" && base.endsWith("い") ? base.slice(0, -1) : base;
	return entries.map((e) => (e.stem === "dict" ? base : stem) + e.suffix);
}

/** All affirmative/polite combinations a form can take (including ones the drill skips). */
function allVariants(form) {
	if (form.variants === "polarityPoliteness") {
		return [true, false].flatMap((affirmative) => [true, false].map((polite) => ({ affirmative, polite })));
	}
	if (form.variants === "politeness") return [{ affirmative: null, polite: true }, { affirmative: null, polite: false }];
	return [{ affirmative: null, polite: null }];
}

function levenshtein(a, b) {
	const prev = Array.from({ length: b.length + 1 }, (_, j) => j);
	for (let i = 1; i <= a.length; i++) {
		let diag = prev[0];
		prev[0] = i;
		for (let j = 1; j <= b.length; j++) {
			const above = prev[j];
			prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
			diag = above;
		}
	}
	return prev[b.length];
}

const ROWS = { a: "toA", i: "toI", e: "toE", o: "toO" };
const TE_ENDINGS = ["って", "んで", "いて", "いで", "して"];
const TA_ENDINGS = ["った", "んだ", "いた", "いだ", "した"];

/**
 * @param {Object} entry        dictionary entry (word, reading, type, ...)
 * @param {{type: string, affirmative: boolean|null, polite: boolean|null, validAnswers: string[]}} conjugation
 * @param {string} answer       what the learner typed
 */
export function diagnose(entry, conjugation, answer) {
	const typed = (answer ?? "").trim();
	const valid = conjugation.validAnswers;
	if (valid.includes(typed)) return { correct: true };

	const miss = (kind, detail = {}) => ({ correct: false, kind, detail });
	const form = getForm(conjugation.type);
	const asked = { affirmative: conjugation.affirmative, polite: conjugation.polite };
	const isVerb = partOfSpeech(entry) === "verb";

	// 1. Katakana (or mixed) for a hiragana answer
	if ((isKatakana(typed) || isMixed(typed)) && valid.includes(toHiragana(typed))) return miss("katakana");

	// 2. Not conjugated at all
	if (spellings(entry).includes(typed)) return miss("unchanged");

	// 3. The right form in another politeness / polarity
	for (const variant of allVariants(form)) {
		if (variant.affirmative === asked.affirmative && variant.polite === asked.polite) continue;
		if (answersFor(entry, form, variant.affirmative, variant.polite).includes(typed)) {
			return miss("variant", {
				...variant,
				politeness: variant.polite !== asked.polite,
				polarity: variant.affirmative !== asked.affirmative,
			});
		}
	}

	// 4. Another form of the word
	for (const other of formsFor(partOfSpeech(entry))) {
		if (other.id === form.id) continue;
		for (const variant of allVariants(other)) {
			if (answersFor(entry, other, variant.affirmative, variant.polite).includes(typed)) {
				return miss("form", { formId: other.id, ...variant });
			}
		}
	}

	if (isVerb) {
		// 5. Conjugated as the wrong verb class (an irregular verb counts as both)
		const classes = entry.type === "godan" ? ["ichidan"] : entry.type === "ichidan" ? ["godan"] : ["godan", "ichidan"];
		for (const verbClass of classes) {
			if (answersFor(entry, form, asked.affirmative, asked.polite, { verbClass }).includes(typed)) {
				return miss("verb-class", { treatedAs: verbClass });
			}
		}

		// 6 and 7 apply to godan verbs, where the ending changes row or sound. 行く, ある and 問う
		// are irregular only in a few forms and otherwise conjugate like godan verbs.
		const godanLike = entry.type === "godan" || (entry.type === "irr_verb" && !/(する|くる|来る)$/.test(entry.word));
		if (godanLike) {
			const plainPast = form.id === "past" && asked.affirmative && !asked.polite;
			if (form.id === "te" || plainPast) {
				const endings = form.id === "te" ? TE_ENDINGS : TA_ENDINGS;
				const suffix = form.id === "te" ? "て" : "た";
				for (const spelling of spellings(entry)) {
					const stem = spelling.slice(0, -1);
					const last = spelling.slice(-1);
					// The ending the word really takes (行く: って, not the table's いて)
					const expected =
						valid.find((a) => a.startsWith(stem) && a.length > stem.length)?.slice(stem.length) ??
						(form.id === "te" ? kanaShifts.te : kanaShifts.pastPlain)[last];
					for (const ending of endings) {
						if (ending !== expected && stem + ending === typed) return miss("sound-change", { used: ending, expected });
					}
					// The ます-stem plus て/た: 書きて, 書きた
					const masuStem = stem + (kanaShifts.toI[last] ?? "");
					if (masuStem + suffix === typed) return miss("sound-change", { used: "masu-stem", expected });
				}
			} else {
				// The shifted kana sits where the dictionary form's last kana was
				for (const spelling of spellings(entry)) {
					const at = spelling.length - 1;
					const last = spelling[at];
					for (const correct of answersFor(entry, form, asked.affirmative, asked.polite)) {
						if (!correct.startsWith(spelling.slice(0, at))) continue;
						const expectedRow = Object.keys(ROWS).find((row) => kanaShifts[ROWS[row]][last] === correct[at]);
						if (!expectedRow) continue;
						for (const [row, table] of Object.entries({ ...ROWS, u: null })) {
							const kana = table ? kanaShifts[table][last] : last;
							if (row === expectedRow || !kana) continue;
							if (correct.slice(0, at) + kana + correct.slice(at + 1) === typed) {
								return miss("vowel-row", { used: row, expected: expectedRow });
							}
						}
					}
				}
			}
		}
	} else {
		// 8. い/な rules swapped, or いい conjugated like a regular い-adjective
		const swaps = entry.type === "i_adj" ? ["na_adj"] : entry.type === "na_adj" ? ["i_adj"] : ["i_adj"];
		for (const adjType of swaps) {
			if (answersFor(entry, form, asked.affirmative, asked.polite, { adjType }).includes(typed)) {
				return miss("adjective-type", { treatedAs: adjType });
			}
		}
	}

	// 9. One keystroke away (compared in hiragana, so a kanji/kana spelling difference doesn't count)
	const typedKana = toHiragana(typed);
	for (const correct of valid) {
		if (levenshtein(typedKana, toHiragana(correct)) === 1) return miss("typo", { closest: correct });
	}

	return miss("unknown");
}
