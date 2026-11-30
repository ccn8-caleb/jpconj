// since the weights are mostly only used to make things repeat after x amount of rounds, they are overkill
// would be less work to just wait x rounds and immeditely show what you missed, without updating any weights.
"use strict";
import { bind, isJapanese } from "wanakana";
import {
	CONDITIONAL_UI_TIMINGS,
	getDefaultSettings,
	showFurigana,
	showTranslation,
	applyAllSettingsFilterWords,
	applyNonConjugationSettings,
	optionsMenuInit,
	selectCheckboxesInUi,
	showHideOptionsAndCheckErrors,
	insertSettingsFromUi,
	getDefaultAdditiveSettings,
	calculateMaxScoreIndex,
	convertMaxScoreObjectsToV2,
	initJlptOptions,
} from "./settingManagement.js";
import { WORD_LEVEL_SETTING_KEYS } from "./modules/levels.js";
import { ProgressStore, itemKey } from "./modules/progress.js";
import { pickNext } from "./modules/scheduler.js";
import { initThemeToggle } from "./modules/theme.js";
import { APP_NAME, versionLabel } from "./modules/version.js";
import { diagnose } from "./modules/diagnosis.js";
import { describeDiagnosis } from "./modules/diagnosisText.js";
import { AttemptLog } from "./modules/attempts.js";
import { wordId } from "./modules/words.js";
import { 
	wordTypeToDisplayText
} from "./modules/index.js"
import { wordData } from "./data/dict/index.js";
import { toggleDisplayNone, toggleBackgroundNone } from "./modules/utils.js";
import { eventBus } from "./eventBus.js";
import { initPlugins } from "./plugins/index.js";
import {
	getAllConjugations,
	getSubConjugationForm,
} from "./modules/questionBuilder.js";
import { getForm, formLabel } from "./modules/forms.js";
import { t, initLangSwitch, onLangChange } from "./modules/i18n.js";
import { furiganaHtml } from "./modules/words.js";
import { parseItemKey } from "./modules/progress.js";
import { mistakeQueue, weakSpots, weakSpotFilter, weakSpotId } from "./modules/review.js";
import { DrillSession, pickQuestions, SESSION_SIZE } from "./modules/session.js";
import {
	initReviewButton,
	initSessionBanner,
	isModalOpen,
	showReviewPanel,
	showSessionSummary,
	updateSessionBanner,
} from "./reviewPanel.js";
import { StatsPage, clearLegacyStats } from "./statsPage.js";
import { DataPanel } from "./dataPanel.js";
import { mergeData, mergeProgress, mergeAttempts, mergeMaxScores, latestReset } from "./modules/backup.js";
import { APP_VERSION } from "./modules/version.js";

// The reset point: data older than resetAt was deleted ("Delete all progress and history") and
// never syncs back in, unless a later decision (restoring a backup) moves it. See modules/backup.js.
const RESET_KEY = "jconj_reset";
function readReset() {
	try {
		const r = JSON.parse(localStorage.getItem(RESET_KEY) ?? "null");
		return { resetAt: Number(r?.resetAt) || 0, resetDecidedAt: Number(r?.resetDecidedAt) || 0 };
	} catch {
		return { resetAt: 0, resetDecidedAt: 0 };
	}
}
const writeReset = ({ resetAt, resetDecidedAt }) => localStorage.setItem(RESET_KEY, JSON.stringify({ resetAt, resetDecidedAt }));

const isTouch = "ontouchstart" in window || navigator.msMaxTouchPoints > 0;
function updatePressAnyKeyText() {
	document.getElementById("press-any-key-text").textContent = isTouch
		? t("タップまたは Enter で次へ", "Tap or press Enter to continue")
		: t("Enter キーで次へ", "Press Enter/Return to continue");
}

// While the result is showing, the answer box keeps focus (so an on-screen keyboard stays open
// for the next question) but is locked: typing is ignored and Enter moves on.
function setAnswerLocked(input, locked) {
	input.classList.toggle("locked", locked);
	input.setAttribute("aria-readonly", String(locked));
}

// Stored in state.activeScreen
const SCREENS = Object.freeze({
	question: 0,
	// Incorrect and correct answers are considered the same "results" screen
	results: 1,
	settings: 2,
	stats: 3,
});

