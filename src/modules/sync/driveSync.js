// Google Drive sync: keeps one snapshot (modules/backup.js) in the learner's Drive, in the hidden
// app folder (scope drive.appdata). No server and no account on our side.
//
// Each sync downloads Drive's copy, merges it with this device's data (conflict-free: see
// mergeData), applies anything new here, and uploads the merge if Drive is missing anything.
// When neither side changed since the last sync, it only checks Drive's file version.
//
// Tokens last about an hour and need a click (popup) to renew, so automatic syncs never sign
// in: they report "sign-in expired" and wait for "Sync now".
//
// Drive, sign-in and storage are passed in, so the engine runs in tests without a browser.

import { buildSnapshot, readSnapshot, mergeData, syncText } from "../backup.js";

export const STATE_KEY = "katachi_gdrive";
/** The snapshot's file in the app's hidden Drive folder. */
export const SYNC_FILE = "katachi.json";

/** Small, fast string hash (FNV-1a), to notice local changes between syncs. */
export function textHash(text) {
	let h = 0x811c9dc5;
	for (let i = 0; i < text.length; i++) {
		h ^= text.charCodeAt(i);
		h = Math.imul(h, 0x01000193);
	}
	return (h >>> 0).toString(16) + ":" + text.length;
}

export class DriveSync {
	/**
	 * @param {Object} deps
	 * @param {string} deps.clientId Google OAuth client id
	 * @param {Object} deps.drive findFile/getMeta/download/create/update (+ TokenExpiredError): c8/drive/files.js
	 * @param {Object} deps.auth cachedToken/requestToken/clearToken/revoke (+ AuthError): c8/drive/auth.js
	 * @param {Storage} deps.storage where the sync state is kept (localStorage)
	 * @param {() => Promise<Object>} deps.getLocal this device's data, expanded (see readSnapshot)
	 * @param {(merged: Object) => Promise<void>} deps.applyMerged writes merged data to this device
	 * @param {(status: Object) => void} deps.onStatus { kind: "off"|"ok"|"busy"|"sign-in"|"error", at?, error? }
	 * @param {string} [deps.appVersion]
	 */
	constructor(deps) {
		this.deps = deps;
		this.running = null;
		this.again = false;
		this.state = this.load();
		this.status = { kind: this.state.enabled ? "sign-in" : "off" };
	}

	load() {
		try {
			const raw = JSON.parse(this.deps.storage.getItem(STATE_KEY) ?? "{}") ?? {};
			return { enabled: Boolean(raw.enabled), lastSync: raw.lastSync ?? 0, fileId: raw.fileId ?? null, version: raw.version ?? null, hash: raw.hash ?? null };
		} catch {
			return { enabled: false, lastSync: 0, fileId: null, version: null, hash: null };
		}
	}

	save() {
		try {
			this.deps.storage.setItem(STATE_KEY, JSON.stringify(this.state));
		} catch {
			/* not remembered */
		}
	}

	setStatus(status) {
		this.status = status;
		this.deps.onStatus?.(status);
	}

	get enabled() {
		return this.state.enabled;
	}

	/** Turns sync on and runs the first sync. Call from a click (it may open Google's popup). */
	async connect() {
		this.state.enabled = true;
		this.save();
		return this.sync({ interactive: true });
	}

	/** Stops syncing on this device. Data stays here and in Drive. */
	async disconnect() {
		await this.deps.auth.revoke();
		this.state = { enabled: false, lastSync: 0, fileId: null, version: null, hash: null };
		this.save();
		this.setStatus({ kind: "off" });
	}

	/**
	 * Syncs now. `interactive` (from a click) may open Google's sign-in popup; automatic syncs
	 * never do. Overlapping calls run once more after the current one.
	 */
	async sync({ interactive = false } = {}) {
		if (!this.state.enabled) return;
		if (this.running) {
			this.again = true;
			return this.running;
		}
		this.running = this.run(interactive, true).finally(() => {
			this.running = null;
			if (this.again) {
				this.again = false;
				this.sync();
			}
		});
		return this.running;
	}

	async run(interactive, retry) {
		const { auth, drive, clientId } = this.deps;
		let token = auth.cachedToken();
		try {
			if (!token) {
				if (!interactive) return this.setStatus({ kind: "sign-in" });
				token = await auth.requestToken(clientId);
			}
			this.setStatus({ kind: "busy" });
			await this.exchange(token);
			this.state.lastSync = Date.now();
			this.save();
			this.setStatus({ kind: "ok", at: this.state.lastSync });
		} catch (err) {
			if (err instanceof drive.TokenExpiredError) {
				auth.clearToken();
				if (interactive && retry) return this.run(true, false);
				return this.setStatus({ kind: "sign-in" });
			}
			if (err instanceof auth.AuthError) {
				// The popup was closed or blocked, or Drive access wasn't granted
				if (!this.state.lastSync) {
					this.state.enabled = false;
					this.save();
					this.setStatus({ kind: "off", error: err });
				} else this.setStatus({ kind: "sign-in", error: err });
				return;
			}
			this.setStatus({ kind: "error", error: err });
		}
	}

	async exchange(token) {
		const { drive, getLocal, applyMerged, appVersion = "" } = this.deps;
		const local = await getLocal();
		const localHash = textHash(syncText(local));

		let meta = this.state.fileId ? await drive.getMeta(token, this.state.fileId) : null;
		if (!meta) meta = await drive.findFile(token, SYNC_FILE);

		// Nothing changed on either side since the last sync
		if (meta && meta.id === this.state.fileId && meta.version === this.state.version && localHash === this.state.hash) return;

		let remote = null;
		if (meta) {
			try {
				remote = readSnapshot(JSON.parse(await drive.download(token, meta.id)));
			} catch (err) {
				if (err.code === "newer-format") throw err;
				remote = null; // unreadable: replaced by this device's data below
			}
		}
		const merged = remote ? mergeData(local, remote) : local;
		const mergedText = syncText(merged);
		if (mergedText !== syncText(local)) await applyMerged(merged);

		if (!remote || mergedText !== syncText(remote)) {
			const body = JSON.stringify(buildSnapshot({ ...merged, settings: null }, { appVersion }));
			meta = meta ? await drive.update(token, meta.id, body) : await drive.create(token, body, SYNC_FILE);
		}
		this.state.fileId = meta.id;
		this.state.version = meta.version;
		this.state.hash = textHash(mergedText);
	}
}
