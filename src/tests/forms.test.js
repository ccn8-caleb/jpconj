import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { FORMS, formsFor, getForm, settingKey, variantsFor } from "../modules/forms.js";
import { CONJUGATION_TYPES, orderedMaxScoreSettings } from "../constants.js";
import { normalizeKey } from "../modules/conjEngine.js";
import regularRules from "../data/regularRules.json" with { type: "json" };
import adjectiveRules from "../data/adjectiveRules.json" with { type: "json" };

// These tests keep every place that has to know about a form in sync with data/forms.json.
// If you add a form and one of these fails, the message says what's missing.

const indexHtml = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const POS = ["verb", "adjective"];

describe("Form registry", () => {
	test("ids and labels are unique", () => {
		assert.equal(new Set(FORMS.map((f) => f.id)).size, FORMS.length);
		assert.equal(new Set(FORMS.map((f) => f.label)).size, FORMS.length);
	});

	test("CONJUGATION_TYPES keeps its historical keys and labels (stats keys depend on the labels)", () => {
		assert.deepEqual({ ...CONJUGATION_TYPES }, {
			present: "Present",
			past: "Past",
			te: "て-form",
			adverb: "Adverb",
			volitional: "Volitional",
			passive: "Passive",
			causative: "Causative",
			potential: "Potential",
			imperative: "Imperative",
			causativePassive: "Causative-Passive",
		});
	});

	test("lookup works by id and by label", () => {
		assert.equal(getForm("causativePassive"), getForm("Causative-Passive"));
		assert.equal(getForm("nope"), null);
	});

	test("chips have an emoji", () => {
		for (const form of FORMS.filter((f) => f.display === "chip")) {
			assert.ok(form.emoji, `${form.id} is shown as a chip but has no emoji`);
		}
	});

	for (const pos of POS) {
		for (const form of formsFor(pos)) {
			const key = settingKey(pos, form);

			test(`${key}: has a settings checkbox in index.html`, () => {
				assert.match(indexHtml, new RegExp(`name="${key}"`), `add <input type="checkbox" name="${key}"> to the options form`);
			});

			test(`${key}: is tracked for max-streak scores`, () => {
				assert.ok(
					orderedMaxScoreSettings.includes(key),
					`append "${key}" to the END of orderedMaxScoreSettings in constants.js`
				);
			});

			test(`${key}: has conjugation rules`, () => {
				const rule = normalizeKey(form.id);
				if (pos === "verb") {
					for (const verbClass of ["godan", "ichidan"]) {
						assert.ok(
							regularRules.endings[verbClass][rule] || regularRules.derivedForms[rule],
							`no ${verbClass} ending or derivedForms entry for "${rule}" in regularRules.json`
						);
					}
				} else {
					for (const adjClass of ["i_adj", "na_adj"]) {
						assert.ok(adjectiveRules.endings[adjClass][rule], `no ${adjClass} rules for "${rule}" in adjectiveRules.json`);
					}
				}
			});
		}
	}

	test("variants follow the original question order", () => {
		const present = getForm("present");
		assert.deepEqual(variantsFor(present, { type: "godan" }), [
			{ affirmative: true, polite: true },
			{ affirmative: false, polite: true },
			{ affirmative: false, polite: false },
		]);
		// な-adjectives do get asked the plain affirmative (静かだ)
		assert.equal(variantsFor(present, { type: "na_adj" }).length, 4);
		assert.deepEqual(variantsFor(getForm("volitional"), { type: "godan" }), [
			{ affirmative: null, polite: true },
			{ affirmative: null, polite: false },
		]);
	});
});