function conjugationInquiryFormatting(conjugation) {
	let newString = "";

	function createInquiryText(text, emoji) {
		return `<div class="conjugation-inquiry"><div class="inquiry-emoji">${emoji}</div><div class="inquiry-text">${text}</div></div> `;
	}

	// How each form is labelled comes from the form registry (data/forms.json)
	const form = getForm(conjugation.type);
	if (form?.display === "chip") {
		newString += createInquiryText(formLabel(form), form.emoji);
	} else if (form?.display === "text") {
		newString += formLabel(form);
	}

	// This used to also add "Affirmative" text when affirmative was true, but it was a little redundant.
	// Now it only adds "Negative" text when affirmative is false.
	if (conjugation.affirmative === false) {
		newString += createInquiryText(t("否定", "Negative"), "🚫");
	}

	if (conjugation.polite === true) {
		newString += createInquiryText(t("丁寧", "Polite"), "👔");
	} else if (conjugation.polite === false) {
		newString += createInquiryText(t("普通", "Plain"), "👪");
	}

	return newString;
}

function changeVerbBoxFontColor(color) {
	let ps = document.getElementById("verb-box").getElementsByTagName("p");
	for (let p of Array.from(ps)) {
		p.style.color = color;
	}
}

function showWord(word) {
	updateCurrentWord(word);
	// Back to the theme's text colour (a wrong answer sets white over the word-type colour)
	changeVerbBoxFontColor("");
	return word;
}

const SRS_STATUS_TEXT = Object.freeze({
	new: () => t("新規", "New"),
	review: () => t("復習", "Review"),
	relearn: () => t("もう一度", "Again"),
	ahead: () => t("練習", "Practice"),
});

function updateSrsStatus(reason, counts) {
	const status = document.getElementById("srs-status");
	if (!status) return;
	const due = counts.review + counts.relearn;
	status.textContent = `${SRS_STATUS_TEXT[reason]()}${due ? t(` · 復習待ち ${due}`, ` · ${due} due`) : ""}`;
	status.dataset.reason = reason;
}

// Names of alternative answers worth pointing out (see getSubConjugationForm)
const SUB_FORM_LABELS = { "ら-omitted short form": () => t("ら抜き言葉", "ら-omitted short form") };

function updateCurrentWord(word) {
	// Caution: verb-box is controlled using a combination of the background-none class and setting style.background directly.
	// The background-none class is useful for other CSS selectors to grab onto,
	// while the style.background is useful for setting variable bg colors.
	toggleBackgroundNone(document.getElementById("verb-box"), true);
	document.getElementById("verb-text").innerHTML = furiganaHtml(word.wordJSON);
	document.getElementById("translation").textContent = word.wordJSON.meaning;
	// Set verb-type to a non-breaking space to preserve vertical height
	document.getElementById("verb-type").textContent = "\u00A0";
	document.getElementById("conjugation-inquiry-text").innerHTML = 
		conjugationInquiryFormatting(word.conjugation);
}

// One question: a dictionary entry in one conjugation form/variant
class Word {
	// conjugation is Conjugation class object
	constructor(wordJSON, conjugation) {
		this.wordJSON = wordJSON;
		this.conjugation = conjugation;
		// Key of this question's progress record (see modules/progress.js)
		this.key = itemKey(wordJSON, conjugation);
		// Related words (e.g. する and 勉強する) share a group; the scheduler avoids asking the
		// same form of two related words back to back
		this.groupKey = wordJSON.group ? `${wordJSON.group}|${this.key.split("|").slice(1).join("|")}` : null;
	}
}

// returns new object with all conjugations
function createWordList(JSONWords) {
	let wordList = {};
	for (const [key, value] of Object.entries(JSONWords)) {
		wordList[key] = [];
		for (let i = 0; i < value.length; i++) {
			let conjugations = getAllConjugations(value[i]);
			for (let j = 0; j < conjugations.length; j++) {
				wordList[key].push(new Word(value[i], conjugations[j]));
			}
		}
	}
	return wordList;
}

function addToScore(amount = 1, maxScoreObjects, maxScoreIndex) {
	if (amount == 0) {
		return;
	}
	let max = document.getElementById("max-streak-text");
	let current = document.getElementById("current-streak-text");

	if (parseInt(max.textContent) <= parseInt(current.textContent)) {
		let newAmount = parseInt(max.textContent) + amount;
		max.textContent = newAmount;
		if (
			!document
				.getElementById("max-streak")
				.classList.contains("display-none")
		) {
			max.classList.add("grow-animation");
		}

		maxScoreObjects[maxScoreIndex].score = newAmount;
		localStorage.setItem(
			"maxScoreObjectsV2",
			JSON.stringify(maxScoreObjects)
		);
	}

	current.textContent = parseInt(current.textContent) + amount;
	if (
		!document
			.getElementById("current-streak")
			.classList.contains("display-none")
	) {
		current.classList.add("grow-animation");
	}
}

