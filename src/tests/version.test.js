import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { APP_VERSION, BUILD, BUILD_DATE, versionLabel } from "../modules/version.js";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("version.js and package.json agree", () => {
	assert.equal(JSON.parse(read("../../package.json")).version, APP_VERSION);
});

test("the version has a changelog entry", () => {
	assert.match(read("../../CHANGELOG.md"), new RegExp(`^## \\[${APP_VERSION.replace(/\./g, "\\.")}\\]`, "m"));
});

test("the repository holds the unstamped placeholders the deploy workflow replaces", () => {
	assert.equal(BUILD, "dev");
	assert.equal(BUILD_DATE, "");
	assert.match(read("../index.html"), /<meta name="app-version" content="dev">/);
	assert.equal(versionLabel(), `v${APP_VERSION} · dev build`);
});
