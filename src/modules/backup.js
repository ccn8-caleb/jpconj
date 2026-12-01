// Backups, transfer links and sync: one JSON snapshot of a learner's data, and how two snapshots
// merge. Pure (gzip helpers use the standard CompressionStream, in browsers and Node 18+).
//
// Snapshot (format 1):
//   { app: "katachi", format: 1, appVersion, exportedAt, resetAt, resetDecidedAt,
//     progress: { itemKey: { box, due, seen, correct, last } },     // modules/progress.js
//     attempts: [[at, key, answer, correct, kind, detail, ms, session], ...],  // compact attempts.js records
//     maxScores: { scoreIndex: { score } },                          // best streaks per settings combination
//     settings: { ... } }                                            // drill settings (restore only; sync leaves them alone)
//
// Merging is conflict-free: per question the more recent review wins, answer histories are
// combined, best streaks take the higher score, and anything older than resetAt is dropped, so a
// reset on one device isn't undone by another. Of two reset points, the one decided last wins
// (resetDecidedAt): "delete all" decides one, and so does restoring a backup, which brings back
// the backup's own reset point. That way a backup can undo an accidental "delete all".

import { MAX_ATTEMPTS } from "./attempts.js";

export const APP_ID = "katachi";
export const FORMAT = 1;

// --------------------------------------------------------------------------- attempts

/** attempts.js record -> compact array */
export function packAttempt(r) {
	return [r.at, r.key, r.answer, r.correct ? 1 : 0, r.kind ?? null, r.detail ?? null, r.ms ?? null, r.session ?? null];
}

/** compact array -> attempts.js record (optional fields only when present) */
export function unpackAttempt([at, key, answer, correct, kind, detail, ms, session]) {
	const r = { at, key, answer, correct: Boolean(correct) };
	if (kind) r.kind = kind;
	if (detail) r.detail = detail;
	if (Number.isFinite(ms)) r.ms = ms;
	if (session) r.session = session;
	return r;
}

const attemptId = (r) => `${r.at}|${r.key}|${r.session ?? ""}|${r.answer}`;

/** Union of two attempt lists (records), oldest first, without duplicates, at most `max`. */
export function mergeAttempts(a, b, { resetAt = 0, max = MAX_ATTEMPTS } = {}) {
	const seen = new Map();
	for (const r of [...a, ...b]) {
		if (r.at < resetAt) continue;
		const id = attemptId(r);
		if (!seen.has(id)) seen.set(id, r);
	}
	return [...seen.values()].sort((x, y) => x.at - y.at).slice(-max);
}

// --------------------------------------------------------------------------- progress

/**
 * Per question: the record reviewed more recently decides the schedule. Counts take the larger of
 * the two, so answers given on both devices since the last sync are never counted twice.
 */
export function mergeProgress(a, b, { resetAt = 0 } = {}) {
	const out = {};
	for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
		const x = a[key];
		const y = b[key];
		const keep = (r) => r && (r.last ?? 0) >= resetAt;
		const candidates = [x, y].filter(keep);
		if (!candidates.length) continue;
		if (candidates.length === 1) {
			out[key] = { ...candidates[0] };
			continue;
		}
		const newer = (y.last ?? 0) > (x.last ?? 0) ? y : x;
		out[key] = {
			...newer,
			seen: Math.max(x.seen ?? 0, y.seen ?? 0),
			correct: Math.max(x.correct ?? 0, y.correct ?? 0),
		};
	}
	return out;
}

export function mergeMaxScores(a = {}, b = {}) {
	const out = {};
	for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
		out[k] = { score: Math.max(a[k]?.score ?? 0, b[k]?.score ?? 0) };
	}
	return out;
}

// --------------------------------------------------------------------------- snapshots

/**
 * @param {Object} data { progress, attempts (records), maxScores, settings, resetAt }
 */
export function buildSnapshot(
	{ progress = {}, attempts = [], maxScores = {}, settings = null, resetAt = 0, resetDecidedAt = 0 },
	{ appVersion = "", now = Date.now() } = {}
) {
	return {
		app: APP_ID,
		format: FORMAT,
		appVersion,
		exportedAt: now,
		resetAt,
		resetDecidedAt,
		progress,
		attempts: attempts.map(packAttempt),
		maxScores,
		settings,
	};
}

/**
 * Checks and expands a snapshot (as parsed JSON) into { progress, attempts (records), maxScores,
 * settings, resetAt, exportedAt, appVersion }. Throws an Error with a `code` for anything else.
 */
