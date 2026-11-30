// Conjugation engine. All conjugation knowledge lives in the JSON rule files:
//
//   regularRules.json    endings      terminal inflections per verb class (present, past, te, ...)
//                        derivations  verb -> new verb steps (書く -> 書かれる is passive, an ichidan verb)
//                        derivedForms forms built by chaining derivations, then inflected like the present
//   irregularRules.json  per-verb overrides and derivations for する, 来る, 行く, ある, 問う
//   adjectiveRules.json  い/な-adjective endings, plus いい/良い
//   kanaShifts.json      godan vowel-row shifts and て/た sound changes
//
// Results keep the historical contract: a string for one answer, an array for several.
import regularRules from "../data/regularRules.json" with { type: "json" };
import irregularRules from "../data/irregularRules.json" with { type: "json" };
import adjectiveRules from "../data/adjectiveRules.json" with { type: "json" };
import kanaShifts from "../data/kanaShifts.json" with { type: "json" };

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

// Japanese names and loose spellings accepted for form names
const TYPE_ALIASES = {
	"て": "te",
	"過去": "past",
	"現在": "present",
	"意向": "volitional",
	"受身": "passive",
	"使役": "causative",
	"可能": "potential",
	"命令": "imperative",
	"使役受身": "causativepassive",
	"副詞": "adverb",
	adverbial: "adverb",
};

/** Normalizes a form label or id ("Causative-Passive", "て-form", "causativePassive") to a rule key. */
export function normalizeKey(str) {
	if (!str) return "";
	const cleaned = String(str)
		.toLowerCase()
		.replace(/[-_\s]/g, "")
		.replace(/(form|形)$/i, "");

	return TYPE_ALIASES[cleaned] || cleaned;
}

/** Rule variant key for an affirmative/polite pair; "all" when the form has no such distinction. */
function variantKey(aff, pol) {
	if (aff == null || pol == null) return "all";
	return `${aff ? "aff" : "neg"}_${pol ? "polite" : "plain"}`;
}

function collapse(results) {
	if (results.length === 0) throw new Error("Conjugation produced no answers");
	return results.length === 1 ? results[0] : results;
}

export function evaluateAnswer(validAnswers, userInput) {
	if (!userInput || typeof userInput !== "string") return false;

	const normalizedInput = userInput.trim();
	return validAnswers.some((ans) => {
		const cleanAnswer = ans.replace(/<[^>]*>/g, "").trim();
		return cleanAnswer === normalizedInput;
	});
}

/** Shifts the trailing kana of a godan verb to another vowel row (書く, "a" -> 書か). */
export function shiftKana(stem, vowel) {
	const lastChar = stem.slice(-1);
	const shifted = kanaShifts[`to${vowel.toUpperCase()}`]?.[lastChar];
	if (shifted === undefined) {
		throw new Error(`Cannot shift "${lastChar}" to the ${vowel}-row (${stem})`);
	}
	return stem.slice(0, -1) + shifted;
}

// ---------------------------------------------------------------------------
// Verbs
// ---------------------------------------------------------------------------

/** Builds the named stem of a regular verb. */
function verbStem(base, verbClass, stemName) {
	if (stemName === "dict") return base;

	if (verbClass === "ichidan") {
		if (stemName === "root") return base.slice(0, -1);
	} else if (verbClass === "godan") {
		const last = base.slice(-1);
		if (stemName === "te" || stemName === "ta") {
			const ending = kanaShifts[stemName === "te" ? "te" : "pastPlain"][last];
			if (ending === undefined) throw new Error(`No ${stemName} sound change for "${last}" (${base})`);
			return base.slice(0, -1) + ending;
		}
		if (["a", "i", "e", "o"].includes(stemName)) return shiftKana(base, stemName);
	}

	throw new Error(`Unknown stem "${stemName}" for ${verbClass} verb ${base}`);
}

function assertVerbClass(verbClass, base) {
	if (verbClass !== "godan" && verbClass !== "ichidan") {
		throw new Error(`Unsupported verb class "${verbClass}" for ${base}`);
	}
}

/** Applies a terminal ending (present, past, te, volitional, imperative) to a regular verb. */
function inflect(base, verbClass, ending, aff, pol) {
	assertVerbClass(verbClass, base);
	const key = variantKey(aff, pol);
	const entries = regularRules.endings[verbClass][ending]?.[key];
	if (!entries) {
		throw new Error(`No "${key}" ${ending} ending for ${verbClass} verbs (${base})`);
	}
	return entries.map(({ stem, suffix }) => verbStem(base, verbClass, stem) + suffix);
}

