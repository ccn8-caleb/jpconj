// The app's old addresses, and where each one moved. Browsers keep progress per address,
// so the app opened at an old address doesn't run there: it carries this device's data to
// the new address in a transfer link (the same "#import=" link the Data panel makes) and
// goes there. Pure, so it's tested under Node; dataPanel.js does the navigation.
//
// Keep an entry for as long as the old address is served (see README, "Moving address").

import { LINK_PREFIX } from "./backup.js";

export const MOVED = {
	"jpconj.concatn8.com": "https://katachi.concatn8.com",
};

// Transfer links normally stay under 60,000 characters so they survive being pasted into
// other apps. A move goes straight to the browser's address bar, which takes far longer
// URLs, so it can carry a much longer answer history.
export const MOVE_LINK_LIMIT = 1_500_000;

/** The new origin for this hostname, or null when the app hasn't moved from it. */
export const moveTarget = (hostname, moved = MOVED) => (Object.hasOwn(moved, hostname) ? moved[hostname] : null);

/** Whether there's anything on this device worth carrying over. */
export function hasData({ progress = {}, attempts = [], maxScores = [] } = {}) {
	return Object.keys(progress).length > 0 || attempts.length > 0 || maxScores.some((m) => m?.score > 0);
}

/** Where to send the browser: the same page at the new origin, with the data when there is any. */
export function moveUrl(target, { pathname = "/", search = "", payload = null } = {}) {
	return `${target}${pathname}${search}${payload ? `${LINK_PREFIX}${payload}` : ""}`;
}
