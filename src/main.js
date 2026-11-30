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
import { getForm } from "./modules/forms.js";
import { furiganaHtml } from "./modules/words.js";

const isTouch = "ontouchstart" in window || navigator.msMaxTouchPoints > 0;
document.getElementById("press-any-key-text").textContent = isTouch
	? "Tap or press Enter to continue"
	: "Press Enter/Return to continue";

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
});

function conjugationInquiryFormatting(conjugation) {
	let newString = "";

	function createInquiryText(text, emoji) {
		return `<div class="conjugation-inquiry"><div class="inquiry-emoji">${emoji}</div><div class="inquiry-text">${text}</div></div> `;
	}

	// How each form is labelled comes from the form registry (data/forms.json)
	const form = getForm(conjugation.type);
	if (form?.display === "chip") {
		newString += createInquiryText(form.label, form.emoji);
	} else if (form?.display === "text") {
		newString += form.label;
	}

	// This used to also add "Affirmative" text when affirmative was true, but it was a little redundant.
	// Now it only adds "Negative" text when affirmative is false.
	if (conjugation.affirmative === false) {
		newString += createInquiryText("Negative", "🚫");
	}

	if (conjugation.polite === true) {
		newString += createInquiryText("Polite", "👔");
	} else if (conjugation.polite === false) {
		newString += createInquiryText("Plain", "👪");
	}

	return newString;
}

function changeVerbBoxFontColor(color) {
	let ps = document.getElementById("verb-box").getElementsByTagName("p");
	for (let p of Array.from(ps)) {
		p.style.color = color;
	}
}

function loadNewWord(wordList) {
	let word = pickRandomWord(wordList);
	updateCurrentWord(word);
	changeVerbBoxFontColor("rgb(232, 232, 232)");
	return word;
}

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

class Word {
	// conjugation is Conjugation class object
	constructor(wordJSON, conjugation) {
		this.wordJSON = wordJSON;
		this.conjugation = conjugation;

		// Probability is updated directly by external functions
		this.probability = 0;
		// wasRecentlyIncorrect is used when calculating probability
		this.wasRecentlyIncorrect = false;
	}
}

class WordRecentlySeen {
	constructor(word, wasCorrect) {
		this.word = word;
		this.wasCorrect = wasCorrect;
	}
}

function findMinProb(currentWords) {
	let min = 2;
	for (let i = 0; i < currentWords.length; i++) {
		min =
			currentWords[i].probability < min && currentWords[i].probability != 0
				? currentWords[i].probability
				: min;
	}
	return min;
}

function findMaxProb(currentWords) {
	let max = 0;
	for (let i = 0; i < currentWords.length; i++) {
		max =
			currentWords[i].probability > max ? currentWords[i].probability : max;
	}
	return max;
}

function normalizeProbabilities(currentWords) {
	let totalProbability = 0;
	// get total of probabilities
	for (let i = 0; i < currentWords.length; i++) {
		totalProbability += currentWords[i].probability;
	}

	// normalize
	for (let i = 0; i < currentWords.length; i++) {
		currentWords[i].probability /= totalProbability;
	}
}

function setAllProbabilitiesToValue(currentWords, value) {
	for (let i = 0; i < currentWords.length; i++) {
		currentWords[i].probability = value;
	}
}

// Sets all of the probabilities to the same normalized value
function equalizeProbabilities(currentWords) {
	setAllProbabilitiesToValue(currentWords, 1);

	// Now that all of the probabilities are equal,
	// normalize them so together they all add up to 1.
	normalizeProbabilities(currentWords);
}