/** One derivation step on a regular verb: returns the derived verbs as { base, verbClass }. */
function deriveRegular(base, verbClass, step) {
	assertVerbClass(verbClass, base);
	const entries = regularRules.derivations[verbClass][step] ?? [];
	return entries
		.filter((e) => !(e.skipIfEndsWith && base.endsWith(e.skipIfEndsWith)))
		.map((e) => ({ base: verbStem(base, verbClass, e.stem) + e.suffix, verbClass: e.class }));
}

// Irregular rules are indexed by base spelling. Suffix matching (for compounds such as
// 勉強する and 持って行く) is only used for words flagged irr_verb; otherwise つくる would match くる.
const IRREGULAR_BASE_INDEX = new Map();
for (const [ruleKey, rule] of Object.entries(irregularRules)) {
	rule.bases?.forEach((base) => IRREGULAR_BASE_INDEX.set(base, ruleKey));
}
const IRREGULAR_BASES_LONGEST_FIRST = [...IRREGULAR_BASE_INDEX.entries()].sort(
	(a, b) => b[0].length - a[0].length
);

function resolveIrregular(baseWord, type, groupKey) {
	if (type === "irr_verb") {
		if (groupKey && irregularRules[groupKey]) {
			const matchedBase = irregularRules[groupKey].bases.find((b) => baseWord.endsWith(b)) ?? baseWord;
			return { ruleKey: groupKey, matchedBase };
		}
		for (const [base, ruleKey] of IRREGULAR_BASES_LONGEST_FIRST) {
			if (baseWord.endsWith(base)) return { ruleKey, matchedBase: base };
		}
		throw new Error(`No irregular rule matches ${baseWord}`);
	}
	if (IRREGULAR_BASE_INDEX.has(baseWord)) {
		return { ruleKey: IRREGULAR_BASE_INDEX.get(baseWord), matchedBase: baseWord };
	}
	return null;
}

/**
 * Expands an irregular rule string for a specific spelling:
 *   "+って"   replaces the final kana of the matched base (行く -> 行って)
 *   "{ko}い"  inserts a spelling-specific stem (くる -> こい, 来る -> 来い)
 * and re-attaches any compound prefix (勉強 in 勉強する).
 */
function expandIrregular(value, baseWord, ruleKey, matchedBase) {
	const rule = irregularRules[ruleKey];
	const prefix = baseWord.slice(0, baseWord.length - matchedBase.length);
	const tokens = rule.stems?.[matchedBase] ?? {};

	let part = value.startsWith("+") ? matchedBase.slice(0, -1) + value.slice(1) : value;
	part = part.replace(/\{(\w+)\}/g, (_, token) => {
		if (!(token in tokens)) {
			throw new Error(`Irregular rule "${ruleKey}" has no stem token {${token}} for ${matchedBase}`);
		}
		return tokens[token];
	});
	return prefix + part;
}

function findOverride(rule, formKey, key) {
	for (const [name, variants] of Object.entries(rule.overrides ?? {})) {
		if (normalizeKey(name) === formKey) return variants[key] ?? variants.all ?? null;
	}
	return null;
}

/**
 * Runs a derivation chain such as [["causative", "causativeShort"], "passive"].
 * Each step may list alternatives; every alternative that applies contributes verbs.
 * Irregular derivations are used for the first step only, since derived verbs are regular.
 */
function deriveChain(baseWord, verbClass, irregular, chain) {
	let current = [{ base: baseWord, verbClass, irregular }];

	for (const step of chain) {
		const alternatives = [].concat(step);
		const next = [];
		for (const verb of current) {
			for (const alt of alternatives) {
				const irregularEntries = verb.irregular
					? irregularRules[verb.irregular.ruleKey].derivations?.[alt]
					: undefined;
				if (irregularEntries) {
					const { ruleKey, matchedBase } = verb.irregular;
					next.push(
						...irregularEntries.map((e) => ({
							base: expandIrregular(e.form, verb.base, ruleKey, matchedBase),
							verbClass: e.class,
						}))
					);
				} else {
					next.push(...deriveRegular(verb.base, verb.verbClass, alt));
				}
			}
		}
		if (next.length === 0) {
			throw new Error(`Derivation step "${alternatives.join("|")}" does not apply to ${baseWord}`);
		}
		current = next;
	}

	return current;
}

/** Conjugates a verb that is not irregular (godan / ichidan). */
export function conjugateStandard(base, type, conjugationType, aff, pol) {
	return conjugateVerbCore(base, type, normalizeKey(conjugationType), aff, pol, null);
}

