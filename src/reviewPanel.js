// Mistake review UI: the 🎯 Review dock button, the review panel, the session banner and the
// end-of-session summary. The decisions (what to review, what a session asks) live in
// modules/review.js and modules/session.js; this only draws them.
import { t, onLangChange } from "./modules/i18n.js";
import { toggleDisplayNone } from "./modules/utils.js";
import { spotLabel } from "./modules/reviewText.js";
import { getForm, formLabel } from "./modules/forms.js";
import { variantName } from "./modules/diagnosisText.js";

const escapeHtml = (text) =>
	String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const label = (spotId) => {
	const { ja, en } = spotLabel(spotId);
	return t(ja, en);
};

// --------------------------------------------------------------------------- modal

let openModal = null; // { render, onClose }

export const isModalOpen = () => openModal !== null;

function closeModal() {
	const backdrop = document.getElementById("review-modal");
	if (backdrop) backdrop.remove();
	const { onClose } = openModal ?? {};
	openModal = null;
	onClose?.();
}

/** Shows a modal whose content `render()` returns (HTML); `bind(root)` wires its buttons. */
function showModal({ render, bind, onClose }) {
	document.getElementById("review-modal")?.remove();
	const backdrop = document.createElement("div");
	backdrop.id = "review-modal";
	backdrop.className = "k-modal-backdrop";
	backdrop.innerHTML = `<div class="k-modal" role="dialog" aria-modal="true" aria-labelledby="review-modal-title"></div>`;
	document.body.appendChild(backdrop);
	const draw = () => {
		const box = backdrop.querySelector(".k-modal");
		box.innerHTML = render();
		box.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", closeModal));
		bind?.(box);
		box.querySelector("[data-autofocus]")?.focus();
	};
	openModal = { render: draw, onClose };
	backdrop.addEventListener("click", (e) => {
		if (e.target === backdrop) closeModal();
	});
	backdrop.addEventListener("keydown", (e) => {
		if (e.key === "Escape") closeModal();
		// Enter belongs to the focused button, not the drill behind the modal
		if (e.key === "Enter") e.stopPropagation();
	});
	draw();
}

onLangChange(() => openModal?.render());

// --------------------------------------------------------------------------- dock button

export function initReviewButton(onClick) {
	const dock = document.getElementById("plugin-dock");
	if (!dock || document.getElementById("review-button")) return;
	const button = document.createElement("button");
	button.id = "review-button";
	button.type = "button";
	button.className = "tb-btn";
	const text = () => (button.textContent = t("🎯 復習", "🎯 Review"));
	text();
	onLangChange(text);
	button.addEventListener("click", (e) => {
		e.stopPropagation();
		onClick();
	});
	dock.prepend(button);
}

// --------------------------------------------------------------------------- review panel

/**
 * @param {Object} p
 * @param {number} p.mistakes questions to review
 * @param {number} p.leeches of which missed three or more times
 * @param {{id: string, count: number, examples: string[]}[]} p.spots
 */
