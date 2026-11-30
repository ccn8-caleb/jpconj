#!/usr/bin/env node
// Adds words to the drill dictionaries (src/data/dict/*.json) from JMdict.
//
//   npm run expand-words -- 書く 勉強する かわいい
//   npm run expand-words -- --dry-run 書く          print the entries without writing
//   npm run expand-words -- --tag genki-1 食べる    add a tag to the new entries
//   npm run expand-words -- --jmdict ./jmdict-eng.json 書く
//
// Without --jmdict, the latest English JMdict release from scriptin/jmdict-simplified is
// downloaded once into .cache/jmdict/. Every new entry is validated and conjugated in every
// drilled form before it is written; words that can't be handled are reported and skipped.

import { loadJmdict, resolveWord, checkEntry, findDuplicate, loadDictionaries, withHomographId } from "./lib/jmdict.js";

function parseArgs(argv) {
	const options = { dryRun: false, jmdict: null, tags: [], words: [] };
	for (let i = 0; i < argv.length; i++) {
		const arg = argv[i];
		if (arg === "--dry-run") options.dryRun = true;
		else if (arg === "--jmdict") options.jmdict = argv[++i];
		else if (arg === "--tag") options.tags.push(argv[++i]);
		else if (arg.startsWith("--")) throw new Error(`Unknown option ${arg}`);
		else options.words.push(arg);
	}
	return options;
}

async function main() {
	const options = parseArgs(process.argv.slice(2));
	if (options.words.length === 0) {
		console.log("Usage: npm run expand-words -- [--dry-run] [--tag <tag>] [--jmdict file.json] <word> [<word> ...]");
		process.exit(1);
	}

	const dictionaries = loadDictionaries();
	const jmdict = await loadJmdict(options.jmdict);
	console.log(`JMdict ${jmdict.version} (${jmdict.dictDate})\n`);

	let added = 0;
	for (const query of options.words) {
		try {
			const resolved = resolveWord(jmdict, query);
			const others = resolved.others;
			let entry = resolved.entry;
			if (options.tags.length) entry.tags = [...new Set([...(entry.tags ?? []), ...options.tags])];

			const duplicate = findDuplicate(dictionaries.all(), entry);
			if (duplicate) {
				console.log(`- ${query}: already in the dictionary as ${duplicate.word}`);
				continue;
			}
			// Homographs (開く あく / ひらく) get an explicit id so both can be drilled
			entry = withHomographId(dictionaries.all(), entry);
			const count = checkEntry(entry);

			dictionaries.add(entry);
			added++;
			console.log(`+ ${entry.word} (${entry.reading}) ${entry.type}: ${entry.meaning}  [${count} questions, JMdict ${entry.jmdict}]`);
			if (options.dryRun) console.log("  " + JSON.stringify(entry));
			for (const other of others) console.log(`  also matched ${other}`);
		} catch (err) {
			console.log(`! ${query}: ${err.message}`);
		}
	}

	if (options.dryRun) {
		console.log(`\nDry run: ${added} word(s) would be added.`);
		return;
	}
	dictionaries.save();
	console.log(`\nAdded ${added} word(s). Review the diff, then run npm test.`);
}

main().catch((err) => {
	console.error(err.message ?? err);
	process.exit(1);
});
