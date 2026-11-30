import { FORMS } from "./modules/forms.js";

export const PARTS_OF_SPEECH = Object.freeze({
	verb: "verb",
	adjective: "adjective",
});

// Display labels keyed by form id, e.g. CONJUGATION_TYPES.causativePassive === "Causative-Passive".
// Built from the form registry (data/forms.json); kept for existing callers and stats keys.
export const CONJUGATION_TYPES = Object.freeze(
	Object.fromEntries(FORMS.map((form) => [form.id, form.label]))
);

// Used to calculate maxScoreObjectsV2.
// When new conjugation types are added, they should be appended to the bottom of this list.
export const orderedMaxScoreSettings = Object.freeze([
	// OG settings
	"verbu",
	"verbru",
	"verbirregular",
	"verbpresent",
	"verbpast",
	"verbte",
	"verbaffirmative",
	"verbnegative",
	"verbplain",
	"verbpolite",
	"adjectivei",
	"adjectivena",
	"adjectiveirregular",
	"adjectivepresent",
	"adjectivepast",
	"adjectiveadverb",
	"adjectiveaffirmative",
	"adjectivenegative",
	"adjectiveplain",
	"adjectivepolite",
	// 7/27/24
	"verbvolitional",
	// 8/9/24
	"verbpassive",
	"verbcausative",
	"verbpotential",
	"verbimperative",
	// 11/29/25
	"verbcausativepassive",
]);
