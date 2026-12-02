import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { VoicePlayer, VOICES, SYSTEM_VOICE, DEFAULT_VOICE, fallbackReason, validVoiceId, clipUrl, getVoice } from "../plugins/voicePack.js";
import { getAllConjugations } from "../modules/questionBuilder.js";
import { wordData } from "../data/dict/index.js";
import { wordId } from "../modules/words.js";

const kuru = wordData.verbs.find((e) => wordId(e) === "来る");
const causativePassive = getAllConjugations(kuru).find(
	(c) => c.type === "Causative-Passive" && c.affirmative === true && c.polite === false
);
/** Waits until cond() holds: the clip id is a SHA-1 digest, which finishes asynchronously. */
async function until(cond) {
	for (let i = 0; i < 200 && !cond(); i++) await new Promise((r) => setTimeout(r, 5));
	assert.ok(cond(), "timed out waiting");
}

const GOOD = { baseUrl: "https://vox.example", canPlayOpus: true, online: true, hasCrypto: true };

/** A stand-in for <audio>: `behaviour` decides what happens when play() is called. */
class FakeAudio extends EventTarget {
	constructor(src, behaviour) {
		super();
		this.src = src;
		this.behaviour = behaviour;
		this.paused = true;
	}
	play() {
		this.paused = false;
		switch (this.behaviour) {
			case "plays":
				queueMicrotask(() => this.dispatchEvent(new Event("playing")));
				return Promise.resolve();
			case "404":
				queueMicrotask(() => this.dispatchEvent(new Event("error")));
				return new Promise(() => {}); // play() never settles when the source fails
			case "rejects":
				return Promise.reject(Object.assign(new Error("blocked"), { name: "NotAllowedError" }));
			case "stalls":
				return new Promise(() => {});
		}
	}
	pause() {
		this.paused = true;
	}
	removeAttribute(name) {
		if (name === "src") this.src = "";
	}
}

function setup({ behaviour = "plays", environment = GOOD } = {}) {
	const calls = { spoken: [], logged: [], audios: [], timers: [] };
	const player = new VoicePlayer({
		createAudio: (url) => {
			const a = new FakeAudio(url, behaviour);
			calls.audios.push(a);
			return a;
		},
		speak: (text) => calls.spoken.push(text),
		environment: () => environment,
		log: (m) => calls.logged.push(m),
		// Timers only fire when the test says so
		setTimer: (fn) => (calls.timers.push(fn), calls.timers.length),
		clearTimer: () => {},
	});
	return { player, calls };
}

