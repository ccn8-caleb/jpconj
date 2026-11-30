import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { DriveSync, textHash, STATE_KEY } from "../modules/sync/driveSync.js";
import { syncText } from "../modules/backup.js";

class TokenExpiredError extends Error {}
class AuthError extends Error {
	constructor(code) {
		super(code);
		this.code = code;
	}
}

/** An in-memory Drive app folder shared by "devices" */
function fakeDrive() {
	const files = new Map();
	let n = 0;
	const calls = [];
	return {
		files,
		calls,
		SYNC_FILE: "katachi.json",
		TokenExpiredError,
		expired: false,
		check() {
			if (this.expired) throw new TokenExpiredError("expired");
		},
		async findFile(token, name) {
			this.check();
			calls.push("find");
			return [...files.values()].find((f) => f.name === name)?.meta ?? null;
		},
		async getMeta(token, id) {
			this.check();
			calls.push("meta");
			return files.get(id)?.meta ?? null;
		},
		async download(token, id) {
			this.check();
			calls.push("download");
			return files.get(id).text;
		},
		async create(token, text, name) {
			this.check();
			calls.push("create");
			const meta = { id: `f${++n}`, version: "1" };
			files.set(meta.id, { name, text, meta });
			return meta;
		},
		async update(token, id, text) {
			this.check();
			calls.push("update");
			const f = files.get(id);
			f.text = text;
			f.meta = { ...f.meta, version: String(Number(f.meta.version) + 1) };
			return f.meta;
		},
	};
}

function fakeAuth({ token = "tok" } = {}) {
	return {
		AuthError,
		token,
		requests: 0,
		cachedToken() {
			return this.token;
		},
		async requestToken() {
			this.requests++;
			if (this.deny) throw new AuthError("popup_closed");
			this.token = "fresh";
			return this.token;
		},
		clearToken() {
			this.token = null;
		},
		async revoke() {
			this.token = null;
		},
	};
}

function memoryStorage() {
	const m = new Map();
	return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

const rec = (at, key, correct = true) => ({ at, key, answer: "x", correct, session: "s" });

function device(drive, data, auth = fakeAuth()) {
	const dev = { data, statuses: [], applied: 0 };
	dev.sync = new DriveSync({
		clientId: "id",
		drive,
		auth,
		storage: memoryStorage(),
		getLocal: async () => dev.data,
		applyMerged: async (merged) => {
			dev.applied++;
			dev.data = { ...merged, settings: dev.data.settings };
		},
		onStatus: (s) => dev.statuses.push(s.kind),
	});
	dev.auth = auth;
	return dev;
}

const empty = () => ({ progress: {}, attempts: [], maxScores: {}, settings: { mine: true }, resetAt: 0 });

describe("Drive sync", () => {
	test("first device uploads; second device merges both ways", async () => {
		const drive = fakeDrive();
		const a = device(drive, { ...empty(), attempts: [rec(1, "a|te|-|-")], progress: { "a|te|-|-": { box: 2, last: 1, seen: 1, correct: 1, due: 9 } } });
		await a.sync.connect();
		assert.deepEqual(drive.calls, ["find", "create"]);
		assert.deepEqual(a.statuses, ["busy", "ok"]);

		const b = device(drive, { ...empty(), attempts: [rec(2, "b|te|-|-", false)], maxScores: { 3: { score: 7 } } });
		await b.sync.connect();
		assert.equal(b.applied, 1, "B took A's answers");
		assert.deepEqual(b.data.attempts.map((r) => r.at), [1, 2]);
		assert.deepEqual(b.data.settings, { mine: true }, "settings stay per device");

		drive.calls.length = 0;
		await a.sync.sync();
		assert.equal(a.applied, 1, "A took B's answers");
		assert.equal(syncText(a.data), syncText(b.data));
		assert.ok(!drive.calls.includes("update"), "nothing new for Drive");
	});

	test("a quiet sync only checks the file version", async () => {
		const drive = fakeDrive();
		const a = device(drive, { ...empty(), attempts: [rec(1, "a|te|-|-")] });
		await a.sync.connect();
		drive.calls.length = 0;
		await a.sync.sync();
		assert.deepEqual(drive.calls, ["meta"]);
		a.data = { ...a.data, attempts: [...a.data.attempts, rec(5, "a|te|-|-")] };
		drive.calls.length = 0;
		await a.sync.sync();
		assert.deepEqual(drive.calls, ["meta", "download", "update"]);
	});

	test("a reset on one device isn't undone by the other", async () => {
		const drive = fakeDrive();
		const a = device(drive, { ...empty(), attempts: [rec(1, "a|te|-|-")], progress: { "a|te|-|-": { box: 1, last: 1, seen: 1 } } });
		const b = device(drive, empty());
		await a.sync.connect();
		await b.sync.connect();
		a.data = { ...empty(), resetAt: 10 };
		await a.sync.sync();
		await b.sync.sync();
		assert.equal(b.data.attempts.length, 0);
		assert.deepEqual(b.data.progress, {});
	});

	test("automatic syncs never open a sign-in popup", async () => {
		const drive = fakeDrive();
		const a = device(drive, empty(), fakeAuth({ token: null }));
		a.sync.state.enabled = true;
		await a.sync.sync();
		assert.equal(a.auth.requests, 0);
		assert.deepEqual(a.statuses, ["sign-in"]);
		await a.sync.sync({ interactive: true });
		assert.equal(a.auth.requests, 1);
		assert.equal(a.statuses.at(-1), "ok");
	});

	test("an expired token: Sync now signs in again; automatic sync waits", async () => {
		const drive = fakeDrive();
		const a = device(drive, empty());
		await a.sync.connect();
		drive.expired = true;
		await a.sync.sync();
		assert.equal(a.statuses.at(-1), "sign-in");
		drive.expired = false;
		a.auth.token = "stale";
		const realMeta = drive.getMeta.bind(drive);
		let first = true;
		drive.getMeta = async (...args) => {
			if (first) {
				first = false;
				throw new TokenExpiredError("expired");
			}
			return realMeta(...args);
		};
		await a.sync.sync({ interactive: true });
		assert.equal(a.auth.requests, 1);
		assert.equal(a.statuses.at(-1), "ok");
	});

	test("closing the popup on the first connect leaves sync off", async () => {
		const auth = fakeAuth({ token: null });
		auth.deny = true;
		const a = device(fakeDrive(), empty(), auth);
		await a.sync.connect();
		assert.equal(a.sync.enabled, false);
		assert.equal(a.statuses.at(-1), "off");
	});

	test("disconnect forgets the sync state", async () => {
		const drive = fakeDrive();
		const a = device(drive, empty());
		await a.sync.connect();
		await a.sync.disconnect();
		assert.equal(a.sync.enabled, false);
		assert.equal(a.statuses.at(-1), "off");
	});

	test("hash notices any change", () => {
		assert.notEqual(textHash("abc"), textHash("abd"));
		assert.equal(textHash("書く"), textHash("書く"));
		assert.equal(STATE_KEY, "katachi_gdrive");
	});
});
