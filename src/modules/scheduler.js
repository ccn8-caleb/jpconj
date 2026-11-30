// Spaced-repetition scheduling for drill items (one item = one word in one form/variant).
//
// Each item sits in a Leitner box. A correct answer moves it up a box and schedules the next
// review further out; a wrong answer drops it to box 0, where it's asked again after a couple of
// other questions. Pure functions with injected time and randomness, so they're unit-testable.
//
// A record looks like { box, due, seen, correct, last } (times in ms since the epoch).
// Records without a box (never scheduled, e.g. migrated from the old stats) count as new.

export const MINUTE = 60 * 1000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

/** Wait before the next review, by box. Box 0 is "missed: ask again soon". */
export const INTERVALS = Object.freeze([0, 5 * MINUTE, HOUR, DAY, 3 * DAY, 7 * DAY, 21 * DAY, 60 * DAY]);
export const MAX_BOX = INTERVALS.length - 1;

/** A new item answered correctly the first time is probably known: next see it in an hour. */
export const FIRST_CORRECT_BOX = 2;

/** The last RECENT_GAP items asked are never asked again immediately (as in the original app). */
export const RECENT_GAP = 2;

/** While reviews are due, this share of questions introduces new items instead. */
export const NEW_SHARE = 0.25;

/** How many of the soonest-due items to choose from when nothing is due and nothing is new. */
const AHEAD_POOL = 10;

/** The record after answering. `record` may be undefined for an item never seen. */
export function schedule(record, isCorrect, now) {
	const isNew = record?.box === undefined;
	let box;
	if (!isCorrect) box = 0;
	else if (isNew) box = FIRST_CORRECT_BOX;
	else box = Math.min(record.box + 1, MAX_BOX);

	return {
		...record,
		box,
		due: now + INTERVALS[box],
		seen: (record?.seen ?? 0) + 1,
		correct: (record?.correct ?? 0) + (isCorrect ? 1 : 0),
		last: now,
	};
}

const pickRandom = (list, random) => list[Math.floor(random() * list.length)];

/**
 * Chooses the next question.
 *
 * @param {Array<{key: string, groupKey?: string|null}>} candidates questions allowed by the settings
 * @param {(key: string) => Object|undefined} getRecord progress record for an item key
 * @param {Object} options
 * @param {number} options.now current time (ms)
 * @param {() => number} [options.random] random number in [0, 1)
 * @param {string[]} [options.recent] keys asked so far this session, most recent last
 * @param {string|null} [options.lastGroupKey] groupKey of the last question: related words
 *   (e.g. する and 勉強する) aren't asked in the same form back to back
 * @returns {{item: Object, reason: "relearn"|"review"|"new"|"ahead", counts: {relearn: number, review: number, new: number}}}
 */
export function pickNext(candidates, getRecord, { now, random = Math.random, recent = [], lastGroupKey = null }) {
	const blocked = new Set(recent.slice(-RECENT_GAP));
	const relearn = [];
	const review = [];
	const fresh = [];
	const ahead = [];

	for (const item of candidates) {
		if (blocked.has(item.key) || (lastGroupKey && item.groupKey === lastGroupKey)) continue;
		const record = getRecord(item.key);
		if (record?.box === undefined) fresh.push(item);
		else if (record.due > now) ahead.push(item);
		else if (record.box === 0) relearn.push(item);
		else review.push(item);
	}
	const counts = { relearn: relearn.length, review: review.length, new: fresh.length };

	if (relearn.length) {
		// The item missed longest ago comes back first
		const due = (item) => getRecord(item.key).due;
		return { item: relearn.reduce((a, b) => (due(b) < due(a) ? b : a)), reason: "relearn", counts };
	}
	if (review.length && fresh.length) {
		return random() < NEW_SHARE
			? { item: pickRandom(fresh, random), reason: "new", counts }
			: { item: pickRandom(review, random), reason: "review", counts };
	}
	if (review.length) return { item: pickRandom(review, random), reason: "review", counts };
	if (fresh.length) return { item: pickRandom(fresh, random), reason: "new", counts };
	if (ahead.length) {
		// Everything has been seen and nothing is due: practise what's coming up soonest
		const soonest = ahead.sort((a, b) => getRecord(a.key).due - getRecord(b.key).due).slice(0, AHEAD_POOL);
		return { item: pickRandom(soonest, random), reason: "ahead", counts };
	}

	// Tiny pools: everything was excluded as recent. Avoid only the very last question if possible.
	const last = recent[recent.length - 1];
	const others = candidates.filter((item) => item.key !== last);
	return { item: pickRandom(others.length ? others : candidates, random), reason: "ahead", counts };
}
