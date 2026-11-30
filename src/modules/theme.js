// Light/dark theme. The initial theme is applied by an inline script in index.html (before first
// paint, to avoid a flash): the saved choice, otherwise the system preference.
const THEME_KEY = "jconj_theme";
const THEME_COLORS = { light: "#f8fafc", dark: "#0b1120" };

export function getTheme() {
	return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

export function setTheme(theme) {
	document.documentElement.dataset.theme = theme;
	document.querySelector('meta[name="theme-color"]')?.setAttribute("content", THEME_COLORS[theme]);
	try {
		localStorage.setItem(THEME_KEY, theme);
	} catch {
		/* private browsing: the choice just isn't remembered */
	}
}

/** Wires the header's theme button and syncs the browser chrome colour. */
export function initThemeToggle(button) {
	document.querySelector('meta[name="theme-color"]')?.setAttribute("content", THEME_COLORS[getTheme()]);
	button?.addEventListener("click", () => setTheme(getTheme() === "dark" ? "light" : "dark"));
}
