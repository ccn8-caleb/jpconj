import regularRules from "../data/regularRules.json" with { type: "json" };
import irregularRules from "../data/irregularRules.json" with { type: "json" };
import kanaShifts from "../data/kanaShifts.json" with { type: "json" };
import { CONJUGATION_TYPES } from "../constants.js";


// Index bases from irregularRules.json for O(1) lookup
const IRREGULAR_BASE_INDEX = new Map();
for (const [ruleKey, ruleData] of Object.entries(irregularRules)) {
	if (Array.isArray(ruleData.bases)) {
		ruleData.bases.forEach((base) => IRREGULAR_BASE_INDEX.set(base, ruleKey));
	}
}

// Sort bases by length descending to match longer compound bases first
const IRREGULAR_BASES_SORTED = Array.from(IRREGULAR_BASE_INDEX.entries())
	.sort((a, b) => b[0].length - a[0].length);

/** Resolves rule key and matched base for both simple and compound verbs */
function resolveIrregular(baseWord, groupKey) {
	if (groupKey && irregularRules[groupKey]) {
		const rule = irregularRules[groupKey];
		const matchedBase = rule.bases?.find((b) => baseWord.endsWith(b)) || baseWord;
		return { ruleKey: groupKey, matchedBase };
	}

	if (IRREGULAR_BASE_INDEX.has(baseWord)) {
		return { ruleKey: IRREGULAR_BASE_INDEX.get(baseWord), matchedBase: baseWord };
	}

	for (const [base, ruleKey] of IRREGULAR_BASES_SORTED) {
		if (baseWord.endsWith(base)) {
			return { ruleKey, matchedBase: base };
		}
	}

	return { ruleKey: null, matchedBase: null };
}

// Japanese name and formatting alias mapping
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
	"副詞": "adverb"
};

export function evaluateAnswer(validAnswers, userInput) {
  if (!userInput || typeof userInput !== "string") return false;
  
  const normalizedInput = userInput.trim();
  return validAnswers.some((ans) => {
    const cleanAnswer = ans.replace(/<[^>]*>/g, "").trim();
    return cleanAnswer === normalizedInput;
  });
}

/** Normalizes Japanese/English conjugation type names to JSON rule keys */
export function normalizeKey(str) {
	if (!str) return "";
	const cleaned = String(str)
		.toLowerCase()
		.replace(/[-_\s]/g, "")
		.replace(/(form|形)$/i, "");

	return TYPE_ALIASES[cleaned] || cleaned;
}

/** Resolves override block inside rule.overrides */
function findOverrideMap(rule, conjugationType) {
	if (!rule?.overrides) return null;
	const targetKey = normalizeKey(conjugationType);

	for (const [key, value] of Object.entries(rule.overrides)) {
		if (normalizeKey(key) === targetKey) {
			return value;
		}
	}
	return null;
}

/** Shifts trailing kana of a stem to a target vowel row */
export function shiftKana(stem, vowel) {
	const lastChar = stem.slice(-1);
	const targetKey = `to${vowel.toUpperCase()}`;
	const shifted = kanaShifts[targetKey]?.[lastChar] || lastChar;
	return stem.slice(0, -1) + shifted;
}

/** Combines base stems with standard form suffixes */
export function applyForm(stems, suffixes, affirmative, polite) {
	const formOnly = affirmative == null || polite == null;
	const key = formOnly ? "all" : `${affirmative ? "aff" : "neg"}_${polite ? "polite" : "plain"}`;
	// A bare string/array is a form-only suffix (e.g. te-form)
	const raw = typeof suffixes === "string" || Array.isArray(suffixes) ? suffixes : suffixes[key];

	const suffixList = [].concat(raw ?? []);
	if (suffixList.length === 0 || suffixList.some((s) => typeof s !== "string")) {
		throw new Error(`applyForm: no "${key}" variant defined for this form`);
	}

	const results = [].concat(stems).flatMap((stem) => suffixList.map((s) => stem + s));
	return results.length === 1 ? results[0] : results;
}

/**
 * Pure Standard Conjugator for regular Godan & Ichidan verbs.
 */
