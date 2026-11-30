// The app's dialog: one at a time, redrawn when the language changes, closed with Escape, a click
// outside or any [data-close] button. Used by the review panel, session summary and data panel.
import { onLangChange } from "./modules/i18n.js";

export const MODAL_ID = "app-modal";

export const escapeHtml = (text) =>
	String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

let openModal = null; // { draw, onClose, name }

export const isModalOpen = () => openModal !== null;
/** Name given to the open modal by showModal, or null. */
export const openModalName = () => openModal?.name ?? null;

/** Closes the modal; `silent` skips its onClose (when another screen takes over). */
export function closeModal({ silent = false } = {}) {
	document.getElementById(MODAL_ID)?.remove();
	const onClose = openModal?.onClose;
	openModal = null;
	if (!silent) onClose?.();
}

/** Redraws the open modal (after its data changed). */
export function redrawModal() {
	openModal?.draw();
}

/**
 * Shows a modal whose content `render()` returns (HTML, with an element #app-modal-title);
 * `bind(box)` wires its buttons after each draw.
 */
export function showModal({ render, bind, onClose, name = null }) {
	document.getElementById(MODAL_ID)?.remove();
	const backdrop = document.createElement("div");
	backdrop.id = MODAL_ID;
	backdrop.className = "k-modal-backdrop";
	backdrop.innerHTML = `<div class="k-modal" role="dialog" aria-modal="true" aria-labelledby="app-modal-title"></div>`;
	document.body.appendChild(backdrop);
	const draw = () => {
		const box = backdrop.querySelector(".k-modal");
		const focusedId = document.activeElement?.closest?.(`#${MODAL_ID}`) ? document.activeElement.id : null;
		box.innerHTML = render();
		box.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", () => closeModal()));
		bind?.(box);
		// Keep focus on the same control across redraws (status updates, language changes)
		const target = (focusedId && box.querySelector(`#${CSS.escape(focusedId)}`)) || box.querySelector("[data-autofocus]");
		target?.focus();
	};
	openModal = { draw, onClose, name };
	backdrop.addEventListener("click", (e) => {
		if (e.target === backdrop) closeModal();
	});
	backdrop.addEventListener("keydown", (e) => {
		// Enter belongs to the focused button, not the drill behind the modal
		if (e.key === "Enter") e.stopPropagation();
	});
	draw();
}

// Escape closes the modal wherever the focus is
document.addEventListener("keydown", (e) => {
	if (e.key === "Escape" && openModal) {
		e.stopPropagation();
		closeModal();
	}
}, true);

onLangChange(() => openModal?.draw());
