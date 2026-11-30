// One-line explanations of a diagnosed mistake (diagnosis.js), in the interface language.
// Returns null when there's nothing useful to say (correct, or an unknown mistake).
import { t } from "./i18n.js";
import { getForm, formLabel } from "./forms.js";
import { wordTypeToDisplayText } from "./index.js";

const ROW_JA = { a: "あ段", i: "い段", u: "う段", e: "え段", o: "お段" };

export function variantName({ affirmative, polite }) {
	const politeness = polite == null ? "" : polite ? t("丁寧", "polite") : t("普通", "plain");
	const polarity = affirmative == null ? "" : affirmative ? t("肯定", "affirmative") : t("否定", "negative");
	return [politeness, polarity].filter(Boolean).join(t("・", " "));
}

/**
 * @param {{correct: boolean, kind?: string, detail?: Object}} diagnosis
 * @param {Object} entry the dictionary entry (for its written form and type)
 */
export function describeDiagnosis(diagnosis, entry) {
	if (!diagnosis || diagnosis.correct) return null;
	const d = diagnosis.detail ?? {};
	const word = entry.word;
	// Mid-sentence in English: "an irregular verb", "a る-verb"
	const type = entry.type === "irr_verb" ? t(wordTypeToDisplayText(entry.type), "irregular verb") : wordTypeToDisplayText(entry.type);

	switch (diagnosis.kind) {
		case "katakana":
			return t("答えは合っています。カタカナではなく、ひらがなで入力してください。", "The answer is right, but type it in hiragana, not katakana.");
		case "unchanged":
			return t("辞書形のままです。活用させましょう。", "That's the dictionary form; it needs conjugating.");
		case "variant":
			return t(
				`活用形は合っていますが、${variantName(d)}になっています。`,
				`Right form, but that's the ${variantName(d)}.`
			);
		case "form": {
			const form = getForm(d.formId);
			const variant = variantName(d);
			return t(
				`それは${formLabel(form)}${variant ? `（${variant}）` : ""}です。`,
				`That's the ${formLabel(form).toLowerCase()}${variant ? ` (${variant})` : ""}.`
			);
		}
		case "verb-class": {
			const as = d.treatedAs === "ichidan" ? t("一段動詞", "る-verb") : t("五段動詞", "う-verb");
			return t(
				`${as}のように活用しています。${word}は${type}です。`,
				`Conjugated like ${d.treatedAs === "ichidan" ? "a" : "an"} ${as}; ${word} is ${/^[aeiouう]/i.test(type) ? "an" : "a"} ${type}.`
			);
		}
		case "sound-change":
			return d.used === "masu-stem"
				? t(`て形・た形はます形を使いません：〜${d.expected}`, `The て/た form doesn't use the ます-stem: 〜${d.expected}.`)
				: t(`音便が違います：〜${d.used}ではなく〜${d.expected}`, `Wrong sound change: 〜${d.expected}, not 〜${d.used}.`);
		case "vowel-row":
			return t(
				`段が違います：${ROW_JA[d.used]}ではなく${ROW_JA[d.expected]}を使います。`,
				`Wrong vowel row: this form uses the ${d.expected}-row, not the ${d.used}-row.`
			);
		case "adjective-type": {
			if (entry.type === "irr_adj") {
				return t("「いい」は「よい」から活用します：よくない、よかった。", "いい conjugates from よい: よくない, よかった.");
			}
			const as = d.treatedAs === "na_adj" ? t("な形容詞", "な-adjective") : t("い形容詞", "い-adjective");
			return t(`${as}のように活用しています。${word}は${type}です。`, `Conjugated like a ${as}; ${word} is ${/^[aeiouい]/i.test(type) ? "an" : "a"} ${type}.`);
		}
		case "typo":
			return t("惜しい！つづりを確認してください。", "Close! Check the spelling.");
		default:
			return null;
	}
}