function typeToWordBoxColor(type) {
	switch (type) {
		case "godan":
			return "rgb(255, 125, 0)";
		case "ichidan":
			return "rgb(102, 230, 76)";
		case "irr_verb":
			return "gray";
		case "irr_adj":
			return "gray";
		case "i_adj":
			return "rgb(0, 180, 240)";
		case "na_adj":
			return "rgb(143, 73, 40)";
	}
}

// The one-line explanation of a wrong answer, under the result banner
function updateDiagnosisHint(diagnosis, entry) {
	const hint = document.getElementById("diagnosis-hint");
	const text = describeDiagnosis(diagnosis, entry);
	hint.textContent = text ?? "";
	toggleDisplayNone(hint, !text);
}

function updateStatusBoxes(word, entryText) {
	let statusBox = document.getElementById("status-box");
	toggleDisplayNone(statusBox, false);

	if (word.conjugation.validAnswers.some((e) => e == entryText)) {
		statusBox.style.background = "var(--success)";
		const subConjugationForm = getSubConjugationForm(word, entryText);
		document.getElementById("status-text").innerHTML = `${t("正解", "Correct")}${
			subConjugationForm != null
				? '<span class="sub-conjugation-indicator">(' +
				  (SUB_FORM_LABELS[subConjugationForm]?.() ?? subConjugationForm) +
				  ")</span>"
				: ""
		}<br>${entryText} ○`;
	} else {
		document.getElementById("verb-box").style.background = typeToWordBoxColor(
			word.wordJSON.type
		);
		toggleBackgroundNone(document.getElementById("verb-box"), false);
		changeVerbBoxFontColor("white");
		document.getElementById("verb-type").textContent = wordTypeToDisplayText(
			word.wordJSON.type
		);

		statusBox.style.background = "var(--danger-strong)";
		// Assuming validAnswers[0] is the hiragana answer
		document.getElementById("status-text").innerHTML =
			(entryText == "" ? "_" : entryText) +
			" ×<br>" +
			word.conjugation.validAnswers[0] +
			" ○";
	}
}

// Used to store max streaks in localStorage
export class MaxScoreObject {
	constructor(score) {
		this.score = score;
	}
}

function initApp() {
	initLangSwitch();
	updatePressAnyKeyText();
	initThemeToggle(document.getElementById("theme-toggle"));
	document.getElementById("app-version-label").textContent = `${APP_NAME} ${versionLabel()}`;
	initPlugins();
	const app = new ConjugationApp(wordData);

	eventBus.emit("app:init", { app });
}

class ConjugationApp {
	constructor(words) {
		const mainInput = document.getElementById("main-text-input");
		bind(mainInput);

		this.initState(words);

		mainInput.addEventListener("keydown", (e) => this.inputKeyPress(e));
		// Ignore typing and pasting while the result is showing (the box stays focused, see setAnswerLocked)
		const ignoreUnlessAnswering = (e) => {
			if (this.state.activeScreen !== SCREENS.question) e.preventDefault();
		};
		mainInput.addEventListener("beforeinput", ignoreUnlessAnswering);
		mainInput.addEventListener("paste", ignoreUnlessAnswering);
		document
			.getElementById("options-button")
			.addEventListener("click", (e) => this.settingsButtonClicked(e));
		document
			.getElementById("options-form")
			.addEventListener("submit", (e) => this.backButtonClicked(e));

		document
			.getElementById("current-streak-text")
			.addEventListener("animationend", (e) => {
				document
					.getElementById("current-streak-text")
					.classList.remove(e.animationName);
			});
		document
			.getElementById("max-streak-text")
			.addEventListener("animationend", (e) => {
				document
					.getElementById("max-streak-text")
					.classList.remove(e.animationName);
			});

		document
			.getElementById("status-box")
			.addEventListener("animationend", (e) => {
				document
					.getElementById("status-box")
					.classList.remove(e.animationName);
			});

		document
			.getElementById("input-tooltip")
			.addEventListener("animationend", (e) => {
				document
					.getElementById("input-tooltip")
					.classList.remove(e.animationName);
			});

		document.addEventListener("keydown", this.onKeyDown.bind(this));
		document.addEventListener("touchend", this.onTouchEnd.bind(this));

		optionsMenuInit();
		initJlptOptions(words);
		initReviewButton(() => this.openReview());
		this.initStatsPage();
		this.dataPanel = new DataPanel({
			appVersion: APP_VERSION,
			getLocal: () => this.getLocalData(),
			applyData: (data, opts) => this.applyData(data, opts),
			importData: (data, mode) => this.importData(data, mode),
			onClose: () => this.refocusInput(),
		});
		this.dataPanel.start();
		initSessionBanner(() => this.endSession());
		onLangChange(() => this.onLanguageChanged());
		// The "no questions" message only applies to the settings it was shown for
		document
			.getElementById("options-form")
			.addEventListener("change", () => toggleDisplayNone(document.getElementById("no-questions-error"), true));
	}

