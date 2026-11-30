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

// Used to calculate maxScoreObjectsV2: each setting is one bit of a max-streak's index.
// When new settings are added, they must be appended to the bottom of this list.
// A "!" prefix inverts the bit (set when the setting is OFF). Settings that default to ON for
// everyone use it, so existing users' indexes, and therefore their max streaks, don't change.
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
	// 11/30/26: JLPT word-level filter (on by default, so inverted)
	"!jlptn5",
	"!jlptn4",
	"!jlptn3",
	"!jlptn2",
	"!jlptn1",
	"!jlptnone",
]);
