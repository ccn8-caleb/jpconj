#!/usr/bin/env node
// Tags dictionary words with their JLPT level, and optionally imports the lists' verbs and adjectives.
//
//   npm run import-jlpt                      tag existing words (jlpt-n5 ... jlpt-n1)
//   npm run import-jlpt -- --dry-run         report what would change
//   npm run import-jlpt -- --add --levels 5,4   also add N5/N4 verbs and adjectives missing from the dictionary
//
// Level data: Jonathan Waller's JLPT lists (https://www.tanos.co.uk/jlpt/, Creative Commons BY),
// via jamsinclair/open-anki-jlpt-decks (MIT), pinned in lib/jlpt.js and cached in .cache/jlpt/.
// Words are added through the same JMdict pipeline as expand-words, so each is validated and
// conjugated in every drilled form first.

import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";

import { JLPT_SOURCE, parseJlptCsv, levelFor, withJlptTag, jlptTag } from "./lib/jlpt.js";
import {
	CACHE_ROOT,
	loadJmdict,
	resolveWord,
	checkEntry,
	findDuplicate,
	loadDictionaries,
	jmdictIdFor,
	withHomographId,
} from "./lib/jmdict.js";

function parseArgs(argv) {
	const options = { dryRun: false, add: false, levels: JLPT_SOURCE.levels, jmdict: null };
	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i];
		if (arg === "--dry-run") options.dryRun = true;
		else if (arg === "--add") options.add = true;
		else if (arg === "--jmdict") options.jmdict = argv[++i];
		else if (arg === "--levels") {
			options.levels = argv[++i].split(",").map((l) => Number(l.replace(/^n/i, "")));
			if (options.levels.some((l) => !JLPT_SOURCE.levels.includes(l))) throw new Error("--levels takes e.g. 5,4");
		} else throw new Error(`Unknown option ${arg}`);
	}
	return options;
}

async function loadLevel(level) {
	const dir = join(CACHE_ROOT, "jlpt", JLPT_SOURCE.commit);
	const file = join(dir, `n${level}.csv`);
	if (!existsSync(file)) {
		mkdirSync(dir, { recursive: true });
		const response = await fetch(JLPT_SOURCE.url(level));
		if (!response.ok) throw new Error(`Downloading N${level} failed: ${response.status} ${response.statusText}`);
		writeFileSync(file, await response.text());
	}
	return parseJlptCsv(readFileSync(file, "utf8"), level);
}

