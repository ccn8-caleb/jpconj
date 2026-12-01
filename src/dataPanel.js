// "Your data": backups, transfer links and Google Drive sync, following Kanji Nexus. The header's
// Data button opens it. Snapshots and merging live in modules/backup.js, sync in modules/sync/.
import { t, getLang } from "./modules/i18n.js";
import { showModal, closeModal, redrawModal, openModalName, escapeHtml } from "./modal.js";
import { buildSnapshot, readSnapshot, describeData, transferPayload, gunzipBase64url, LINK_PREFIX } from "./modules/backup.js";
import { moveTarget, hasData, moveUrl, MOVE_LINK_LIMIT } from "./modules/move.js";
import { DriveSync } from "./modules/sync/driveSync.js";
import * as auth from "./modules/sync/auth.js";
import * as drive from "./modules/sync/drive.js";
import { GOOGLE_CLIENT_ID } from "./modules/sync/config.js";

const LINK_LIMIT = 60_000; // characters; some apps truncate longer links
const AUTO_SYNC_DELAY = 20_000; // after the last answer
const NOTICE_KEY = "katachi_data_notice"; // a note to show after a reload

const isSecureOrigin = () => location.protocol === "https:" || ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
const fmtDate = (ts) =>
	ts == null ? "–" : new Date(ts).toLocaleDateString(getLang() === "ja" ? "ja-JP" : "en-US", { year: "numeric", month: "short", day: "numeric" });
const fmtTime = (ts) => new Date(ts).toLocaleTimeString(getLang() === "ja" ? "ja-JP" : "en-US", { hour: "2-digit", minute: "2-digit" });
const stamp = () => {
	const d = new Date();
	const p = (n) => String(n).padStart(2, "0");
	return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
};

function snapshotFile(snapshot) {
	return new File([JSON.stringify(snapshot)], `katachi-backup-${stamp()}.json`, { type: "application/json" });
}

function readError(err) {
	switch (err?.code) {
		case "not-katachi":
			return t("カタチのバックアップではありません。", "That isn't a Katachi backup.");
		case "newer-format":
			return t("新しいバージョンのカタチで作られたバックアップです。アプリを更新してください。", "That backup is from a newer version of Katachi. Reload the app to update it.");
		default:
			return t("バックアップを読み取れませんでした。", "The backup couldn't be read.");
	}
}

export class DataPanel {
	/**
	 * @param {Object} app
	 * @param {() => Promise<Object>} app.getLocal this device's data (expanded snapshot)
	 * @param {(data: Object, opts: {settings: boolean}) => Promise<void>} app.applyData
	 * @param {() => void} app.onClose
	 * @param {string} app.appVersion
	 */
	constructor(app) {
		this.app = app;
		this.notice = null; // { tone, ja, en } shown at the top of the panel
		this.sync = null;
		if (GOOGLE_CLIENT_ID && isSecureOrigin()) {
			this.sync = new DriveSync({
				clientId: GOOGLE_CLIENT_ID,
				drive,
				auth,
				storage: localStorage,
				appVersion: app.appVersion,
				getLocal: () => app.getLocal(),
				applyMerged: (merged) => app.applyData(merged, { settings: false }),
				onStatus: () => this.onSyncStatus(),
			});
		}
		document.getElementById("data-button")?.addEventListener("click", () => this.open());
	}

	/** Starts automatic sync and checks for a transfer link. Call once the app is ready. */
	start() {
		// At an old address, carry this device's data to the new one instead of running here
		const target = moveTarget(location.hostname);
		if (target) return this.moveTo(target);
		if (this.sync) {
			// Pick up other devices' answers on return, and send ours when leaving or reconnecting
			document.addEventListener("visibilitychange", () => this.sync.enabled && this.sync.sync());
			window.addEventListener("online", () => this.sync.enabled && this.sync.sync());
			if (this.sync.enabled) {
				auth.loadGis().catch(() => {}); // so "Sync now" opens its popup without delay
				this.sync.sync();
				this.updateBadge();
			}
		}
		this.importFromLink();
		// A link opened in a tab that already has the app only changes the fragment
		window.addEventListener("hashchange", () => this.importFromLink());
		let note = null;
		try {
			note = sessionStorage.getItem(NOTICE_KEY);
			sessionStorage.removeItem(NOTICE_KEY);
		} catch {
			/* none */
		}
		if (note === "replaced") {
			this.notice = { tone: "ok", ja: "この端末のデータをバックアップの内容に置き換えました。", en: "This device's data now matches the backup." };
			this.open();
		}
	}

