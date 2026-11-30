// Interface language (日本語 / EN), following Kanji Nexus and the other concatn8 apps.
//
// Static markup is translated declaratively:
//   <span data-ja="設定" data-en="Options">Options</span>   -> textContent
//   <button data-title-ja="…" data-title-en="…">            -> title and aria-label
// Rich text (with links) uses <span class="i18n-ja"> / <span class="i18n-en">, shown by CSS.
// Dynamic text uses t("日本語", "English").
//
// The default follows the browser language; the choice is remembered. Dictionary meanings stay
// in English (they come from JMdict's English edition).

const LANG_KEY = "jconj_lang";
const listeners = new Set();

function initialLang() {
	try {
		const saved = localStorage.getItem(LANG_KEY);
		if (saved === "ja" || saved === "en") return saved;
	} catch {
		/* storage unavailable */
	}
	const browser = (typeof navigator !== "undefined" && navigator.language) || "en";
	return browser.toLowerCase().startsWith("ja") ? "ja" : "en";
}

let lang = typeof document === "undefined" ? "en" : initialLang();

export const getLang = () => lang;
export const isEn = () => lang === "en";
export const t = (ja, en) => (lang === "en" ? en : ja);

export function applyStaticText(root = document) {
	root.querySelectorAll("[data-ja][data-en]").forEach((el) => {
		el.textContent = lang === "en" ? el.dataset.en : el.dataset.ja;
	});
	root.querySelectorAll("[data-title-ja][data-title-en]").forEach((el) => {
		const text = lang === "en" ? el.dataset.titleEn : el.dataset.titleJa;
		el.title = text;
		el.setAttribute("aria-label", text);
	});
	root.querySelectorAll("[data-set-lang]").forEach((el) => {
		const active = el.dataset.setLang === lang;
		el.classList.toggle("active", active);
		el.setAttribute("aria-pressed", String(active));
	});
}

export function applyToDocument() {
	const html = document.documentElement;
	html.lang = lang;
	html.dataset.lang = lang;
	document.title = t("カタチ · 日本語の活用ドリル", "Katachi · Japanese conjugation practice");
	applyStaticText();
}

export function setLang(next) {
	lang = next === "ja" ? "ja" : "en";
	try {
		localStorage.setItem(LANG_KEY, lang);
	} catch {
		/* private browsing: the choice just isn't remembered */
	}
	applyToDocument();
	for (const fn of listeners) fn(lang);
}

/** fn(lang) runs after every language change, once static text is updated. */
export function onLangChange(fn) {
	listeners.add(fn);
	return () => listeners.delete(fn);
}

/** Wires every [data-set-lang] button (the 日本語 | EN switch) and applies the language. */
export function initLangSwitch(root = document) {
	root.querySelectorAll("[data-set-lang]").forEach((button) =>
		button.addEventListener("click", () => setLang(button.dataset.setLang))
	);
	applyToDocument();
}