describe("voice packs", () => {
	test("plays the answer's clip from <base>/<voice>/<pack>/<id>.ogg", async () => {
		const { player, calls } = setup();
		assert.equal(await player.play("tsumugi", kuru, causativePassive), "clip");
		assert.equal(calls.audios[0].src, "https://vox.example/tsumugi/1/b7374ddfd6d4.ogg");
		assert.deepEqual(calls.spoken, []);
		assert.deepEqual(calls.logged, []);
	});

	test("the system voice reads the kana answer, as before, without a fallback message", async () => {
		const { player, calls } = setup();
		assert.equal(await player.play(SYSTEM_VOICE, kuru, causativePassive), "system");
		assert.deepEqual(calls.spoken, ["こさせられる"]);
		assert.equal(calls.audios.length, 0);
		assert.deepEqual(calls.logged, []);
	});

	for (const [what, environment, reason] of [
		["a browser without Ogg Opus", { ...GOOD, canPlayOpus: false }, /Ogg Opus/],
		["offline", { ...GOOD, online: false }, /offline/],
		["a build without a voice pack URL", { ...GOOD, baseUrl: "" }, /URL/],
		["a page without Web Crypto", { ...GOOD, hasCrypto: false }, /Web Crypto/],
	]) {
		test(`falls back to the system voice for ${what}, and says why`, async () => {
			const { player, calls } = setup({ environment });
			assert.equal(await player.play("tsumugi", kuru, causativePassive), "system");
			assert.deepEqual(calls.spoken, ["こさせられる"]);
			assert.equal(calls.audios.length, 0);
			assert.match(calls.logged[0], reason);
		});
	}

	test("falls back when the clip is missing or fails to load", async () => {
		const { player, calls } = setup({ behaviour: "404" });
		assert.equal(await player.play("ami", kuru, causativePassive), "system");
		assert.deepEqual(calls.spoken, ["こさせられる"]);
		assert.match(calls.logged[0], /ami\/b7374ddfd6d4 failed to load/);
	});

	test("falls back when the browser refuses to play", async () => {
		const { player, calls } = setup({ behaviour: "rejects" });
		assert.equal(await player.play("tsumugi", kuru, causativePassive), "system");
		assert.match(calls.logged[0], /NotAllowedError/);
	});

	test("falls back when the clip doesn't start in time, and silences it", async () => {
		const { player, calls } = setup({ behaviour: "stalls" });
		const result = player.play("tsumugi", kuru, causativePassive);
		await until(() => calls.timers.length === 1);
		calls.timers[0]();
		assert.equal(await result, "system");
		assert.equal(calls.audios[0].paused, true);
		assert.equal(calls.audios[0].src, "");
		assert.match(calls.logged[0], /didn't start/);
	});

	test("a newer answer stops the one being read, which then stays silent", async () => {
		const { player, calls } = setup({ behaviour: "stalls" });
		const first = player.play("tsumugi", kuru, causativePassive);
		await until(() => calls.timers.length === 1);
		const second = player.play(SYSTEM_VOICE, kuru, causativePassive);
		assert.equal(await first, "stopped");
		assert.equal(await second, "system");
		calls.timers[0](); // the first clip's timeout firing late changes nothing
		assert.deepEqual(calls.spoken, ["こさせられる"]);
		assert.equal(calls.audios[0].paused, true);
	});
});

describe("in a browser", () => {
	// Browsers' setTimeout/clearTimeout throw "Illegal invocation" when called as a method of
	// another object; Node's don't. 0.9.11 stored them on the player and called
	// this.setTimer(...), so in browsers the clip loaded but never played.
	function withBrowserTimers(fn) {
		const real = { setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout };
		const strict = (name) =>
			function (...args) {
				if (this !== undefined && this !== globalThis) throw new TypeError(`Illegal invocation (${name})`);
				return real[name].apply(globalThis, args);
			};
		globalThis.setTimeout = strict("setTimeout");
		globalThis.clearTimeout = strict("clearTimeout");
		return Promise.resolve()
			.then(fn)
			.finally(() => Object.assign(globalThis, real));
	}

	test("the player's own timers work with browser-style setTimeout", () =>
		withBrowserTimers(async () => {
			const spoken = [];
			const reported = [];
			const player = new VoicePlayer({
				createAudio: (url) => new FakeAudio(url, "plays"),
				speak: (text) => spoken.push(text),
				environment: () => GOOD,
				log: () => {},
				report: (m, err) => reported.push(`${m} ${err}`),
			});
			assert.equal(await player.play("tsumugi", kuru, causativePassive), "clip");
			assert.deepEqual(spoken, []);
			assert.deepEqual(reported, []);
		}));

	test("an unexpected error is reported, and the system voice still reads the answer", async () => {
		const spoken = [];
		const reported = [];
		const player = new VoicePlayer({
			createAudio: () => {
				throw new Error("boom");
			},
			speak: (text) => spoken.push(text),
			environment: () => GOOD,
			log: () => {},
			report: (m, err) => reported.push(`${m} ${err}`),
		});
		assert.equal(await player.play("tsumugi", kuru, causativePassive), "system");
		assert.deepEqual(spoken, ["こさせられる"]);
		assert.match(reported[0], /using the system voice.*boom/);
	});
});

describe("voice choices", () => {
	test("つむぎ is the default, and an unknown stored choice falls back to it", () => {
		assert.equal(DEFAULT_VOICE, "tsumugi");
		assert.equal(validVoiceId(null), "tsumugi");
		assert.equal(validVoiceId("jvnv-F1"), "tsumugi");
		assert.equal(validVoiceId(SYSTEM_VOICE), SYSTEM_VOICE);
		assert.equal(validVoiceId("ami"), "ami");
	});

	test("every voice has a pack number, both labels and its licence credit", () => {
		assert.ok(VOICES.length >= 1);
		for (const v of VOICES) {
			assert.match(v.id, /^[a-z0-9-]+$/, v.id);
			assert.ok(Number.isInteger(v.pack) && v.pack >= 1, `${v.id} pack`);
			assert.ok(v.labelJa && v.labelEn && v.credit && v.creditUrl, `${v.id} labels and credit`);
		}
		assert.ok(getVoice(DEFAULT_VOICE), "the default voice exists");
	});

	test("clip URLs", () => {
		assert.equal(clipUrl("https://vox.example", { id: "ami", pack: 2 }, "abc"), "https://vox.example/ami/2/abc.ogg");
		assert.equal(fallbackReason("tsumugi", GOOD), null);
		assert.match(fallbackReason("nope", GOOD), /unknown voice/);
	});
});