	loadMainView() {
		this.state.activeScreen = SCREENS.question;
		document.getElementById("main-view").classList.add("question-screen");
		document.getElementById("main-view").classList.remove("results-screen");

		document
			.getElementById("input-tooltip")
			.classList.remove("tooltip-fade-animation");

		toggleDisplayNone(document.getElementById("press-any-key-text"), true);
		toggleDisplayNone(document.getElementById("status-box"), true);
		toggleDisplayNone(document.getElementById("diagnosis-hint"), true);

		if (this.state.currentStreak0OnReset) {
			document.getElementById("current-streak-text").textContent = "0";
			this.state.currentStreak0OnReset = false;
		}

		if (this.state.loadWordOnReset) {
			this.loadNextWord();
			this.state.loadWordOnReset = false;
		}

		// Furigana and translation may need to be hidden during the question screen
		showFurigana(
			this.state.settings.furigana,
			this.state.settings.furiganaTiming ===
				CONDITIONAL_UI_TIMINGS.onlyAfterAnswering
		);
		showTranslation(
			this.state.settings.translation,
			this.state.settings.translationTiming ===
				CONDITIONAL_UI_TIMINGS.onlyAfterAnswering
		);

		const mainInput = document.getElementById("main-text-input");
		setAnswerLocked(mainInput, false);
		mainInput.value = "";
		// On touch devices the box is already focused if the keyboard is open; focusing it
		// otherwise would pop the keyboard up unasked. A modal (the session summary) keeps focus.
		if (!isTouch && !isModalOpen()) {
			mainInput.focus();
		}

		eventBus.emit("screen:changed", { screen: "question" });
	}

	// Re-renders the text that code (rather than markup) put on screen
	onLanguageChanged() {
		updatePressAnyKeyText();
		const word = this.state.currentWord;
		if (word) {
			document.getElementById("conjugation-inquiry-text").innerHTML = conjugationInquiryFormatting(word.conjugation);
			if (this.state.activeScreen === SCREENS.results) {
				updateStatusBoxes(word, this.state.lastEntry ?? "");
				updateDiagnosisHint(this.state.lastDiagnosis, word.wordJSON);
			}
		}
		if (this.state.lastPick) updateSrsStatus(this.state.lastPick.reason, this.state.lastPick.counts);
		updateSessionBanner(this.session);
		if (this.state.activeScreen === SCREENS.settings) showHideOptionsAndCheckErrors();
		eventBus.emit("lang:changed", {});
	}

	// Handle generic keydown events that aren't targeting a specific element
	onKeyDown(e) {
		let keyCode = e.keyCode ? e.keyCode : e.which;
		if (
			this.state.activeScreen === SCREENS.results &&
			keyCode == "13" &&
			document.activeElement.id !== "options-button" &&
			!isModalOpen()
		) {
			this.loadMainView();
		}
	}

	// Handle generic touchend events that aren't targeting a specific element
	onTouchEnd(e) {
		if (
			this.state.activeScreen === SCREENS.results &&
			e.target != document.getElementById("options-button") &&
			!isModalOpen() &&
			!e.target.closest?.("#session-banner, #plugin-dock")
		) {
			this.loadMainView();
		}
	}

