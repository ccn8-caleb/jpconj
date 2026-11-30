// Single source of truth for the conjugation forms the app can drill.
// Adding a form: add an entry to data/forms.json, give it rules (regularRules.json /
// adjectiveRules.json), then add its settings checkbox and append its setting key to
// orderedMaxScoreSettings. tests/forms.test.js fails until every piece is in place.
import forms from "../data/forms.json" with { type: "json" };
import { t } from "./i18n.js";

/**
 * @typedef {Object} FormDefinition
 * @property {string} id        Stable identifier, also the key in CONJUGATION_TYPES (e.g. "causativePassive")
 * @property {string} label     English display text; also stored in stats keys, so never change it for an existing form
 * @property {string} labelJa   Japanese display text (only ever displayed, never stored)
 * @property {string} [emoji]   Shown beside the label when display is "chip"
 * @property {string[]} pos     Parts of speech the form is drilled for ("verb", "adjective")
 * @property {"polarityPoliteness"|"politeness"|"none"} variants  Which affirmative/polite combinations are asked
 * @property {boolean} [skipDictionaryForm] Skip plain affirmative when it is just the dictionary form
 * @property {"chip"|"text"|"none"} display How the question header shows the form
 */

/** @type {ReadonlyArray<Readonly<FormDefinition>>} */
export const FORMS = Object.freeze(forms.map((form) => Object.freeze({ ...form })));

const byId = new Map(FORMS.map((form) => [form.id, form]));
const byLabel = new Map(FORMS.map((form) => [form.label, form]));

/** Looks a form up by id ("causativePassive") or label ("Causative-Passive"). */
export function getForm(idOrLabel) {
	return byId.get(idOrLabel) ?? byLabel.get(idOrLabel) ?? null;
}

/** A form's display name in the interface language. */
export function formLabel(form) {
	return t(form.labelJa, form.label);
}

/** Forms drilled for a part of speech, in registry order. */
export function formsFor(partOfSpeech) {
	return FORMS.filter((form) => form.pos.includes(partOfSpeech));
}

/** Settings checkbox name for a form, e.g. ("verb", causativePassive) -> "verbcausativepassive". */
export function settingKey(partOfSpeech, form) {
	return `${partOfSpeech}${form.id.toLowerCase()}`;
}

/**
 * The affirmative/polite combinations asked for a form, in the original app's order.
 * null means the form has no such distinction.
 */
export function variantsFor(form, wordJSON) {
	switch (form.variants) {
		case "polarityPoliteness": {
			const all = [
				{ affirmative: true, polite: true },
				{ affirmative: true, polite: false },
				{ affirmative: false, polite: true },
				{ affirmative: false, polite: false },
			];
			// The plain affirmative present is the dictionary form itself, so it isn't a question,
			// except for な-adjectives where it adds だ.
			if (form.skipDictionaryForm && wordJSON.type !== "na_adj") {
				return all.filter((v) => !(v.affirmative && !v.polite));
			}
			return all;
		}
		case "politeness":
			return [
				{ affirmative: null, polite: true },
				{ affirmative: null, polite: false },
			];
		case "none":
			return [{ affirmative: null, polite: null }];
		default:
			throw new Error(`Unknown variants "${form.variants}" for form ${form.id}`);
	}
}