export function conjugateStandard(base, type, conjugationType, aff, pol) {
	if (type !== "godan" && type !== "ichidan") {
		throw new Error(`conjugateStandard: unsupported verb class "${type}" for ${base}`);
	}
	const lastChar = base.slice(-1);
	const stem = type === "godan" ? shiftKana(base, "i") : base.slice(0, -1);
	const normType = normalizeKey(conjugationType);

	switch (normType) {
		case "present": {
			const negStem = type === "godan" ? shiftKana(base, "a") + "ない" : stem + "ない";
			return applyForm("", {
				aff_polite: stem + "ます",
				aff_plain: base,
				neg_polite: [stem + "ません", negStem + "です"],
				neg_plain: negStem,
			}, aff, pol);
		}

		case "past": {
			const plainPast = type === "godan" 
				? base.slice(0, -1) + kanaShifts.pastPlain[lastChar]
				: stem + "た";
			const negPlain = type === "godan" 
				? shiftKana(base, "a") + "なかった" 
				: stem + "なかった";

			return applyForm("", {
				aff_polite: stem + "ました",
				aff_plain: plainPast,
				neg_polite: [stem + "ませんでした", negPlain + "です"],
				neg_plain: negPlain,
			}, aff, pol);
		}

		case "te": {
			return type === "godan" 
				? base.slice(0, -1) + kanaShifts.te[lastChar]
				: stem + "て";
		}

		case "volitional": {
			const affPlain = type === "godan" ? shiftKana(base, "o") + "う" : stem + "よう";
			const negPlain = type === "godan" ? shiftKana(base, "a") + "ないだろう" : stem + "ないだろう";
			const negPolite = type === "godan"
				? shiftKana(base, "a") + "ないでしょう"
				: stem + "ないでしょう";

			return applyForm("", {
				aff_plain: affPlain,
				aff_polite: stem + "ましょう",
				neg_plain: [negPlain, base + "まい"],
				neg_polite: negPolite,
			}, aff, pol);
		}

		case "passive": {
			const root = shiftKana(base, "a");
			return applyForm(root, {
				aff_plain: "れる",
				aff_polite: "れます",
				neg_plain: "れない",
				neg_polite: "れません",
			}, aff, pol);
		}

		case "causative": {
			const root = type === "ichidan" ? stem + "さ" : shiftKana(base, "a");
			return applyForm(root, {
				aff_plain: "せる",
				aff_polite: "せます",
				neg_plain: "せない",
				neg_polite: "せません",
			}, aff, pol);
		}

		case "potential": {
			const roots = type === "godan" 
				? [shiftKana(base, "e")] 
				: [stem + "られ", stem + "れ"];

			return applyForm(roots, {
				aff_plain: "る",
				aff_polite: "ます",
				neg_plain: "ない",
				neg_polite: "ません",
			}, aff, pol);
		}

		case "imperative": {
			if (type === "ichidan") {
				return [stem + "ろ", stem + "よ"];
			}
			return shiftKana(base, "e");
		}

		case "causativepassive": {
			const roots = [];
			if (type === "godan") {
				const root = shiftKana(base, "a");
				if (lastChar === "す") {
					roots.push(root + "せられ");
				} else {
					roots.push(root + "せられ", root + "され");
				}
			} else {
				roots.push(stem + "させられ");
			}

			return applyForm(roots, {
				aff_plain: "る",
				aff_polite: "ます",
				neg_plain: "ない",
				neg_polite: "ません",
			}, aff, pol);
		}

		default:
			throw new Error(`Unsupported conjugation type: ${conjugationType}`);
	}
}

/**
 * Main Conjugation Router.
 */