	inputKeyPress(e) {
		let keyCode = e.keyCode ? e.keyCode : e.which;
		if (isModalOpen()) return;
		if (keyCode == "13" && this.state.activeScreen === SCREENS.results) {
			// Enter on the result screen (including an on-screen keyboard's Enter) goes to the next question
			e.preventDefault();
			e.stopPropagation();
			this.loadMainView();
			return;
		}
		if (keyCode == "13" && this.state.activeScreen === SCREENS.question) {
			e.preventDefault();
			e.stopPropagation();

			const mainInput = document.getElementById("main-text-input");
			let inputValue = mainInput.value;

			const finalChar = inputValue[inputValue.length - 1];
			switch (finalChar) {
				// Set hanging n to ん
				case "n":
					inputValue = inputValue.replace(/n$/, "ん");
					break;
				// Remove hanging 。
				case "。":
					inputValue = inputValue.replace(/。$/, "");
			}

			if (!isJapanese(inputValue)) {
				document
					.getElementById("input-tooltip")
					.classList.add("tooltip-fade-animation");
				return;
			} else {
				document
					.getElementById("input-tooltip")
					.classList.remove("tooltip-fade-animation");
			}

			this.state.activeScreen = SCREENS.results;
			document
				.getElementById("main-view")
				.classList.remove("question-screen");
			document.getElementById("main-view").classList.add("results-screen");

			// Keep focus (blurring or disabling the box would close an on-screen keyboard); lock it instead
			setAnswerLocked(mainInput, true);
			this.state.lastEntry = inputValue;
			updateStatusBoxes(this.state.currentWord, inputValue);
			// If the furigana or translation were made transparent during the question, make them visible now
			showFurigana(this.state.settings.furigana, false);
			showTranslation(this.state.settings.translation, false);

			// Check the answer against every accepted spelling, and work out why a wrong one is wrong
			const inputWasCorrect =
				this.state.currentWord.conjugation.validAnswers.some(
					(e) => e == inputValue
				);
			const diagnosis = inputWasCorrect
				? { correct: true }
				: diagnose(this.state.currentWord.wordJSON, this.state.currentWord.conjugation, inputValue);
			this.state.lastDiagnosis = diagnosis;
			updateDiagnosisHint(diagnosis, this.state.currentWord.wordJSON);

			// Reschedule this question and remember it so it isn't asked again straight away
			const answered = this.state.currentWord;
			this.progress.record(answered.key, inputWasCorrect);
			this.state.recentKeys.push(answered.key);
			if (this.state.recentKeys.length > 20) this.state.recentKeys.shift();
			this.state.lastGroupKey = answered.groupKey;
			if (this.session) {
				this.session.answer(inputWasCorrect);
				updateSessionBanner(this.session);
			}

			// The full history behind the progress record (modules/attempts.js)
			this.attempts
				.add({
					key: answered.key,
					answer: inputValue,
					correct: inputWasCorrect,
					diagnosis,
					ms: performance.now() - (this.state.shownAt ?? performance.now()),
				})
				.catch((err) => console.error("Couldn't save the attempt", err));

			this.dataPanel?.answered();

			eventBus.emit("answer:submitted", {
				word: this.state.currentWord,
				userInput: inputValue,
				isCorrect: inputWasCorrect,
				diagnosis,
			});

			if (inputWasCorrect) {
				addToScore(1, this.state.maxScoreObjects, this.state.maxScoreIndex);
				this.state.currentStreak0OnReset = false;
			} else {
				this.state.currentStreak0OnReset = true;
			}
			this.state.loadWordOnReset = true;

			toggleDisplayNone(
				document.getElementById("press-any-key-text"),
				false
			);

			mainInput.value = "";
		}
	}

	settingsButtonClicked(e) {
		this.state.activeScreen = SCREENS.settings;

		selectCheckboxesInUi(this.state.settings);
		showHideOptionsAndCheckErrors();

		toggleDisplayNone(document.getElementById("main-view"), true);
		toggleDisplayNone(document.getElementById("options-view"), false);
		toggleDisplayNone(document.getElementById("credits-section"), false);
	}

	backButtonClicked(e) {
		e.preventDefault();

		// Settings can combine into zero questions (e.g. N1 words only, before any N1 words are
		// added); stay on the options screen rather than starting an empty drill.
		const candidate = insertSettingsFromUi({ ...this.state.settings });
		if (applyAllSettingsFilterWords(candidate, this.state.completeWordList).length === 0) {
			toggleDisplayNone(document.getElementById("no-questions-error"), false);
			return;
		}
		toggleDisplayNone(document.getElementById("no-questions-error"), true);

		insertSettingsFromUi(this.state.settings);
		localStorage.setItem("settings", JSON.stringify(this.state.settings));

		let newMaxScoreIndex = calculateMaxScoreIndex(this.state.settings);

		if (this.state.maxScoreObjects[newMaxScoreIndex] == null) {
			this.state.maxScoreObjects[newMaxScoreIndex] = new MaxScoreObject(0);
			localStorage.setItem(
				"maxScoreObjectsV2",
				JSON.stringify(this.state.maxScoreObjects)
			);
		}

		if (newMaxScoreIndex !== this.state.maxScoreIndex) {
			this.state.maxScoreIndex = newMaxScoreIndex;
			this.state.currentStreak0OnReset = true;
			this.state.loadWordOnReset = true;

			this.applySettingsUpdateWordList();

			// Progress isn't affected: missed questions that the new settings still allow come back as usual.
		} else {
			// If none of the conjugation settings were changed, there's no need to rebuild the word list
			applyNonConjugationSettings(this.state.settings);
		}

		document.getElementById("max-streak-text").textContent =
			this.state.maxScoreObjects[this.state.maxScoreIndex].score;

		toggleDisplayNone(document.getElementById("main-view"), false);
		toggleDisplayNone(document.getElementById("options-view"), true);
		toggleDisplayNone(document.getElementById("credits-section"), true);

		this.loadMainView();
	}

