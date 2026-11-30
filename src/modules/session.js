// A fixed-length drill session (mistake review or a weak-spot drill), run alongside the
// scheduler: the session decides what comes next, and answers still update progress and the
// attempt log as usual. Pure; questions are anything with a `key` and `wordJSON`.

export const SESSION_SIZE = 20;
export const RETRY_GAP = 2; // a missed question comes back after this many others
export const MAX_RETRIES = 2; // and at most this many times

/** Fisher–Yates shuffle into a new array. */
export function shuffle(items, random = Math.random) {
	const out = [...items];
	for (let i = out.length - 1; i > 0; i--) {
		const j = Math.floor(random() * (i + 1));
		[out[i], out[j]] = [out[j], out[i]];
	}
	return out;
}

/**
 * Picks up to `size` questions: the `priority` ones first (in order), then a shuffled mix of the
 * rest that spreads across as many different words as it can.
 */
export function pickQuestions(candidates, { size = SESSION_SIZE, priority = [], random = Math.random } = {}) {
	const picked = priority.slice(0, size);
	const taken = new Set(picked.map((q) => q.key));
	const usedWords = new Set(picked.map((q) => q.wordJSON.word));
	const rest = shuffle(candidates.filter((q) => !taken.has(q.key)), random);
	// Words not seen yet first, then anything
	for (const pass of [true, false]) {
		for (const q of rest) {
			if (picked.length >= size) return picked;
			if (taken.has(q.key) || (pass && usedWords.has(q.wordJSON.word))) continue;
			picked.push(q);
			taken.add(q.key);
			usedWords.add(q.wordJSON.word);
		}
	}
	return picked;
}

export class DrillSession {
	/**
	 * @param {Object[]} questions the session's questions, in order
	 * @param {{ kind: "mistakes" | "weak-spot", spotId?: string }} meta
	 */
	constructor(questions, meta = {}, { gap = RETRY_GAP, maxRetries = MAX_RETRIES } = {}) {
		this.kind = meta.kind ?? "mistakes";
		this.spotId = meta.spotId ?? null;
		this.total = questions.length;
		this.gap = gap;
		this.maxRetries = maxRetries;
		this.queue = questions.map((question) => ({ question, retries: 0 }));
		this.current = null;
		this.done = 0; // questions finished (answered right, or out of retries)
		this.answered = 0;
		this.correct = 0;
		this.results = new Map(); // key -> { question, firstTry: boolean, finallyCorrect: boolean }
	}

	get finished() {
		return this.queue.length === 0 && this.current === null;
	}

	/** The next question, or null when the session is over. */
	next() {
		this.current = this.queue.shift() ?? null;
		return this.current?.question ?? null;
	}

	/** Records the answer to the current question. */
	answer(correct) {
		const item = this.current;
		if (!item) return;
		this.current = null;
		this.answered++;
		if (correct) this.correct++;
		const key = item.question.key;
		const result = this.results.get(key) ?? { question: item.question, firstTry: correct, finallyCorrect: false };
		result.finallyCorrect = correct;
		this.results.set(key, result);
		if (!correct && item.retries < this.maxRetries) {
			this.queue.splice(Math.min(this.gap, this.queue.length), 0, { question: item.question, retries: item.retries + 1 });
		} else {
			this.done++;
		}
	}

	/** Progress for the banner: the question being asked, out of the total. */
	get position() {
		return Math.min(this.done + 1, this.total);
	}

	summary() {
		const results = [...this.results.values()];
		return {
			total: this.total,
			asked: results.length, // fewer than total when the session was ended early
			answered: this.answered,
			correct: this.correct,
			firstTry: results.filter((r) => r.firstTry).length,
			stillMissed: results.filter((r) => !r.finallyCorrect).map((r) => r.question),
		};
	}
}
