// Mistake review from the attempt log (attempts.js): which questions to review, and which
// patterns of mistakes ("weak spots") to drill. Pure; questions are the app's Word objects
// ({ key, wordJSON, conjugation }).
import { getForm } from "./forms.js";
import { parseItemKey } from "./progress.js";

export const DAY = 24 * 60 * 60 * 1000;
export const REVIEW_WINDOW = 30 * DAY;

// ---------------------------------------------------------------------------
// Mistakes to review
// ---------------------------------------------------------------------------

/**
 * Per question: { key, attempts, misses, lastMissAt, lastAt, lastCorrect }, from the log.
 */
export function questionHistory(attempts) {
	const byKey = new Map();
	for (const a of attempts) {
		const h = byKey.get(a.key) ?? { key: a.key, attempts: 0, misses: 0, lastMissAt: 0, lastAt: 0, lastCorrect: true };
		h.attempts++;
		if (!a.correct) {
			h.misses++;
			h.lastMissAt = Math.max(h.lastMissAt, a.at);
		}
		if (a.at >= h.lastAt) {
			h.lastAt = a.at;
			h.lastCorrect = a.correct;
		}
		byKey.set(a.key, h);
	}
	return byKey;
}

/**
 * Questions worth reviewing, most urgent first:
 *   - missed within the window and not answered correctly since, or
 *   - "leeches": missed three or more times within the window, however they went last.
 * Ordered by recency of the last miss, then by how often they were missed.
 */
export function mistakeQueue(attempts, { now = Date.now(), window = REVIEW_WINDOW } = {}) {
	const recent = attempts.filter((a) => now - a.at <= window);
	return [...questionHistory(recent).values()]
		.filter((h) => h.misses > 0 && (!h.lastCorrect || h.misses >= 3))
		.sort((a, b) => b.lastMissAt - a.lastMissAt || b.misses - a.misses)
		.map((h) => ({ ...h, leech: h.misses >= 3 }));
}

// ---------------------------------------------------------------------------
// Weak spots: diagnosed mistakes grouped into drillable patterns
// ---------------------------------------------------------------------------

// Kana at each godan row, to tell a る-verb lookalike (帰る) from a plain godan verb
const I_ROW = "いきしちにひみりぎじぢびぴ";
const E_ROW = "えけせてねへめれげぜでべぺ";
const godanLike = (entry) => entry.type === "godan" || (entry.type === "irr_verb" && !/(する|くる|来る)$/.test(entry.word));
const isTeOrPlainPast = (c) => c.type === "て-form" || (c.type === "Past" && c.affirmative === true && c.polite === false);

/** The て/た ending group a godan verb belongs to, from its last kana. */
export function soundGroup(entry) {
	if (entry.group === "iku" || /(行く|いく)$/.test(entry.word)) return "って";
	const last = entry.reading.slice(-1);
	return { く: "いて", ぐ: "いで", す: "して", う: "って", つ: "って", る: "って", む: "んで", ぶ: "んで", ぬ: "んで" }[last] ?? null;
}

/** The godan vowel row a question's answer is built on (書か-ない, 書き-ます, 書け-る, 書こ-う). */
export function godanRow(conjugation) {
	const form = getForm(conjugation.type)?.id;
	if (["passive", "causative", "causativePassive"].includes(form)) return "a";
	if (["potential", "imperative"].includes(form)) return "e";
	if (form === "volitional") return conjugation.polite ? "i" : "o";
	if (form === "present" || form === "past") return conjugation.polite ? "i" : conjugation.affirmative === false ? "a" : null;
	return null;
}

/**
 * The weak-spot id a diagnosed mistake belongs to, or null if it isn't a drillable pattern
 * (typos, katakana, unknown).
 */
export function weakSpotId(attempt, entry) {
	const d = attempt.detail ?? {};
	switch (attempt.kind) {
		case "sound-change":
			return d.used === "masu-stem" ? "sound:masu-stem" : `sound:${soundGroup(entry) ?? d.expected}`;
		case "verb-class":
			if (entry.type === "irr_verb") return "class:irregular";
			return entry.type === "godan" ? "class:godan-as-ichidan" : "class:ichidan-as-godan";
		case "vowel-row":
			return `row:${d.expected}`;
		case "form": {
			const asked = getForm(parseItemKey(attempt.key).formId)?.id;
			return `form:${[asked, d.formId].sort().join("|")}`;
		}
		case "variant":
			return d.politeness && !d.polarity ? "variant:politeness" : d.polarity && !d.politeness ? "variant:polarity" : "variant:both";
		case "adjective-type":
			if (entry.type === "irr_adj") return "adj:ii";
			return entry.type === "na_adj" ? "adj:na-as-i" : "adj:i-as-na";
		case "unchanged":
			return "unchanged";
		default:
			return null;
	}
}

/**
 * Which questions belong to a weak spot. Covers the whole dictionary, so a drill includes
 * questions the learner has never missed.
 */
export function weakSpotFilter(id) {
	const [group, value] = id.split(":");
	const allValues = value === undefined ? [] : value.split("|");
	switch (group) {
		case "sound":
			return value === "masu-stem"
				? (q) => godanLike(q.wordJSON) && isTeOrPlainPast(q.conjugation)
				: (q) => godanLike(q.wordJSON) && isTeOrPlainPast(q.conjugation) && soundGroup(q.wordJSON) === value;
		case "class":
			if (value === "irregular") return (q) => q.wordJSON.type === "irr_verb";
			if (value === "ichidan-as-godan") return (q) => q.wordJSON.type === "ichidan";
			// う-verbs that end in -iru/-eru and so look like る-verbs: 帰る, 入る, 走る
			return (q) =>
				q.wordJSON.type === "godan" && q.wordJSON.reading.endsWith("る") && (I_ROW + E_ROW).includes(q.wordJSON.reading.slice(-2, -1));
		case "row":
			return (q) => godanLike(q.wordJSON) && godanRow(q.conjugation) === value;
		case "form":
			return (q) => allValues.includes(getForm(q.conjugation.type)?.id);
		case "variant":
			return (q) => q.conjugation.affirmative !== null && q.conjugation.polite !== null;
		case "adj":
			if (value === "ii") return (q) => q.wordJSON.type === "irr_adj";
			if (value === "na-as-i") return (q) => q.wordJSON.type === "na_adj" && q.wordJSON.reading.endsWith("い");
			return (q) => q.wordJSON.type === "i_adj";
		case "unchanged":
			return () => true;
		default:
			return () => false;
	}
}

/**
 * Weak spots from recent mistakes, biggest first:
 *   [{ id, count, examples: [word, ...] }]
 * `lookup(wordId)` returns a dictionary entry. Words in examples are the learner's own misses.
 */
export function weakSpots(attempts, lookup, { now = Date.now(), window = REVIEW_WINDOW, minCount = 1 } = {}) {
	const spots = new Map();
	for (const a of attempts) {
		if (a.correct || now - a.at > window) continue;
		const entry = lookup(parseItemKey(a.key).wordId);
		if (!entry) continue;
		const id = weakSpotId(a, entry);
		if (!id) continue;
		const spot = spots.get(id) ?? { id, count: 0, examples: [] };
		spot.count++;
		if (!spot.examples.includes(entry.word) && spot.examples.length < 3) spot.examples.push(entry.word);
		spots.set(id, spot);
	}
	return [...spots.values()].filter((s) => s.count >= minCount).sort((a, b) => b.count - a.count);
}