	/**
	 * Goes to the app's new address, taking this device's data along in a transfer link, where
	 * the usual "merge or replace" choice imports it. Data stays here too, as a fallback.
	 */
	async moveTo(target) {
		let payload = null;
		try {
			const local = await this.app.getLocal();
			if (hasData(local)) ({ payload } = await transferPayload(await this.snapshot(), { limit: MOVE_LINK_LIMIT }));
		} catch (err) {
			// Still move: the old address keeps the data, and a backup file can be made there
			console.error("[move] couldn't pack this device's data", err);
		}
		location.replace(moveUrl(target, { pathname: location.pathname, search: location.search, payload }));
	}

	/** After each answer: sync a little later, once answering pauses. */
	answered() {
		if (!this.sync?.enabled) return;
		clearTimeout(this.timer);
		this.timer = setTimeout(() => this.sync.sync(), AUTO_SYNC_DELAY);
	}

	onSyncStatus() {
		this.updateBadge();
		if (openModalName() === "data") redrawModal();
	}

	updateBadge() {
		const button = document.getElementById("data-button");
		const kind = this.sync?.status.kind;
		button?.classList.toggle("needs-attention", Boolean(this.sync?.enabled) && (kind === "sign-in" || kind === "error"));
	}

	syncStatusText() {
		const s = this.sync.status;
		switch (s.kind) {
			case "ok":
				return { tone: "ok", text: t(`同期済み（${fmtTime(s.at)}）`, `Synced at ${fmtTime(s.at)}`) };
			case "busy":
				return { tone: "busy", text: t("同期中…", "Syncing…") };
			case "sign-in":
				return { tone: "warn", text: t("Googleのログインが切れています。「今すぐ同期」で再開します。", 'Google sign-in has expired. Press "Sync now" to continue.') };
			case "error":
				return {
					tone: "error",
					text:
						navigator.onLine === false
							? t("オフラインです。接続後に同期します。", "Offline. It will sync when you're back online.")
							: t(`同期エラー：${s.error?.message ?? ""}`, `Sync error: ${s.error?.message ?? ""}`),
				};
			default:
				return null;
		}
	}

	// ------------------------------------------------------------------ the panel

	open() {
		showModal({
			name: "data",
			onClose: () => {
				this.notice = null;
				this.app.onClose();
			},
			render: () => this.render(),
			bind: (box) => this.bind(box),
		});
	}

	render() {
		const notice = this.notice
			? `<p class="data-notice ${this.notice.tone}" role="status">${escapeHtml(t(this.notice.ja, this.notice.en))}</p>`
			: "";
		const canShareFiles = typeof navigator.canShare === "function";
		let driveBlock = "";
		if (!GOOGLE_CLIENT_ID) {
			driveBlock = "";
		} else if (!this.sync) {
			driveBlock = `<p class="review-note">${t("Google Drive同期はHTTPSでのみ使えます。", "Google Drive sync needs the site to be opened over HTTPS.")}</p>`;
		} else if (!this.sync.enabled) {
			driveBlock = `<div class="data-row">
				<p class="review-row-sub">${t(
					"進捗と回答履歴をあなたのGoogle Driveに保存し、複数の端末で同期します。カタチ専用の非表示フォルダだけを使います。",
					"Keep your progress and history in your own Google Drive and in step across devices. Katachi only sees its own hidden folder."
				)}</p>
				<button type="button" class="tb-btn primary" id="data-drive-connect">${t("Google Driveと同期", "Sync with Google Drive")}</button>
			</div>`;
		} else {
			const status = this.syncStatusText();
			driveBlock = `${status ? `<p class="sync-status ${status.tone}" role="status">${escapeHtml(status.text)}</p>` : ""}
				<div class="data-actions">
					<button type="button" class="tb-btn" id="data-drive-sync">${t("今すぐ同期", "Sync now")}</button>
					<button type="button" class="tb-btn" id="data-drive-disconnect">${t("接続を解除", "Disconnect")}</button>
				</div>`;
		}
		return `
			<h2 id="app-modal-title">${t("データ", "Your data")}</h2>
			${notice}
			<p class="review-note">${
				this.sync?.enabled
					? t(
							"進捗と回答履歴はこのブラウザに保存され、Google Driveと同期しています。",
							"Your progress and answer history are kept in this browser and synced with your Google Drive."
					  )
					: t(
							"進捗と回答履歴はこのブラウザだけに保存されています。バックアップや転送で、ほかの端末へ移せます。",
							"Your progress and answer history are kept in this browser only. Back them up, or move them to another device."
					  )
			}</p>
			<h3>${t("バックアップ", "Backup")}</h3>
			<div class="data-actions">
				<button type="button" class="tb-btn" id="data-download" data-autofocus>${t("バックアップを保存", "Download backup")}</button>
				<button type="button" class="tb-btn" id="data-restore">${t("ファイルから復元…", "Restore from file…")}</button>
				<input type="file" id="data-file" accept="application/json,.json" hidden>
			</div>
			<h3>${t("ほかの端末へ転送", "Move to another device")}</h3>
			<div class="data-actions">
				<button type="button" class="tb-btn" id="data-link">${t("転送リンクをコピー", "Copy transfer link")}</button>
				${canShareFiles ? `<button type="button" class="tb-btn" id="data-share">${t("ファイルを共有", "Share backup file")}</button>` : ""}
			</div>
			${GOOGLE_CLIENT_ID ? `<h3>Google Drive</h3>${driveBlock}` : ""}
			<div class="k-modal-actions">
				<button type="button" class="tb-btn" data-close>${t("閉じる", "Close")}</button>
			</div>`;
	}

