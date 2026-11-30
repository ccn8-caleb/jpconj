// Names of weak spots (review.js) in both interface languages.
import { getForm } from "./forms.js";

const ROW_JA = { a: "あ段", i: "い段", u: "う段", e: "え段", o: "お段" };
const ROW_EXAMPLE = { a: "書かない・書かれる", i: "書きます", e: "書ける・書け", o: "書こう" };

/** { ja, en } for a weak-spot id; falls back to the id itself. */
export function spotLabel(id) {
	const [group, value = ""] = id.split(":");
	switch (group) {
		case "sound":
			return value === "masu-stem"
				? { ja: "て形・た形とます形の混同", en: "て/た forms built on the ます-stem" }
				: { ja: `音便：〜${value}`, en: `て/た sound change: 〜${value}` };
		case "class":
			return {
				"godan-as-ichidan": { ja: "一段動詞に見える五段動詞（帰る・走る）", en: "う-verbs that look like る-verbs (帰る, 走る)" },
				"ichidan-as-godan": { ja: "五段のように活用した一段動詞", en: "る-verbs conjugated like う-verbs" },
				irregular: { ja: "不規則動詞（する・来る）", en: "Irregular verbs (する, 来る)" },
			}[value] ?? { ja: id, en: id };
		case "row":
			return ROW_JA[value]
				? { ja: `五段の${ROW_JA[value]}（${ROW_EXAMPLE[value]}）`, en: `Godan ${value}-row forms (${ROW_EXAMPLE[value]})` }
				: { ja: id, en: id };
		case "form": {
			const forms = value.split("|").map(getForm);
			if (forms.some((f) => !f)) return { ja: id, en: id };
			return { ja: forms.map((f) => f.labelJa).join("と"), en: forms.map((f) => f.label).join(" vs ") };
		}
		case "variant":
			return {
				politeness: { ja: "丁寧形と普通形", en: "Polite vs plain" },
				polarity: { ja: "肯定と否定", en: "Affirmative vs negative" },
				both: { ja: "丁寧さと肯定・否定", en: "Politeness and polarity" },
			}[value] ?? { ja: id, en: id };
		case "adj":
			return {
				ii: { ja: "「いい」の活用（よくない・よかった）", en: "いい → よくない, よかった" },
				"na-as-i": { ja: "「い」で終わるな形容詞（きれい・嫌い）", en: "な-adjectives ending in い (きれい, 嫌い)" },
				"i-as-na": { ja: "い形容詞の活用", en: "い-adjective endings" },
			}[value] ?? { ja: id, en: id };
		case "unchanged":
			return { ja: "辞書形のまま答える", en: "Answering with the dictionary form" };
		default:
			return { ja: id, en: id };
	}
}