	initState(words) {
		this.state = {};
		this.state.completeWordList = createWordList(words);

		// If they have none or only some of the expected localStorage objects,
		// just set everything to their default values
		if (
			!localStorage.getItem("settings") ||
			(!localStorage.getItem("maxScoreObjects") &&
				!localStorage.getItem("maxScoreObjectsV2"))
		) {
			this.state.settings = getDefaultSettings();
			localStorage.setItem("settings", JSON.stringify(this.state.settings));

			this.state.maxScoreIndex = calculateMaxScoreIndex(this.state.settings);

			this.state.maxScoreObjects = {};
			this.state.maxScoreObjects[this.state.maxScoreIndex] =
				new MaxScoreObject(0);
			localStorage.setItem(
				"maxScoreObjectsV2",
				JSON.stringify(this.state.maxScoreObjects)
			);
		} else {
			this.state.settings = Object.assign(
				getDefaultAdditiveSettings(),
				JSON.parse(localStorage.getItem("settings"))
			);

			this.state.maxScoreIndex = calculateMaxScoreIndex(this.state.settings);

			// If they have the "V1" maxScoreObjects, we need to update to V2
			const scoresV1 = localStorage.getItem("maxScoreObjects");
			if (scoresV1 != null) {
				const scoresV2 = convertMaxScoreObjectsToV2(JSON.parse(scoresV1));

				// If things converted correctly there should always be a MaxScoreObject for this maxScoreIndex, but check just in case
				if (scoresV2[this.state.maxScoreIndex] == null) {
					scoresV2[this.state.maxScoreIndex] = new MaxScoreObject(0);
				}

				this.state.maxScoreObjects = scoresV2;
				localStorage.setItem(
					"maxScoreObjectsV2",
					JSON.stringify(this.state.maxScoreObjects)
				);

				// Remove stale data
				localStorage.removeItem("maxScoreObjects");
				localStorage.removeItem("maxScoreIndex");
			} else {
				this.state.maxScoreObjects = JSON.parse(
					localStorage.getItem("maxScoreObjectsV2")
				);
			}

			// Stored settings can outlive their score entry (another tab, or a change to which
			// settings count toward the index); start a fresh streak instead of crashing on load.
			if (this.state.maxScoreObjects[this.state.maxScoreIndex] == null) {
				this.state.maxScoreObjects[this.state.maxScoreIndex] = new MaxScoreObject(0);
				localStorage.setItem(
					"maxScoreObjectsV2",
					JSON.stringify(this.state.maxScoreObjects)
				);
			}
		}

		// Saved settings can match no questions if the dictionary changed since they were saved;
		// fall back to every JLPT level rather than starting an empty drill.
		if (applyAllSettingsFilterWords(this.state.settings, this.state.completeWordList).length === 0) {
			for (const key of WORD_LEVEL_SETTING_KEYS) this.state.settings[key] = true;
			localStorage.setItem("settings", JSON.stringify(this.state.settings));
			this.state.maxScoreIndex = calculateMaxScoreIndex(this.state.settings);
			this.state.maxScoreObjects[this.state.maxScoreIndex] ??= new MaxScoreObject(0);
		}

		// Learning progress persists across sessions (modules/progress.js); the stats plugin's
		// older all-time counts are imported once.
		this.progress = new ProgressStore(localStorage);

		// Every answer is logged to IndexedDB. Opening it is asynchronous, so answers given before
		// it's ready are kept in memory and carried over.
		this.attempts = AttemptLog.inMemory();
		AttemptLog.open({ session: this.attempts.session }).then(async (log) => {
			for (const record of await this.attempts.all()) await log.backend.add(record);
			this.attempts = log;
		});
		this.progress.migrateLegacyStats();
		this.state.recentKeys = [];
		this.state.lastGroupKey = null;
		this.wordsById = new Map([...words.verbs, ...words.adjectives].map((entry) => [wordId(entry), entry]));
		this.allQuestions = Object.values(this.state.completeWordList).flat();
		this.questionsByKey = new Map(this.allQuestions.map((q) => [q.key, q]));
		// A mistake review or weak-spot drill in progress (modules/session.js), or null
		this.session = null;

		this.applySettingsUpdateWordList();
		this.loadNextWord();

		this.state.currentStreak0OnReset = false;
		this.state.loadWordOnReset = false;

		document.getElementById("max-streak-text").textContent =
			this.state.maxScoreObjects[this.state.maxScoreIndex].score;

		this.loadMainView();
	}