	bind(box) {
		const on = (id, fn) => box.querySelector(`#${id}`)?.addEventListener("click", fn);
		on("data-download", () => this.download());
		on("data-restore", () => box.querySelector("#data-file").click());
		box.querySelector("#data-file")?.addEventListener("change", (e) => this.restoreFile(e.target.files?.[0]));
		on("data-link", () => this.copyLink());
		on("data-share", () => this.shareFile());
		on("data-drive-connect", () => this.sync.connect());
		on("data-drive-sync", () => this.sync.sync({ interactive: true }));
		on("data-drive-disconnect", () => {
			if (
				confirm(
					t("Google Driveとの同期を解除しますか？データはこの端末とDriveの両方に残ります。", "Stop syncing with Google Drive? Your data stays on this device and in Drive.")
				)
			)
				this.sync.disconnect();
		});
	}

	say(tone, ja, en) {
		this.notice = { tone, ja, en };
		if (openModalName() === "data") redrawModal();
	}

	async snapshot() {
		return buildSnapshot(await this.app.getLocal(), { appVersion: this.app.appVersion });
	}

	// ------------------------------------------------------------------ backup

	async download() {
		const file = snapshotFile(await this.snapshot());
		const url = URL.createObjectURL(file);
		const link = document.createElement("a");
		link.href = url;
		link.download = file.name;
		document.body.appendChild(link);
		link.click();
		link.remove();
		setTimeout(() => URL.revokeObjectURL(url), 1000);
		this.say("ok", `${file.name} を保存しました。`, `Saved ${file.name}.`);
	}

	async restoreFile(file) {
		if (!file) return;
		let data;
		try {
			data = readSnapshot(JSON.parse(await file.text()));
		} catch (err) {
			const msg = readError(err);
			this.say("error", msg, msg);
			return;
		}
		this.confirmImport(data, { source: "file" });
	}

	// ------------------------------------------------------------------ transfer

	async copyLink() {
		const { payload, attemptsIncluded, attemptsTotal } = await transferPayload(await this.snapshot(), { limit: LINK_LIMIT });
		const url = `${location.origin}${location.pathname}${LINK_PREFIX}${payload}`;
		const partial = attemptsIncluded < attemptsTotal;
		try {
			await navigator.clipboard.writeText(url);
			this.say(
				"ok",
				partial
					? `転送リンクをコピーしました。リンクに収まるよう、回答履歴は最新の${attemptsIncluded}件だけ含めています（進捗はすべて含みます）。全履歴はファイルで移してください。`
					: "転送リンクをコピーしました。ほかの端末で開いてください。",
				partial
					? `Transfer link copied. To fit in a link it carries your latest ${attemptsIncluded} of ${attemptsTotal} answers (and all your progress); use a backup file to move the full history.`
					: "Transfer link copied. Open it on your other device."
			);
		} catch {
			prompt(t("このリンクをコピーしてください", "Copy this link"), url);
		}
	}