export function showReviewPanel({ mistakes, leeches, spots, onStartMistakes, onStartSpot, onClose }) {
	const render = () => {
		const mistakesBlock = mistakes
			? `<div class="review-row">
					<div class="review-row-text">
						<p class="review-row-title">${t(`復習する問題 ${mistakes}`, `Mistakes to review: ${mistakes}`)}</p>
						<p class="review-row-sub">${
							leeches
								? t(`うち${leeches}問は3回以上間違えています`, `${leeches} missed three or more times`)
								: t("間違えたまま、まだ正解していない問題", "Missed and not yet answered correctly")
						}</p>
					</div>
					<button type="button" class="tb-btn primary" id="review-start-mistakes" data-autofocus>${t("始める", "Start")}</button>
				</div>`
			: "";
		const spotRows = spots
			.map(
				(s) => `<li class="review-row">
					<div class="review-row-text">
						<p class="review-row-title">${escapeHtml(label(s.id))}</p>
						<p class="review-row-sub">${t(`${s.count}回`, `${s.count} ${s.count === 1 ? "mistake" : "mistakes"}`)} · <span lang="ja">${s.examples.map(escapeHtml).join("、")}</span></p>
					</div>
					<button type="button" class="tb-btn" data-spot="${escapeHtml(s.id)}">${t("練習", "Drill")}</button>
				</li>`
			)
			.join("");
		const empty = !mistakes && !spots.length;
		return `
			<h2 id="review-modal-title">${t("🎯 間違いの復習", "🎯 Review my mistakes")}</h2>
			${
				empty
					? `<p class="review-empty">${t(
							"最近の間違いはありません。間違えた問題はここで復習でき、間違いの傾向から弱点の練習が作られます。",
							"No recent mistakes. Questions you miss can be reviewed here, and the kinds of mistakes you make become targeted drills."
					  )}</p>`
					: mistakesBlock
			}
			${
				spots.length
					? `<h3>${t("弱点", "Weak spots")}</h3>
					   <p class="review-note">${t(
							"間違いの傾向ごとに、辞書全体から20問を出題します。",
							"Each drill asks 20 questions of that kind from the whole dictionary."
					   )}</p>
					   <ul class="review-list">${spotRows}</ul>`
					: ""
			}
			<div class="k-modal-actions">
				<button type="button" class="tb-btn" data-close ${empty ? "data-autofocus" : ""}>${t("閉じる", "Close")}</button>
			</div>`;
	};
	showModal({
		render,
		onClose,
		bind(box) {
			box.querySelector("#review-start-mistakes")?.addEventListener("click", () => {
				openModal.onClose = null;
				closeModal();
				onStartMistakes();
			});
			box.querySelectorAll("[data-spot]").forEach((b) =>
				b.addEventListener("click", () => {
					openModal.onClose = null;
					closeModal();
					onStartSpot(b.dataset.spot);
				})
			);
		},
	});
}

// --------------------------------------------------------------------------- session

const sessionTitle = (session) =>
	session.kind === "weak-spot"
		? label(session.spotId)
		: session.kind === "leeches"
		? t("苦手な問題の復習", "Reviewing leeches")
		: t("間違いの復習", "Reviewing mistakes");

/** The banner over the card while a session runs; null hides it. */
export function updateSessionBanner(session) {
	const banner = document.getElementById("session-banner");
	if (!banner) return;
	toggleDisplayNone(banner, !session);
	if (!session) return;
	document.getElementById("session-banner-title").textContent = sessionTitle(session);
	document.getElementById("session-banner-count").textContent = `${session.done} / ${session.total}`;
	const bar = document.getElementById("session-banner-progress");
	bar.style.width = `${(100 * session.done) / Math.max(1, session.total)}%`;
}

export function initSessionBanner(onEnd) {
	document.getElementById("session-end-button")?.addEventListener("click", (e) => {
		e.stopPropagation();
		onEnd();
	});
}

/** End-of-session summary, with a retry of the questions still missed. */
export function showSessionSummary(session, { onAgain, onClose }) {
	const summary = session.summary();
	const render = () => {
		const missed = summary.stillMissed
			.map((q) => {
				const variant = variantName(q.conjugation);
				const form = `${formLabel(getForm(q.conjugation.type))}${variant ? t(`（${variant}）`, ` (${variant})`) : ""}`;
				return `<li><span lang="ja">${escapeHtml(q.wordJSON.word)}</span> <span class="session-missed-form">${escapeHtml(form)}</span> <span lang="ja">${escapeHtml(q.conjugation.validAnswers[0])}</span></li>`;
			})
			.join("");
		return `
			<h2 id="review-modal-title">${t("セッション終了", "Session complete")}</h2>
			<p class="review-row-sub">${escapeHtml(sessionTitle(session))}</p>
			<p class="session-score">${t(
				`1回目で正解：${summary.firstTry} / ${summary.asked}`,
				`Right first time: ${summary.firstTry} of ${summary.asked}`
			)}</p>
			${
				missed
					? `<h3>${t("まだ間違えている問題", "Still missed")}</h3><ul class="session-missed">${missed}</ul>`
					: `<p>${t("全問正解しました。", "Every question answered correctly in the end.")}</p>`
			}
			<div class="k-modal-actions">
				${missed ? `<button type="button" class="tb-btn" id="session-again">${t("もう一度", "Try these again")}</button>` : ""}
				<button type="button" class="tb-btn primary" data-close data-autofocus>${t("ドリルに戻る", "Back to the drill")}</button>
			</div>`;
	};
	showModal({
		render,
		onClose,
		bind(box) {
			box.querySelector("#session-again")?.addEventListener("click", () => {
				openModal.onClose = null;
				closeModal();
				onAgain(summary.stillMissed);
			});
		},
	});
}