	applySettingsUpdateWordList() {
		this.state.currentWordList = applyAllSettingsFilterWords(
			this.state.settings,
			this.state.completeWordList
		);
	}

	// ------------------------------------------------------------------ data: backup and sync

	/** This device's data, in the shape modules/backup.js reads and merges. */
	async getLocalData() {
		return {
			progress: Object.fromEntries(this.progress.entries()),
			attempts: await this.attempts.all(),
			maxScores: this.state.maxScoreObjects,
			settings: this.state.settings,
			...readReset(),
		};
	}

	/**
	 * Writes data to this device. Unless `replace`, it's merged with what's here now, so answers
	 * given while a sync was downloading aren't lost. `settings` also applies the drill settings.
	 */
	async applyData(data, { replace = false, settings = false } = {}) {
		const reset = replace ? { resetAt: data.resetAt ?? 0, resetDecidedAt: data.resetDecidedAt ?? 0 } : latestReset(readReset(), data);
		const { resetAt } = reset;
		if (replace) {
			this.progress.replace(data.progress);
			await this.attempts.replaceAll(data.attempts);
			this.state.maxScoreObjects = mergeMaxScores({}, data.maxScores);
		} else {
			this.progress.replace(mergeProgress(Object.fromEntries(this.progress.entries()), data.progress, { resetAt }));
			await this.attempts.replaceAll(mergeAttempts(await this.attempts.all(), data.attempts, { resetAt }));
			this.state.maxScoreObjects = mergeMaxScores(this.state.maxScoreObjects, data.maxScores);
		}
		this.state.maxScoreObjects[this.state.maxScoreIndex] ??= new MaxScoreObject(0);
		localStorage.setItem("maxScoreObjectsV2", JSON.stringify(this.state.maxScoreObjects));
		document.getElementById("max-streak-text").textContent = this.state.maxScoreObjects[this.state.maxScoreIndex].score;
		writeReset(reset);
		if (settings && data.settings) localStorage.setItem("settings", JSON.stringify({ ...getDefaultAdditiveSettings(), ...data.settings }));
		if (this.statsPage?.open) this.statsPage.refresh();
	}

	/** A backup file or transfer link: "merge" with this device, or "replace" it. */
	async importData(data, mode) {
		// Restoring is a new decision: the backup's own reset point wins over any later "delete all"
		const decided = { ...data, resetDecidedAt: Date.now() };
		if (mode === "replace") return this.applyData(decided, { replace: true, settings: true });
		return this.applyData(mergeData(await this.getLocalData(), decided));
	}

	// ------------------------------------------------------------------ stats page

	initStatsPage() {
		this.statsPage = new StatsPage({
			attempts: () => this.attempts.all(),
			progress: this.progress,
			lookup: (id) => this.wordsById.get(id),
			isQuestion: (key) => this.questionsByKey.has(key),
			reviewKeys: (keys) =>
				this.startSession(
					new DrillSession(pickQuestions([], { priority: keys.map((k) => this.questionsByKey.get(k)) }), { kind: "leeches" })
				),
			resetAll: async () => {
				this.progress.reset();
				clearLegacyStats();
				await this.attempts.clear();
				const now = Date.now();
				writeReset({ resetAt: now, resetDecidedAt: now });
				this.dataPanel.sync?.sync();
			},
			onClose: () => this.closeStatsPage(),
		});
		const dock = document.getElementById("plugin-dock");
		if (!dock || document.getElementById("stats-button")) return;
		const button = document.createElement("button");
		button.id = "stats-button";
		button.type = "button";
		button.className = "tb-btn";
		const text = () => (button.textContent = t("📊 統計", "📊 Stats"));
		text();
		onLangChange(text);
		button.addEventListener("click", (e) => {
			e.stopPropagation();
			this.openStatsPage();
		});
		const review = document.getElementById("review-button");
		if (review) review.after(button);
		else dock.prepend(button);
	}