	async shareFile() {
		const file = snapshotFile(await this.snapshot());
		if (!navigator.canShare?.({ files: [file] })) {
			this.say("warn", "このブラウザはファイル共有に対応していません。「バックアップを保存」を使ってください。", 'This browser can\'t share files. Use "Download backup" instead.');
			return;
		}
		try {
			await navigator.share({ files: [file], title: "Katachi" });
		} catch {
			/* cancelled */
		}
	}

	async importFromLink() {
		if (!location.hash.startsWith(LINK_PREFIX)) return;
		const payload = location.hash.slice(LINK_PREFIX.length);
		history.replaceState(null, "", location.pathname + location.search);
		let data;
		try {
			data = readSnapshot(JSON.parse(await gunzipBase64url(payload)));
		} catch (err) {
			showModal({
				render: () => `<h2 id="app-modal-title">${t("転送リンク", "Transfer link")}</h2>
					<p>${escapeHtml(err.code ? readError(err) : t("リンクを読み取れませんでした。途中で切れている可能性があります。", "The link couldn't be read; it may have been cut short."))}</p>
					<div class="k-modal-actions"><button type="button" class="tb-btn primary" data-close data-autofocus>${t("閉じる", "Close")}</button></div>`,
				onClose: () => this.app.onClose(),
			});
			return;
		}
		this.confirmImport(data, { source: "link" });
	}

	// ------------------------------------------------------------------ import

	/** Asks how to bring in a backup: merge with this device, or replace it. */
	confirmImport(data, { source }) {
		const incoming = describeData(data);
		const render = () => `
			<h2 id="app-modal-title">${source === "link" ? t("転送リンク", "Transfer link") : t("バックアップから復元", "Restore a backup")}</h2>
			<p>${t(
				`問題 ${incoming.questions}・回答 ${incoming.answers}（${incoming.days}日分、最終 ${fmtDate(incoming.last)}）`,
				`${incoming.questions} questions practised · ${incoming.answers} answers over ${incoming.days} ${incoming.days === 1 ? "day" : "days"} · last ${fmtDate(incoming.last)}`
			)}</p>
			<p class="review-note">${t(
				"「統合」はこの端末のデータと合わせます（問題ごとに新しい方の記録を使います）。「置き換え」はこの端末のデータと設定をバックアップの内容にします。",
				'"Merge" combines it with this device\'s data, keeping the more recent record for each question. "Replace" makes this device match the backup, settings included.'
			)}${
				this.sync?.enabled
					? t("Google Drive同期が有効なため、次の同期でDriveのデータも統合されます。", " Google Drive sync is on, so Drive's data is merged back in at the next sync.")
					: ""
			}</p>
			<div class="k-modal-actions">
				<button type="button" class="tb-btn" data-close>${t("キャンセル", "Cancel")}</button>
				<button type="button" class="tb-btn danger" id="import-replace">${t("置き換え", "Replace")}</button>
				<button type="button" class="tb-btn primary" id="import-merge" data-autofocus>${t("統合", "Merge")}</button>
			</div>`;
		showModal({
			render,
			onClose: () => this.app.onClose(),
			bind: (box) => {
				box.querySelector("#import-merge").addEventListener("click", () => this.applyImport(data, "merge"));
				box.querySelector("#import-replace").addEventListener("click", () => {
					if (confirm(t("この端末の進捗と履歴をバックアップの内容で置き換えますか？", "Replace this device's progress and history with the backup?"))) this.applyImport(data, "replace");
				});
			},
		});
	}

	async applyImport(data, mode) {
		closeModal({ silent: true });
		if (mode === "replace") {
			// Settings change too, so start the app afresh; the panel reopens with a note
			await this.app.importData(data, "replace");
			try {
				sessionStorage.setItem(NOTICE_KEY, "replaced");
			} catch {
				/* no note */
			}
			location.reload();
			return;
		}
		await this.app.importData(data, "merge");
		this.notice = { tone: "ok", ja: "バックアップをこの端末のデータと統合しました。", en: "The backup was merged with this device's data." };
		this.open();
		if (this.sync?.enabled) this.sync.sync();
	}
}
