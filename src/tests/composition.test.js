import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { deriveVerb, inflectVerb, conjugateVerb } from "../modules/conjEngine.js";
import { getAllConjugations } from "../modules/questionBuilder.js";
import { wordData } from "../data/dict/index.js";

// Derived forms (passive, causative, potential, causative-passive) produce a new verb that
// conjugates like any other. These tests pin that behaviour so future forms (passive past,
// causative て-form, ...) can be added as data rather than code.

const forms = (verbs) => verbs.map((v) => `${v.base}:${v.verbClass}`);

describe("Derivations", () => {
	test("godan derivations produce ichidan verbs", () => {
		assert.deepEqual(forms(deriveVerb("書く", "godan", ["passive"])), ["書かれる:ichidan"]);
		assert.deepEqual(forms(deriveVerb("書く", "godan", ["causative"])), ["書かせる:ichidan"]);
		assert.deepEqual(forms(deriveVerb("書く", "godan", ["potential"])), ["書ける:ichidan"]);
	});

	test("causative-passive chains through both causatives, except after す", () => {
		assert.deepEqual(forms(deriveVerb("書く", "godan", [["causative", "causativeShort"], "passive"])), [
			"書かせられる:ichidan",
			"書かされる:ichidan",
		]);
		assert.deepEqual(forms(deriveVerb("話す", "godan", [["causative", "causativeShort"], "passive"])), [
			"話させられる:ichidan",
		]);
	});

	test("irregular derivations keep spelling-specific stems and compound prefixes", () => {
		assert.deepEqual(forms(deriveVerb("来る", "irr_verb", ["passive"])), ["来られる:ichidan"]);
		assert.deepEqual(forms(deriveVerb("くる", "irr_verb", ["causative", "passive"])), ["こさせられる:ichidan"]);
		assert.deepEqual(forms(deriveVerb("勉強する", "irr_verb", ["potential"])), [
			"勉強できる:ichidan",
			"勉強出来る:ichidan",
		]);
	});

	test("a derivation that does not apply throws instead of returning nothing", () => {
		assert.throws(() => deriveVerb("食べる", "ichidan", ["causativeShort"]));
	});
});

describe("Composed forms not yet drilled", () => {
	test("passive past, causative て-form, potential negative past", () => {
		const [passive] = deriveVerb("読む", "godan", ["passive"]);
		assert.deepEqual(inflectVerb(passive.base, passive.verbClass, "past", true, false), ["読まれた"]);

		const [causative] = deriveVerb("待つ", "godan", ["causative"]);
		assert.deepEqual(inflectVerb(causative.base, causative.verbClass, "te", null, null), ["待たせて"]);

		const [potential] = deriveVerb("泳ぐ", "godan", ["potential"]);
		assert.deepEqual(inflectVerb(potential.base, potential.verbClass, "past", false, false), ["泳げなかった"]);
	});
});

describe("Derived forms accept 〜ないです like the present tense", () => {
	test("negative polite derived forms", () => {
		assert.deepEqual(conjugateVerb("書く", "godan", "Passive", false, true), ["書かれません", "書かれないです"]);
		assert.deepEqual(conjugateVerb("食べる", "ichidan", "Potential", false, true), [
			"食べられません",
			"食べられないです",
			"食べれません",
			"食べれないです",
		]);
	});

	test("the correction shown after a mistake is still the ません form", () => {
		const kaku = wordData.verbs.find((w) => w.kanji.includes("書"));
		const q = getAllConjugations(kaku).find((c) => c.type === "Passive" && c.affirmative === false && c.polite);
		assert.equal(q.validAnswers[0], "かかれません");
	});
});

describe("Dictionary opt-outs", () => {
	test("分かる is not asked in the potential", () => {
		const wakaru = wordData.verbs.find((w) => w.kanji.includes("分"));
		assert.ok(!getAllConjugations(wakaru).some((c) => c.type === "Potential"));
	});
});
