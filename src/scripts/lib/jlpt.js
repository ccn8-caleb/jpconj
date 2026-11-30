// JLPT vocabulary levels, from Jonathan Waller's lists (tanos.co.uk, Creative Commons BY)
// as cleaned up in jamsinclair/open-anki-jlpt-decks (MIT). Pure functions only, so they can
// be unit-tested without the network.

export const JLPT_SOURCE = Object.freeze({
	repo: "jamsinclair/open-anki-jlpt-decks",
	// Pinned so imports are reproducible; bump deliberately and re-run import-jlpt
	commit: "1ad66734417aca9dbcca6b2d5ee440cb13ab3ba0",
	levels: [5, 4, 3, 2, 1],
	url(level) {
		return `https://raw.githubusercontent.com/${this.repo}/${this.commit}/src/n${level}.csv`;
	},
});

export const jlptTag = (level) => `jlpt-n${level}`;
const JLPT_TAG = /^jlpt-n[1-5]$/;

/** Minimal RFC 4180 CSV parser: quoted fields, "" escapes, commas and newlines inside quotes. */
export function parseCsv(text) {
	const rows = [];
	let row = [];
	let field = "";
	let quoted = false;

	for (let i = 0; i < text.length; i++) {
		const c = text[i];
		if (quoted) {
			if (c === '"' && text[i + 1] === '"') {
				field += '"';
				i++;
			} else if (c === '"') {
				quoted = false;
			} else {
				field += c;
			}
		} else if (c === '"') {
			quoted = true;
		} else if (c === ",") {
			row.push(field);
			field = "";
		} else if (c === "\n" || c === "\r") {
			if (c === "\r" && text[i + 1] === "\n") i++;
			row.push(field);
			rows.push(row);
			row = [];
			field = "";
		} else {
			field += c;
		}
	}
	if (field !== "" || row.length) {
		row.push(field);
		rows.push(row);
	}

	const [header, ...body] = rows.filter((r) => r.some((f) => f !== ""));
	return body.map((r) => Object.fromEntries(header.map((name, i) => [name, r[i] ?? ""])));
}

/**
 * Turns one level's CSV into rows of { expressions, readings, level }. Alternatives are
 * separated by "; " (川; 河). Affix rows such as ～円 or お～ aren't words and are skipped.
 */
export function parseJlptCsv(text, level) {
	const split = (s) => s.split(";").map((x) => x.trim()).filter(Boolean);
	return parseCsv(text)
		.map((r) => {
			const expressions = split(r.expression);
			// Some rows fold する into the reading only (心配 / しんぱいする); drop it to match the word
			const readings = split(r.reading).map((reading) =>
				reading.endsWith("する") && !expressions.some((e) => e.endsWith("する")) ? reading.slice(0, -2) : reading
			);
			return { expressions, readings, level };
		})
		.filter((r) => r.expressions.length && !r.expressions.some((e) => /[～〜~]/.test(e)));
}

/**
 * The JLPT level of a dictionary entry: the easiest level (highest N number) at which any of its
 * written forms is listed with its reading. Homophones (書く / 描く) and homographs (下る さがる /
 * くだる) don't borrow each other's level. Returns null when the word isn't on any list.
 */
export function levelFor(entry, rows) {
	const forms = new Set([entry.word, ...(entry.altSpellings ?? [])]);
	let level = null;
	for (const row of rows) {
		// A row must share the reading too: 下る is listed as さがる (N4) and as くだる (N3)
		const sameReading = !entry.reading || row.readings.includes(entry.reading);
		if (sameReading && row.expressions.some((e) => forms.has(e)) && (level === null || row.level > level)) {
			level = row.level;
		}
	}
	return level;
}

/** Returns the entry with its jlpt-nX tag set to `level` (or removed when level is null). */
export function withJlptTag(entry, level) {
	const others = (entry.tags ?? []).filter((t) => !JLPT_TAG.test(t));
	const tags = level === null ? others : [...others, jlptTag(level)];
	const { tags: _old, ...rest } = entry;
	if (tags.length === 0) return rest;

	// Keep tags right after the optional fields that precede them, so files diff cleanly
	const result = {};
	for (const [key, value] of Object.entries(entry)) {
		if (key === "jmdict" && !("tags" in result)) result.tags = tags;
		if (key !== "tags") result[key] = value;
		else result.tags = tags;
	}
	if (!("tags" in result)) result.tags = tags;
	return result;
}