async function main() {
	const options = parseArgs(process.argv.slice(2));

	// Levels are always computed from every list so a word gets its easiest level,
	// even when --levels limits which words are added.
	const rows = (await Promise.all(JLPT_SOURCE.levels.map(loadLevel))).flat();
	console.log(`JLPT lists: ${rows.length} words (${JLPT_SOURCE.repo}@${JLPT_SOURCE.commit.slice(0, 7)})\n`);

	const dictionaries = loadDictionaries();
	const jmdict = await loadJmdict(options.jmdict);
	console.log(`JMdict ${jmdict.version} (${jmdict.dictDate})`);

	// The lists often spell a word differently from the dictionary (在る/有る for ある, 綺麗 for
	// きれい, 終る for 終わる), so rows are also matched by JMdict entry, not only by written form.
	const levelById = new Map();
	for (const row of rows) {
		const id = jmdictIdFor(jmdict, row.expressions, row.readings);
		if (id && (levelById.get(id) ?? 0) < row.level) levelById.set(id, row.level);
	}
	const easiest = (...levels) => levels.filter((l) => l != null).reduce((a, b) => Math.max(a, b), -Infinity);

	// 1. Tag existing words
	const changes = [];
	const viaJmdict = [];
	dictionaries.update((entry) => {
		const byForm = levelFor(entry, rows);
		const id =
			entry.jmdict ??
			jmdictIdFor(jmdict, [entry.word, ...(entry.altSpellings ?? [])], [entry.reading], { type: entry.type });
		const byId = id ? levelById.get(id) : undefined;
		const level = easiest(byForm, byId);
		if (byId != null && (byForm == null || byId > byForm)) viaJmdict.push(`${entry.word} (N${byId})`);
		const tagged = withJlptTag(entry, level === -Infinity ? null : level);
		const before = (entry.tags ?? []).find((t) => t.startsWith("jlpt-")) ?? "-";
		const after = (tagged.tags ?? []).find((t) => t.startsWith("jlpt-")) ?? "-";
		if (before !== after) changes.push(`${entry.word}: ${before} -> ${after}`);
		return tagged;
	});
	const untagged = dictionaries.all().filter((e) => !(e.tags ?? []).some((t) => t.startsWith("jlpt-")));
	console.log(`Tagged existing words: ${changes.length} changed, ${untagged.length} not on any list`);
	if (viaJmdict.length) console.log(`  matched through JMdict (a different spelling on the list): ${viaJmdict.join(" ")}`);
	if (untagged.length) console.log(`  not listed: ${untagged.map((e) => e.word).join(" ")}`);

	// 2. Optionally add verbs and adjectives from the lists
	const added = [];
	const unsupported = [];
	const katakana = [];
	const homographs = [];
	const failed = [];
	if (options.add) {
		console.log(`\nAdding verbs and adjectives from N${options.levels.join(", N")}`);

		for (const row of rows.filter((r) => options.levels.includes(r.level))) {
			const rowWord = { word: row.expressions[0], altSpellings: row.expressions.slice(1), reading: row.readings[0] };
			if (levelFor(rowWord, rows) !== row.level) {
				continue; // listed again at an easier level; added there
			}
			// Already in the dictionary: same written form *and* reading (下る さがる isn't 下る くだる)
			const sameWord = (e) =>
				row.readings.includes(e.reading) &&
				(row.expressions.includes(e.word) || e.altSpellings?.some((s) => row.expressions.includes(s)));
			if (dictionaries.all().some(sameWord)) {
				continue;
			}

			let resolved = null;
			let lastError = null;
			for (const expression of row.expressions) {
				try {
					resolved = resolveWord(jmdict, expression, { readings: row.readings, strict: true, preferUsual: true });
					break;
				} catch (err) {
					lastError = err;
				}
			}
			if (!resolved) {
				// Most list words are nouns, adverbs, etc.; only report verbs/adjectives we can't handle
				if (lastError?.reason === "unsupported") unsupported.push(`${row.expressions[0]} (${lastError.message.match(/\(([^)]+)\)/)?.[1]})`);
				else if (lastError?.reason === "katakana") katakana.push(row.expressions[0]);
				else if (lastError?.reason === "ambiguous") failed.push(`${row.expressions[0]}: ${lastError.message.split("\n")[0]}`);
				continue;
			}

			const tagged = withJlptTag(resolved.entry, row.level);
			if (findDuplicate(dictionaries.all(), tagged)) continue;
			// Homographs (開く あく / ひらく) get an explicit id so both can be drilled
			const entry = withHomographId(dictionaries.all(), tagged);
			if (entry.id) homographs.push(entry.id);
			try {
				checkEntry(entry);
			} catch (err) {
				failed.push(`${entry.word}: ${err.message}`);
				continue;
			}
			dictionaries.add(entry);
			added.push(entry);
		}

		for (const level of options.levels) {
			const words = added.filter((e) => e.tags.includes(jlptTag(level)));
			console.log(`\n+ N${level}: ${words.length} added`);
			if (words.length) console.log(`  ${words.map((e) => e.word).join(" ")}`);
		}
		if (unsupported.length) console.log(`\nSkipped, conjugation class not supported yet (${unsupported.length}):\n  ${unsupported.join(" ")}`);
		if (homographs.length) console.log(`\nAdded as homographs of words already in (${homographs.length}):\n  ${homographs.join(" ")}`);
		if (katakana.length) console.log(`\nSkipped, katakana words aren't supported yet (${katakana.length}):\n  ${katakana.join(" ")}`);
		if (failed.length) console.log(`\nSkipped, needs a manual look (${failed.length}):\n  ${failed.join("\n  ")}`);
	}

	if (options.dryRun) {
		console.log("\nDry run: nothing written.");
		return;
	}
	dictionaries.save();
	console.log(`\nSaved. Review the diff, then run npm test.`);
}

main().catch((err) => {
	console.error(err.message ?? err);
	process.exit(1);
});
