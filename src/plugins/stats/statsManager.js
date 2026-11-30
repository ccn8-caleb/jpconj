// src/plugins/stats/statsManager.js
//
// Session statistics live here; all-time statistics come from the app's ProgressStore
// (modules/progress.js), the same records the scheduler uses. Earlier versions kept their own
// all-time counts under "jconj_aggregate_stats_v1"; the app imports those into the store once.
import { parseItemKey, LEGACY_STATS_KEY } from "../../modules/progress.js";
import { getForm } from "../../modules/forms.js";

const tri = (value, yes, no) => (value === true ? yes : value === false ? no : "na");

export class StatsManager {
	constructor() {
		this.session = { total: 0, correct: 0 };
		this.progress = null;
		this.lookupWord = () => undefined;
	}

	/**
	 * Connects the all-time statistics to the app's progress.
	 * @param {import("../../modules/progress.js").ProgressStore} progress
	 * @param {(wordId: string) => Object|undefined} lookupWord dictionary entry for a word id
	 */
	attach(progress, lookupWord) {
		this.progress = progress;
		this.lookupWord = lookupWord ?? (() => undefined);
	}

	recordAnswer(word, isCorrect) {
		this.session.total += 1;
		if (isCorrect) this.session.correct += 1;
	}

	getSessionSummary() {
		const pct = this.session.total > 0 ? Math.round((this.session.correct / this.session.total) * 100) : 0;
		return { total: this.session.total, correct: this.session.correct, percentage: pct };
	}

	/** One row per question answered at least once, with accuracy and scheduling. */
	getAggregateBreakdown() {
		if (!this.progress) return [];
		const result = [];
		for (const [key, record] of this.progress.entries()) {
			if (!(record.seen > 0)) continue;
			const { wordId, formId, affirmative, polite } = parseItemKey(key);
			const entry = this.lookupWord(wordId);
			result.push({
				key,
				wordBase: wordId,
				english: entry?.meaning ?? "",
				partOfSpeech: entry?.type ?? "",
				conjugationType: getForm(formId)?.label ?? formId,
				polite: tri(polite, "polite", "plain"),
				affirmative: tri(affirmative, "affirmative", "negative"),
				correct: record.correct ?? 0,
				total: record.seen,
				percentage: Math.round(((record.correct ?? 0) / record.seen) * 100),
				// Mastery box (see modules/scheduler.js); undefined until answered in this version
				box: record.box,
				due: record.due,
			});
		}
		return result;
	}

	/** Clears the session, all saved progress, and the old pre-progress statistics. */
	resetAllData() {
		this.session = { total: 0, correct: 0 };
		this.progress?.reset();
		try {
			localStorage.removeItem(LEGACY_STATS_KEY);
		} catch {
			/* storage unavailable */
		}
	}
}