export function readSnapshot(data) {
	const fail = (code) => Object.assign(new Error(code), { code });
	if (!data || typeof data !== "object" || data.app !== APP_ID) throw fail("not-katachi");
	if (data.format > FORMAT) throw fail("newer-format");
	if (typeof data.progress !== "object" || data.progress === null || !Array.isArray(data.attempts)) throw fail("damaged");
	const attempts = data.attempts.filter((a) => Array.isArray(a) && Number.isFinite(a[0]) && typeof a[1] === "string").map(unpackAttempt);
	const progress = {};
	for (const [key, r] of Object.entries(data.progress)) {
		if (typeof key === "string" && key.split("|").length === 4 && r && typeof r === "object") progress[key] = r;
	}
	return {
		progress,
		attempts,
		maxScores: data.maxScores && typeof data.maxScores === "object" ? data.maxScores : {},
		settings: data.settings && typeof data.settings === "object" ? data.settings : null,
		resetAt: Number.isFinite(data.resetAt) ? data.resetAt : 0,
		resetDecidedAt: Number.isFinite(data.resetDecidedAt) ? data.resetDecidedAt : 0,
		exportedAt: Number.isFinite(data.exportedAt) ? data.exportedAt : null,
		appVersion: typeof data.appVersion === "string" ? data.appVersion : "",
	};
}

/**
 * Merges two expanded snapshots. Settings come from `local` (each device keeps its own).
 */
export function mergeData(local, remote) {
	const { resetAt, resetDecidedAt } = latestReset(local, remote);
	return {
		progress: mergeProgress(local.progress ?? {}, remote.progress ?? {}, { resetAt }),
		attempts: mergeAttempts(local.attempts ?? [], remote.attempts ?? [], { resetAt }),
		maxScores: mergeMaxScores(local.maxScores, remote.maxScores),
		settings: local.settings ?? null,
		resetAt,
		resetDecidedAt,
	};
}

/** Of two reset points, the one decided last (ties: the later point). */
export function latestReset(a, b) {
	const pick = (x) => ({ resetAt: x.resetAt ?? 0, resetDecidedAt: x.resetDecidedAt ?? x.resetAt ?? 0 });
	const [x, y] = [pick(a), pick(b)];
	if (x.resetDecidedAt !== y.resetDecidedAt) return x.resetDecidedAt > y.resetDecidedAt ? x : y;
	return x.resetAt >= y.resetAt ? x : y;
}

/** What a snapshot holds, for confirmation dialogs. */
export function describeData(data) {
	const days = new Set(data.attempts.map((a) => new Date(a.at).toDateString()));
	return {
		questions: Object.values(data.progress).filter((r) => r.seen > 0).length,
		answers: data.attempts.length,
		days: days.size,
		last: data.attempts.length ? data.attempts[data.attempts.length - 1].at : null,
	};
}

/** Canonical text of the parts that sync, to tell whether anything changed. */
export function syncText(data) {
	const keys = Object.keys(data.progress).sort();
	return JSON.stringify({
		resetAt: data.resetAt ?? 0,
		resetDecidedAt: data.resetDecidedAt ?? 0,
		progress: keys.map((k) => [k, data.progress[k]]),
		attempts: data.attempts.map(packAttempt),
		maxScores: Object.keys(data.maxScores ?? {}).sort().map((k) => [k, data.maxScores[k].score]),
	});
}

// --------------------------------------------------------------------------- transfer links

export async function gzipBase64url(text) {
	const stream = new Blob([text]).stream().pipeThrough(new CompressionStream("gzip"));
	const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
	let bin = "";
	for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function gunzipBase64url(b64) {
	const bin = atob(b64.replace(/-/g, "+").replace(/_/g, "/"));
	const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
	const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
	return new Response(stream).text();
}

/** What a transfer link puts before its payload: <app URL>#import=<payload>. */
export const LINK_PREFIX = "#import=";

/**
 * The payload for a transfer link: the whole snapshot when it fits in `limit` characters,
 * otherwise only the most recent answer history that fits (progress, streaks and settings always
 * go). Returns { payload, attemptsIncluded, attemptsTotal }.
 */
export async function transferPayload(snapshot, { limit = 60_000 } = {}) {
	const total = snapshot.attempts.length;
	let keep = total;
	for (;;) {
		const payload = await gzipBase64url(JSON.stringify({ ...snapshot, attempts: snapshot.attempts.slice(total - keep) }));
		if (payload.length <= limit || keep === 0) return { payload, attemptsIncluded: keep, attemptsTotal: total };
		// Shrink in proportion to the overshoot, and at least by a tenth
		keep = Math.max(0, Math.min(Math.floor(keep * 0.9), Math.floor((keep * limit) / payload.length)));
	}
}
