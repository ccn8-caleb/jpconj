// Statistics for the stats page, from the attempt log (attempts.js) and the scheduler's progress
// (progress.js). Pure; days are local calendar days, keyed "YYYY-MM-DD".
import { parseItemKey } from "./progress.js";
import { questionHistory } from "./review.js";
import { MAX_BOX } from "./scheduler.js";

export const DAY = 24 * 60 * 60 * 1000;
/** A question counts as mastered from this box on (next review a week or more away). */
export const MASTERED_BOX = 5;
export const LEECH_MISSES = 3;

const pad = (n) => String(n).padStart(2, "0");
/** Local calendar day of a timestamp, "YYYY-MM-DD". */
export const dayKey = (ts) => {
	const d = new Date(ts);
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
/** Local midnight at the start of a timestamp's day. */
export const startOfDay = (ts) => {
	const d = new Date(ts);
	d.setHours(0, 0, 0, 0);
	return d.getTime();
};
/** `n` calendar days after a day start (safe across daylight-saving changes). */
export const addDays = (dayStart, n) => {
	const d = new Date(dayStart);
	d.setDate(d.getDate() + n);
	return d.getTime();
};

/** Attempts answered within the last `days` calendar days (today included); all when days is null. */
export function inRange(attempts, days, now = Date.now()) {
	if (days == null) return attempts;
	const from = addDays(startOfDay(now), -(days - 1));
	return attempts.filter((a) => a.at >= from && a.at <= now);
}

/** Map dayKey -> { answers, correct } */
export function byDay(attempts) {
	const days = new Map();
	for (const a of attempts) {
		const k = dayKey(a.at);
		const d = days.get(k) ?? { answers: 0, correct: 0 };
		d.answers++;
		if (a.correct) d.correct++;
		days.set(k, d);
	}
	return days;
}

/**
 * One entry per calendar day for the last `days` days, oldest first:
 *   [{ day, start, answers, correct }]
 */
export function dailySeries(attempts, days, now = Date.now()) {
	const counts = byDay(attempts);
	const today = startOfDay(now);
	const out = [];
	for (let i = days - 1; i >= 0; i--) {
		const start = addDays(today, -i);
		const day = dayKey(start);
		out.push({ day, start, ...(counts.get(day) ?? { answers: 0, correct: 0 }) });
	}
	return out;
}

/**
 * Groups a daily series into buckets of `size` days (newest bucket ends today), for trends over
 * long ranges: [{ start, end, answers, correct }]
 */
export function bucket(series, size) {
	const out = [];
	for (let end = series.length; end > 0; end -= size) {
		const days = series.slice(Math.max(0, end - size), end);
		out.unshift({
			start: days[0].start,
			end: days[days.length - 1].start,
			answers: days.reduce((n, d) => n + d.answers, 0),
			correct: days.reduce((n, d) => n + d.correct, 0),
		});
	}
	return out;
}

/**
 * Days practised in a row, ending today (or yesterday, if today has no answers yet), and the
 * longest run ever.
 */
export function dayStreaks(attempts, now = Date.now()) {
	const days = new Set(attempts.map((a) => dayKey(a.at)));
	let current = 0;
	let day = startOfDay(now);
	if (!days.has(dayKey(day))) day = addDays(day, -1);
	while (days.has(dayKey(day))) {
		current++;
		day = addDays(day, -1);
	}
	let longest = 0;
	let run = 0;
	let prev = null;
	for (const k of [...days].sort()) {
		const start = new Date(`${k}T00:00:00`).getTime();
		run = prev !== null && dayKey(addDays(prev, 1)) === k ? run + 1 : 1;
		longest = Math.max(longest, run);
		prev = start;
	}
	return { current, longest };
}

const median = (values) => {
	if (!values.length) return null;
	const sorted = [...values].sort((a, b) => a - b);
	const mid = sorted.length >> 1;
	return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

/** Headline numbers for a set of attempts. */
export function summary(attempts) {
	const correct = attempts.filter((a) => a.correct).length;
	return {
		answers: attempts.length,
		correct,
		accuracy: attempts.length ? correct / attempts.length : null,
		medianMs: median(attempts.map((a) => a.ms).filter(Number.isFinite)),
		questions: new Set(attempts.map((a) => a.key)).size,
	};
}

/** Scheduler state over every question answered: due now, mastered, learning. */
export function progressSummary(entries, now = Date.now()) {
	let due = 0;
	let mastered = 0;
	let learning = 0;
	for (const [, r] of entries) {
		if (r.box === undefined) continue;
		if (r.due <= now) due++;
		if (r.box >= MASTERED_BOX) mastered++;
		else learning++;
	}
	return { due, mastered, learning, maxBox: MAX_BOX };
}

/**
 * Reviews coming due on each of the next `days` days (today first, including anything overdue):
 *   [{ day, start, due }]
 */
export function forecast(entries, days = 14, now = Date.now()) {
	const today = startOfDay(now);
	const out = Array.from({ length: days }, (_, i) => {
		const start = addDays(today, i);
		return { day: dayKey(start), start, due: 0 };
	});
	const index = new Map(out.map((d, i) => [d.day, i]));
	for (const [, r] of entries) {
		if (r.box === undefined || !Number.isFinite(r.due)) continue;
		const i = r.due <= now ? 0 : index.get(dayKey(r.due));
		if (i !== undefined) out[i].due++;
	}
	return out;
}

/** Accuracy per form id: [{ formId, answers, correct }], in `order` (form ids) when given. */
export function byForm(attempts, order = null) {
	const forms = new Map();
	for (const a of attempts) {
		const { formId } = parseItemKey(a.key);
		const f = forms.get(formId) ?? { formId, answers: 0, correct: 0 };
		f.answers++;
		if (a.correct) f.correct++;
		forms.set(formId, f);
	}
	const list = [...forms.values()];
	if (order) {
		const rank = new Map(order.map((id, i) => [id, i]));
		return list.sort((a, b) => (rank.get(a.formId) ?? 99) - (rank.get(b.formId) ?? 99));
	}
	return list;
}

/** Wrong answers per diagnosis kind, most common first: [{ kind, count }] */
export function mistakeKinds(attempts) {
	const kinds = new Map();
	for (const a of attempts) {
		if (a.correct) continue;
		const kind = a.kind ?? "unknown";
		kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
	}
	return [...kinds.entries()].map(([kind, count]) => ({ kind, count })).sort((a, b) => b.count - a.count);
}

/**
 * Leeches: questions missed LEECH_MISSES or more times, worst first.
 *   [{ key, attempts, misses, lastCorrect, lastAt }]
 */
export function leeches(attempts, { minMisses = LEECH_MISSES } = {}) {
	return [...questionHistory(attempts).values()]
		.filter((h) => h.misses >= minMisses)
		.sort((a, b) => b.misses - a.misses || b.misses / b.attempts - a.misses / a.attempts || b.lastMissAt - a.lastMissAt);
}

/**
 * The heatmap's grid: `weeks` columns of 7 days (Sunday first), ending with the week containing
 * today. Days after today are null.
 *   [[{ day, start, answers, correct } | null, ...7], ...]
 */
export function heatmapWeeks(attempts, weeks = 26, now = Date.now()) {
	const counts = byDay(attempts);
	const today = startOfDay(now);
	const firstSunday = addDays(today, -new Date(today).getDay() - 7 * (weeks - 1));
	const grid = [];
	for (let w = 0; w < weeks; w++) {
		const column = [];
		for (let d = 0; d < 7; d++) {
			const start = addDays(firstSunday, w * 7 + d);
			const day = dayKey(start);
			column.push(start > today ? null : { day, start, ...(counts.get(day) ?? { answers: 0, correct: 0 }) });
		}
		grid.push(column);
	}
	return grid;
}

/**
 * Heatmap level 0-4 for a day's answer count, relative to the busiest day shown (quartiles of the
 * non-empty days, so one huge day doesn't wash out the rest).
 */
export function heatLevels(counts) {
	const nonZero = counts.filter((c) => c > 0).sort((a, b) => a - b);
	if (!nonZero.length) return () => 0;
	const q = (p) => nonZero[Math.min(nonZero.length - 1, Math.floor(p * nonZero.length))];
	const [q1, q2, q3] = [q(0.25), q(0.5), q(0.75)];
	const max = nonZero[nonZero.length - 1];
	return (c) => (c <= 0 ? 0 : c >= max ? 4 : c <= q1 ? 1 : c <= q2 ? 2 : c <= q3 ? 3 : 4);
}