function updateProbabilites(
	currentWords,
	wordsRecentlySeenQueue,
	currentWord,
	currentWordWasCorrect
) {
	const roundsToWait = 2;

	// If the number of current verb + adjective conjugations is less than roundsToWait + 1,
	// the pool of conjugations is too small for our wordsRecentlySeenQueue to work.
	if (currentWords.length < roundsToWait + 1) {
		// Set all probabilities except the current word to be equal to avoid getting the same question twice
		setAllProbabilitiesToValue(currentWords, 1);
		currentWord.probability = 0;
		normalizeProbabilities(currentWords);
		return;
	}

	// Lower probability of running into words in the same group
	if (currentWord.wordJSON.group) {
		const currentConjugation = currentWord.conjugation;
		const group = currentWord.wordJSON.group;

		currentWords
			.filter((word) => {
				const conjugation = word.conjugation;
				// Only alter probabilities of the exact same conjugation for other words in the group
				return (
					word.wordJSON.group === group &&
					word !== currentWord &&
					conjugation.type === currentConjugation.type &&
					conjugation.affirmative === currentConjugation.affirmative &&
					conjugation.polite === currentConjugation.polite
				);
			})
			.forEach((word) => {
				// Have to be careful with lowering this too much, because it can affect findMinProb for other conjugations.
				// Also, lowering it by a lot will make all of these words appear in a cluster after all the other words have been seen.
				// Note that this is happening whether currentWordWasCorrect is true or false,
				// so if someone got currentWord wrong many times it would tank the probabilities in this forEach over time.
				word.probability /= 3;
			});
	}

	// We wait "roundsToWait" rounds to set the probability of questions.
	// This allows us to have a few rounds immediately after a question where it's guaranteed to not appear again,
	// followed by the ability to set a high probability for the question to show up immediately after that waiting period (if the answer was incorrect).
	if (wordsRecentlySeenQueue.length >= roundsToWait) {
		let dequeuedWord = wordsRecentlySeenQueue.shift();
		// Using findMinProb isn't a good solution because if you get one correct it's going to shrink the min prob a lot and affect future questions you get right or wrong.
		// In the future there should probably be a static probability given to corrects, incorrects, and unseens, where that probability slowly grows the longer the word hasn't been seen.
		let currentMinProb = findMinProb(currentWords);
		const correctProbModifier = 0.5;
		const incorrectProbModifier = 0.85;

		let newProbability;

		if (dequeuedWord.wasCorrect && !dequeuedWord.word.wasRecentlyIncorrect) {
			newProbability = currentMinProb * correctProbModifier;
		} else if (
			dequeuedWord.wasCorrect &&
			dequeuedWord.word.wasRecentlyIncorrect
		) {
			newProbability = currentMinProb * incorrectProbModifier;
			dequeuedWord.word.wasRecentlyIncorrect = false;
		} else if (!dequeuedWord.wasCorrect) {
			// Set to an arbitrary high number to (nearly) guarantee this question is asked next.
			newProbability = 10;
		}

		dequeuedWord.word.probability = newProbability;
	}

	// Keep track of misses so when the user finally gets it right,
	// we can still give it a higher probability of appearing again than
	// questions they got right on the first try.
	if (!currentWordWasCorrect) {
		currentWord.wasRecentlyIncorrect = true;
	}

	wordsRecentlySeenQueue.push(
		new WordRecentlySeen(currentWord, currentWordWasCorrect)
	);
	// Make sure the user will not see the current question until at least "roundsToWait" number of rounds
	currentWord.probability = 0;

	normalizeProbabilities(currentWords);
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

function pickRandomWord(wordList) {
	let random = Math.random();

	try {
		for (let i = 0; i < wordList.length; i++) {
			if (random < wordList[i].probability) {
				return wordList[i];
			}
			random -= wordList[i].probability;
		}
		throw "no random word chosen";
	} catch (err) {
		console.error(err);
		return wordList[0];
	}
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

function updateStatusBoxes(word, entryText) {
	let statusBox = document.getElementById("status-box");
	toggleDisplayNone(statusBox, false);

	if (word.conjugation.validAnswers.some((e) => e == entryText)) {
		statusBox.style.background = "green";
		const subConjugationForm = getSubConjugationForm(word, entryText);
		document.getElementById("status-text").innerHTML = `Correct${
			subConjugationForm != null
				? '<span class="sub-conjugation-indicator">(' +
				  subConjugationForm +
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

		statusBox.style.background = "rgb(218, 5, 5)";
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

		if (this.state.currentStreak0OnReset) {
			document.getElementById("current-streak-text").textContent = "0";
			this.state.currentStreak0OnReset = false;
		}

		if (this.state.loadWordOnReset) {
			this.state.currentWord = loadNewWord(this.state.currentWordList);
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
		// otherwise would pop the keyboard up unasked
		if (!isTouch) {
			mainInput.focus();
		}

		eventBus.emit("screen:changed", { screen: "question" });
	}

	// Handle generic keydown events that aren't targeting a specific element
	onKeyDown(e) {
		let keyCode = e.keyCode ? e.keyCode : e.which;
		if (
			this.state.activeScreen === SCREENS.results &&
			keyCode == "13" &&
			document.activeElement.id !== "options-button"
		) {
			this.loadMainView();
		}
	}

	// Handle generic touchend events that aren't targeting a specific element
	onTouchEnd(e) {
		if (
			this.state.activeScreen === SCREENS.results &&
			e.target != document.getElementById("options-button")
		) {
			this.loadMainView();
		}
	}

	inputKeyPress(e) {
		let keyCode = e.keyCode ? e.keyCode : e.which;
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
			updateStatusBoxes(this.state.currentWord, inputValue);
			// If the furigana or translation were made transparent during the question, make them visible now
			showFurigana(this.state.settings.furigana, false);
			showTranslation(this.state.settings.translation, false);

			// update probabilities before next word is chosen so don't choose same word
			const inputWasCorrect =
				this.state.currentWord.conjugation.validAnswers.some(
					(e) => e == inputValue
				);

			eventBus.emit("answer:submitted", {
				word: this.state.currentWord,
				userInput: inputValue,
				isCorrect: inputWasCorrect,
			});

			updateProbabilites(
				this.state.currentWordList,
				this.state.wordsRecentlySeenQueue,
				this.state.currentWord,
				inputWasCorrect
			);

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
		toggleDisplayNone(document.getElementById("donation-section"), false);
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

			// Note that the wordsRecentlySeenQueue is not cleared.
			// This is intentional, so if the new word list happens to include the words you recently missed,
			// they still have the chance of appearing again in a couple of rounds to retry.
			// If currentWordList doesn't contain those words in the queue, they won't be chosen anyways so the queue probability logic silenty fails.
		} else {
			// If none of the conjugation settings were changed, don't reload the word list or reset the probabilities
			applyNonConjugationSettings(this.state.settings);
		}

		document.getElementById("max-streak-text").textContent =
			this.state.maxScoreObjects[this.state.maxScoreIndex].score;

		toggleDisplayNone(document.getElementById("main-view"), false);
		toggleDisplayNone(document.getElementById("options-view"), true);
		toggleDisplayNone(document.getElementById("donation-section"), true);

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

		this.applySettingsUpdateWordList();
		this.state.currentWord = loadNewWord(this.state.currentWordList);
		this.state.wordsRecentlySeenQueue = [];

		this.state.currentStreak0OnReset = false;
		this.state.loadWordOnReset = false;

		document.getElementById("max-streak-text").textContent =
			this.state.maxScoreObjects[this.state.maxScoreIndex].score;

		this.loadMainView();
	}

	applySettingsUpdateWordList() {
		const filteredWords = applyAllSettingsFilterWords(
			this.state.settings,
			this.state.completeWordList
		);
		equalizeProbabilities(filteredWords);
		this.state.currentWordList = filteredWords;
	}
}

initApp();

// Keeping the top container hidden at the beginning prevents 1 frame of malformed UI being shown
toggleDisplayNone(document.getElementById("toppest-container"), false);
if (!isTouch) {
	document.getElementById("main-text-input").focus();
}
