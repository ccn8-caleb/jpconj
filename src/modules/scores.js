// Max-streak index: one bit per entry of orderedMaxScoreSettings, so each combination of
// conjugation settings keeps its own max streak. Pure, so it can be tested without a DOM.
import { orderedMaxScoreSettings } from "../constants.js";

/**
 * @param {Object} visibleSettings conjugation settings that are currently visible
 *   (see getVisibleConjugationSettings in settingManagement.js)
 * @returns {string} the index, as a decimal string (BigInt: there are more than 32 settings)
 */
export function maxScoreIndexFor(visibleSettings) {
	let bit = 1n;
	let index = 0n;
	for (const entry of orderedMaxScoreSettings) {
		const inverted = entry.startsWith("!");
		const name = inverted ? entry.slice(1) : entry;
		// Inverted bits are set only when explicitly off, so settings missing from older saved
		// data count as on.
		const on = inverted ? visibleSettings[name] === false : Boolean(visibleSettings[name]);
		if (on) index |= bit;
		bit <<= 1n;
	}
	return index.toString();
}
