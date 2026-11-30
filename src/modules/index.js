import wordTypes from "../data/wordTypes.json";
import { t } from "./i18n.js";

// Japanese names for the word types shown after a wrong answer
const WORD_TYPES_JA = {
  godan: "五段動詞",
  ichidan: "一段動詞",
  irr_verb: "不規則動詞",
  i_adj: "い形容詞",
  na_adj: "な形容詞",
  irr_adj: "不規則形容詞",
};

function wordTypeToDisplayText(type) {
  return t(WORD_TYPES_JA[type] ?? "不明", wordTypes[type] ?? "Unknown");
}

export {
    wordTypeToDisplayText
}
