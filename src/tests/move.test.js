import { test } from "node:test";
import assert from "node:assert/strict";
import { MOVED, moveTarget, hasData, moveUrl } from "../modules/move.js";

test("only the old addresses move, and each goes to an https origin", () => {
	assert.equal(moveTarget("jpconj.concatn8.com"), "https://katachi.concatn8.com");
	assert.equal(moveTarget("katachi.concatn8.com"), null);
	assert.equal(moveTarget("localhost"), null);
	assert.equal(moveTarget("toString"), null, "inherited object keys aren't hostnames");
	for (const [from, to] of Object.entries(MOVED)) {
		assert.match(to, /^https:\/\/[^/]+$/, `${from} moves to a bare https origin`);
		assert.equal(moveTarget(new URL(to).hostname), null, `${to} must not move again`);
	}
});

test("a device with no progress, answers or streaks has nothing to carry", () => {
	assert.equal(hasData({}), false);
	assert.equal(hasData({ progress: {}, attempts: [], maxScores: [{ score: 0 }] }), false);
	assert.equal(hasData({ progress: { "書く|te|-|-": {} } }), true);
	assert.equal(hasData({ attempts: [{ at: 1 }] }), true);
	assert.equal(hasData({ maxScores: [{ score: 3 }] }), true);
});

test("the new address keeps the page and query, and adds the transfer link's fragment", () => {
	assert.equal(moveUrl("https://katachi.concatn8.com"), "https://katachi.concatn8.com/");
	assert.equal(
		moveUrl("https://katachi.concatn8.com", { pathname: "/", search: "?x=1", payload: "abc" }),
		"https://katachi.concatn8.com/?x=1#import=abc"
	);
});
