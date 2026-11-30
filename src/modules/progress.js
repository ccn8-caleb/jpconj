// Persisted learning progress: one record per drill item, used for scheduling (scheduler.js)
// and for all-time statistics (the stats plugin).
//
// Item keys are "wordId|formId|polarity|politeness", e.g. "食べる|past|neg|polite" or
// "行く|te|-|-" ("-" where the form has no such distinction).
//
// Stored in localStorage under PROGRESS_KEY as { version, items, legacyStatsMigrated }.

import { getForm } from "./forms.js";
import { wordId } from "./words.js";
import { schedule } from "./scheduler.js";

export const PROGRESS_KEY = "jconj_progress_v1";
export const LEGACY_STATS_KEY = "jconj_aggregate_stats_v1";
const VERSION = 1;

const tri = (value, yes, no) => (value === true ? yes : value === false ? no : "-");
const untri = (text, yes) => (text === "-" ? null : text === yes);

/** The progress key for a question (a dictionary entry plus a Conjugation). */
export function itemKey(wordJSON, conjugation) {
	const form = getForm(conjugation.type);
	if (!form) throw new Error(`Unknown conjugation type "${conjugation.type}"`);
	return [
		wordId(wordJSON),
		form.id,
		tri(conjugation.affirmative, "aff", "neg"),
		tri(conjugation.polite, "polite", "plain"),
	].join("|");
}

export function parseItemKey(key) {
	const [id, formId, polarity, politeness] = key.split("|");
	return { wordId: id, formId, affirmative: untri(polarity, "aff"), polite: untri(politeness, "polite") };
}

export class ProgressStore {
	/** @param {Storage} storage localStorage, or any object with getItem/setItem/removeItem */
	constructor(storage) {
		this.storage = storage;
		this.legacyStatsMigrated = false;
		this.items = this.load();
	}

	load() {
		let raw = null;
		try {
			raw = this.storage.getItem(PROGRESS_KEY);
			if (!raw) return {};
			const data = JSON.parse(raw);
			if (data?.version !== VERSION || typeof data.items !== "object" || data.items === null) {
				throw new Error(`unexpected progress data (version ${data?.version})`);
			}
			this.legacyStatsMigrated = Boolean(data.legacyStatsMigrated);
			return data.items;
		} catch (err) {
			// Keep the unreadable data aside rather than overwrite it, then start fresh
			console.error("Progress data could not be read; starting fresh", err);
			try {
				if (raw) this.storage.setItem(`${PROGRESS_KEY}_unreadable`, raw);
			} catch {
				/* storage unavailable */
			}
			return {};
		}
	}

	save() {
		try {
			this.storage.setItem(
				PROGRESS_KEY,
				JSON.stringify({ version: VERSION, items: this.items, legacyStatsMigrated: this.legacyStatsMigrated })
			);
		} catch (err) {
			// Private browsing or a full quota: keep working in memory
			console.error("Progress could not be saved", err);
		}
	}

	get(key) {
		return this.items[key];
	}

	/** Records an answer and reschedules the item. Returns the new record. */
	record(key, isCorrect, now = Date.now()) {
		this.items[key] = schedule(this.items[key], isCorrect, now);
		this.save();
		return this.items[key];
	}

	entries() {
		return Object.entries(this.items);
	}

	/** Replaces every record (restores and sync). */
	replace(items) {
		this.items = { ...items };
		this.save();
	}

	/** Forgets all progress (the stats page's "Delete all progress and history"). */
	reset() {
		this.items = {};
		this.save();
	}

	/**
	 * One-time import of the stats plugin's old all-time counts (LEGACY_STATS_KEY), whose keys are
	 * "wordId:wordType:FormLabel:polite|plain|na:affirmative|negative|na". Counts are kept;
	 * scheduling starts fresh. The old data is left in place. Returns the number of items imported.
	 */
	migrateLegacyStats() {
		if (this.legacyStatsMigrated) return 0;
		let imported = 0;
		try {
			const legacy = JSON.parse(this.storage.getItem(LEGACY_STATS_KEY) ?? "{}");
			for (const [oldKey, data] of Object.entries(legacy)) {
				const [id, , label, politeness, polarity] = oldKey.split(":");
				const form = getForm(label);
				if (!id || !form || !(data?.total > 0)) continue;
				const key = [
					id,
					form.id,
					polarity === "affirmative" ? "aff" : polarity === "negative" ? "neg" : "-",
					politeness === "polite" ? "polite" : politeness === "plain" ? "plain" : "-",
				].join("|");
				const record = this.items[key] ?? {};
				this.items[key] = {
					...record,
					seen: (record.seen ?? 0) + data.total,
					correct: (record.correct ?? 0) + (data.correct ?? 0),
				};
				imported++;
			}
		} catch (err) {
			console.error("Old statistics could not be imported", err);
		}
		this.legacyStatsMigrated = true;
		this.save();
		return imported;
	}
}
