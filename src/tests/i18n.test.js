import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { FORMS } from "../modules/forms.js";
import { t, getLang } from "../modules/i18n.js";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");

test("every data-ja has a matching non-empty data-en, and vice versa", () => {
	const tags = html.match(/<[^>]*data-(?:ja|en)=[^>]*>/g) ?? [];
	assert.ok(tags.length > 40, `found ${tags.length} translatable elements`);
	for (const tag of tags) {
		const ja = tag.match(/data-ja="([^"]*)"/)?.[1];
		const en = tag.match(/data-en="([^"]*)"/)?.[1];
		assert.ok(ja && en, `missing a language in: ${tag}`);
	}
	for (const tag of html.match(/<[^>]*data-title-(?:ja|en)=[^>]*>/g) ?? []) {
		assert.ok(/data-title-ja="[^"]+"/.test(tag) && /data-title-en="[^"]+"/.test(tag), `missing a title language in: ${tag}`);
	}
});

test("rich-text footer lines have both languages", () => {
	assert.equal((html.match(/class="i18n-ja"/g) ?? []).length, (html.match(/class="i18n-en"/g) ?? []).length);
});

test("the switch offers both languages", () => {
	assert.match(html, /data-set-lang="ja"/);
	assert.match(html, /data-set-lang="en"/);
});

test("every form has a Japanese label (display only; the English label is a stored key)", () => {
	for (const form of FORMS) assert.ok(form.labelJa, `${form.id} needs "labelJa" in forms.json`);
});

test("outside a browser the language is English", () => {
	assert.equal(getLang(), "en");
	assert.equal(t("日本語", "English"), "English");
});