	openStatsPage() {
		if (this.state.activeScreen === SCREENS.stats) return;
		this.state.screenBeforeStats = this.state.activeScreen;
		this.state.activeScreen = SCREENS.stats;
		toggleDisplayNone(document.getElementById("main-view"), true);
		this.statsPage.show();
	}

	closeStatsPage() {
		this.state.activeScreen = this.state.screenBeforeStats ?? SCREENS.question;
		toggleDisplayNone(document.getElementById("main-view"), false);
		this.refocusInput();
	}

	// ------------------------------------------------------------------ mistake review

	async openReview() {
		const attempts = await this.attempts.all();
		const queue = mistakeQueue(attempts).filter((h) => this.questionsByKey.has(h.key));
		const spots = weakSpots(attempts, (id) => this.wordsById.get(id)).filter(
			(s) => this.allQuestions.some(weakSpotFilter(s.id))
		);
		showReviewPanel({
			mistakes: queue.length,
			leeches: queue.filter((h) => h.leech).length,
			spots: spots.slice(0, 8),
			onStartMistakes: () =>
				this.startSession(
					new DrillSession(
						pickQuestions([], { priority: queue.map((h) => this.questionsByKey.get(h.key)) }),
						{ kind: "mistakes" }
					)
				),
			onStartSpot: (id) => this.startSession(this.weakSpotSession(id, attempts)),
			onClose: () => this.refocusInput(),
		});
	}

	// A drill on one weak spot: the learner's own misses of that kind first (up to half), then
	// more of the same kind within their settings, then from the whole dictionary if needed.
	weakSpotSession(id, attempts) {
		const own = [];
		const seen = new Set();
		for (let i = attempts.length - 1; i >= 0 && own.length < SESSION_SIZE / 2; i--) {
			const a = attempts[i];
			if (a.correct || seen.has(a.key)) continue;
			const question = this.questionsByKey.get(a.key);
			const entry = this.wordsById.get(parseItemKey(a.key).wordId);
			if (question && entry && weakSpotId(a, entry) === id) {
				own.push(question);
				seen.add(a.key);
			}
		}
		const filter = weakSpotFilter(id);
		let questions = pickQuestions(this.state.currentWordList.filter(filter), { priority: own });
		if (questions.length < SESSION_SIZE) {
			questions = pickQuestions(this.allQuestions.filter(filter), { priority: questions });
		}
		return new DrillSession(questions, { kind: "weak-spot", spotId: id });
	}

	startSession(session) {
		if (!session.total) return;
		this.session = session;
		updateSessionBanner(session);
		this.state.loadWordOnReset = true;
		this.loadMainView();
	}

	// Ends the session (finished, or the End button) and shows how it went
	endSession() {
		const session = this.session;
		if (!session) return;
		this.session = null;
		updateSessionBanner(null);
		if (session.answered) {
			showSessionSummary(session, {
				onAgain: (missed) => this.startSession(new DrillSession(missed, { kind: session.kind, spotId: session.spotId })),
				onClose: () => this.refocusInput(),
			});
		} else {
			this.refocusInput();
		}
		// A session question still waiting for an answer gives way to a regular one
		if (this.state.activeScreen === SCREENS.question && session.current) this.loadNextWord();
	}

	refocusInput() {
		if (this.state.activeScreen !== SCREENS.settings && !isTouch) document.getElementById("main-text-input").focus();
	}

	// Asks the scheduler for the next question among those the settings allow (or the running
	// session for its next one), and shows it
	loadNextWord() {
		if (this.session) {
			const item = this.session.next();
			if (item) {
				this.state.currentWord = showWord(item);
				this.state.shownAt = performance.now();
				this.state.lastPick = null;
				document.getElementById("srs-status").textContent = "";
				updateSessionBanner(this.session);
				eventBus.emit("question:shown", { word: item, reason: "session", counts: null });
				return;
			}
			this.endSession();
		}
		const { item, reason, counts } = pickNext(this.state.currentWordList, (key) => this.progress.get(key), {
			now: Date.now(),
			recent: this.state.recentKeys,
			lastGroupKey: this.state.lastGroupKey,
		});
		this.state.currentWord = showWord(item);
		this.state.shownAt = performance.now();
		this.state.lastPick = { reason, counts };
		updateSrsStatus(reason, counts);
		eventBus.emit("question:shown", { word: item, reason, counts });
	}
}

initApp();

// Keeping the top container hidden at the beginning prevents 1 frame of malformed UI being shown
toggleDisplayNone(document.getElementById("toppest-container"), false);
if (!isTouch && !isModalOpen()) {
	document.getElementById("main-text-input").focus();
}