/**
 * Conjugates a verb.
 * @param {string} baseWord        dictionary form in one spelling (kana or kanji)
 * @param {string} type            "godan" | "ichidan" | "irr_verb"
 * @param {string} conjugationType form label or id ("Past", "Causative-Passive", "te", ...)
 * @param {boolean|null} aff       affirmative / negative, null for forms without polarity
 * @param {boolean|null} pol       polite / plain, null for forms without politeness
 * @param {string|null} groupKey   irregular rule key from the dictionary entry, if any
 */
export function conjugateVerb(baseWord, type, conjugationType, aff, pol, groupKey = null) {
	const irregular = resolveIrregular(baseWord, type, groupKey);
	return conjugateVerbCore(baseWord, type, normalizeKey(conjugationType), aff, pol, irregular);
}

function conjugateVerbCore(baseWord, type, formKey, aff, pol, irregular) {
	// Volitional is only drilled in the affirmative; the question builder passes aff = null for it.
	if (formKey === "volitional" && aff == null && pol != null) aff = true;

	let verbClass = type;
	if (irregular) {
		const rule = irregularRules[irregular.ruleKey];
		const override = findOverride(rule, formKey, variantKey(aff, pol));
		if (override) {
			const { ruleKey, matchedBase } = irregular;
			return collapse([].concat(override).map((v) => expandIrregular(v, baseWord, ruleKey, matchedBase)));
		}
		verbClass = rule.fallbackType;
	}

	const chain = regularRules.derivedForms[formKey];
	if (chain) {
		// Derived verbs (書かれる, 書かせる, ...) conjugate like any other verb in the present
		const derived = deriveChain(baseWord, verbClass, irregular, chain);
		return collapse(derived.flatMap((v) => inflect(v.base, v.verbClass, "present", aff, pol)));
	}

	return collapse(inflect(baseWord, verbClass, formKey, aff, pol));
}

/**
 * Lower-level building blocks for forms the drill doesn't ask yet, e.g. passive past:
 *   deriveVerb("書く", "godan", ["passive"]) -> [{ base: "書かれる", verbClass: "ichidan" }]
 *   inflectVerb("書かれる", "ichidan", "past", true, false) -> ["書かれた"]
 */
export function deriveVerb(baseWord, type, chain, groupKey = null) {
	const irregular = resolveIrregular(baseWord, type, groupKey);
	const verbClass = irregular ? irregularRules[irregular.ruleKey].fallbackType : type;
	return deriveChain(baseWord, verbClass, irregular, chain).map(({ base, verbClass: c }) => ({ base, verbClass: c }));
}

export function inflectVerb(base, verbClass, ending, aff, pol) {
	return inflect(base, verbClass, normalizeKey(ending), aff, pol);
}

// ---------------------------------------------------------------------------
// Adjectives
// ---------------------------------------------------------------------------

/** Returns { adjClass, stems, dicts } where stems[i] and dicts[i] belong to the same spelling. */
function adjectiveStems(baseWord, type) {
	const isIrregular = type === "irr_adj";
	for (const rule of Object.values(adjectiveRules.irregular)) {
		const suffix = rule.bases.find((b) => (isIrregular ? baseWord.endsWith(b) : baseWord === b));
		if (suffix !== undefined) {
			const prefix = baseWord.slice(0, -suffix.length);
			return {
				adjClass: rule.class,
				stems: rule.stems.map((s) => prefix + s),
				dicts: rule.dict.map((d) => prefix + d),
			};
		}
	}
	if (isIrregular) throw new Error(`Unsupported irregular adjective: ${baseWord}`);

	if (type === "i_adj") {
		return { adjClass: type, stems: [baseWord.endsWith("い") ? baseWord.slice(0, -1) : baseWord], dicts: [baseWord] };
	}
	if (type === "na_adj") {
		return { adjClass: type, stems: [baseWord], dicts: [baseWord] };
	}
	throw new Error(`Unsupported adjective type: ${type}`);
}

/** Conjugates い-adjectives, な-adjectives and いい/良い (and compounds like かっこいい). */
export function conjugateAdjective(baseWord, type, conjugationType, aff, pol) {
	const formKey = normalizeKey(conjugationType);
	const { adjClass, stems, dicts } = adjectiveStems(baseWord, type);

	const key = variantKey(aff, pol);
	const entries = adjectiveRules.endings[adjClass][formKey]?.[key];
	if (!entries) {
		throw new Error(`No "${key}" ${formKey} ending for ${adjClass} (${baseWord})`);
	}

	// Spelling-major order (よくないです, よくありません, 良くないです, ...) to match the original app
	const results = stems.flatMap((stem, i) =>
		entries.map((e) => (e.stem === "dict" ? dicts[i] : stem) + e.suffix)
	);
	return collapse(results);
}