export function conjugateVerb(baseWord, type, conjugationType, aff, pol, groupKey = null) {
	// Volitional is only drilled in the affirmative; the question builder passes aff = null for it.
	if (normalizeKey(conjugationType) === "volitional" && aff == null && pol != null) {
		aff = true;
	}

	// Irregular rules are matched by suffix to support compounds (勉強する, 持って行く), but only for
	// words flagged irr_verb; for regular classes only an exact base match counts (else つくる → くる).
	const { ruleKey, matchedBase } = type === "irr_verb"
		? resolveIrregular(baseWord, groupKey)
		: IRREGULAR_BASE_INDEX.has(baseWord)
			? { ruleKey: IRREGULAR_BASE_INDEX.get(baseWord), matchedBase: baseWord }
			: { ruleKey: null, matchedBase: null };
	const rule = irregularRules[ruleKey];

	if (!rule) {
		if (type === "irr_verb") {
			throw new Error(`conjugateVerb: no irregular rule matches ${baseWord}`);
		}
		return conjugateStandard(baseWord, type, conjugationType, aff, pol);
	}

	const overrideMap = findOverrideMap(rule, conjugationType);

	if (overrideMap) {
		const formKey = (aff === null || aff === undefined || pol === null || pol === undefined)
			? "all"
			: `${aff ? "aff" : "neg"}_${pol ? "polite" : "plain"}`;

		// Strictly check formKey or 'all' — do NOT fall back to Object.values(overrideMap)[0]
		const override = overrideMap[formKey] ?? overrideMap.all;

		if (override) {
			const prefix = baseWord.slice(0, baseWord.length - matchedBase.length);
			const stemTokens = rule.stems?.[matchedBase] ?? {};
			const process = (val) => {
				let conjugatedPart = val;
				if (val.startsWith("+")) {
					// "+x": replace the final kana of the matched base with x
					const matchedStem = matchedBase.slice(0, -1);
					conjugatedPart = matchedStem + val.slice(1);
				}
				// "{token}": spelling-specific stem, e.g. {ko} -> こ for くる but 来 for 来る
				conjugatedPart = conjugatedPart.replace(/\{(\w+)\}/g, (m, token) => {
					if (!(token in stemTokens)) {
						throw new Error(`Irregular rule "${ruleKey}" has no stem token {${token}} for ${matchedBase}`);
					}
					return stemTokens[token];
				});
				return prefix + conjugatedPart;
			};

			return Array.isArray(override) ? override.map(process) : process(override);
		}
	}

	// Forms the rule doesn't override conjugate regularly using the rule's fallback class
	return conjugateStandard(baseWord, rule.fallbackType || "godan", conjugationType, aff, pol);
}
/**
 * Adjective Conjugator for い-adjectives, な-adjectives, and irregular adjectives (いい / 良い).
 */
export function conjugateAdjective(baseWord, type, conjugationType, aff, pol) {
	const normType = normalizeKey(conjugationType);

	// いい (and compounds like かっこいい) conjugate from よ/良; accept both spellings.
	const iiSuffix = ["いい", "良い"].find((s) => baseWord.endsWith(s));
	// Suffix matching only applies to words flagged irr_adj; かわいい is a regular い-adjective.
	const isIrr = type === "irr_adj" || baseWord === "いい" || baseWord === "良い";
	if (isIrr && iiSuffix === undefined) {
		throw new Error(`Unsupported irregular adjective: ${baseWord}`);
	}

	let actualType = type;
	let stem = baseWord;

	if (isIrr) {
		actualType = "i_adj";
		const prefix = baseWord.slice(0, -iiSuffix.length);
		stem = [prefix + "よ", prefix + "良"];
		if (normType === "present" && aff) {
			const dictForms = [prefix + "いい", prefix + "良い"];
			return applyForm(dictForms, { aff_plain: "", aff_polite: "です" }, true, pol);
		}
	} else if (actualType === "i_adj") {
		stem = baseWord.endsWith("い") ? baseWord.slice(0, -1) : baseWord;
	}

	if (actualType === "i_adj") {
		switch (normType) {
			case "present":
				return applyForm(stem, {
					aff_plain: "い",
					aff_polite: "いです",
					neg_plain: "くない",
					neg_polite: ["くないです", "くありません"],
				}, aff, pol);

			case "past":
				return applyForm(stem, {
					aff_plain: "かった",
					aff_polite: "かったです",
					neg_plain: "くなかった",
					neg_polite: ["くなかったです", "くありませんでした"],
				}, aff, pol);

			case "te":
				return applyForm(stem, { all: "くて" }, null, null);

			case "adverb":
			case "adverbial":
				return applyForm(stem, { all: "く" }, null, null);

			default:
				throw new Error(`Unsupported adjective conjugation type: ${conjugationType}`);
		}
	}

	if (actualType === "na_adj") {
		switch (normType) {
			case "present":
				return applyForm(stem, {
					aff_plain: "だ",
					aff_polite: "です",
					neg_plain: ["じゃない", "ではない"],
					neg_polite: ["じゃないです", "じゃありません", "ではないです", "ではありません"],
				}, aff, pol);

			case "past":
				return applyForm(stem, {
					aff_plain: "だった",
					aff_polite: "でした",
					neg_plain: ["じゃなかった", "ではなかった"],
					neg_polite: ["じゃなかったです", "じゃありませんでした", "ではなかったです", "ではありませんでした"],
				}, aff, pol);

			case "te":
				return stem + "で";

			case "adverb":
			case "adverbial":
				return stem + "に";

			default:
				throw new Error(`Unsupported adjective conjugation type: ${conjugationType}`);
		}
	}

	throw new Error(`Unsupported adjective type: ${type}`);
}