// src/plugins/audioPlugin.js
import "./audioPlugin.css";
import { t, applyStaticText } from "../modules/i18n.js";
import { VoicePlayer, VOICES, SYSTEM_VOICE, validVoiceId, voiceBaseUrl } from "./voicePack.js";

const AUDIO_PREF_KEY = "jconj_audio_enabled";
const VOICE_PREF_KEY = "jconj_voice";

function readPref(key) {
	try {
		return localStorage.getItem(key);
	} catch {
		return null;
	}
}

function writePref(key, value) {
	try {
		localStorage.setItem(key, value);
	} catch {
		/* private browsing: the choice just isn't remembered */
	}
}

function escapeHtml(text) {
	return String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

export class AudioPlugin {
	constructor() {
		this.name = "AudioPlugin";
		this.isEnabled = readPref(AUDIO_PREF_KEY) !== "false";
		this.voiceId = validVoiceId(readPref(VOICE_PREF_KEY));
		this.audioCtx = null;
		this.canPlayOpus = null; // checked once, on first use
		this.player = new VoicePlayer({
			createAudio: (url) => {
				const audio = new Audio();
				audio.preload = "auto";
				audio.src = url;
				return audio;
			},
			speak: (text) => this.speakJapanese(text),
			cancelSpeech: () => {
				if ("speechSynthesis" in window) window.speechSynthesis.cancel();
			},
			environment: () => ({
				baseUrl: voiceBaseUrl(),
				canPlayOpus: this.opusSupported(),
				online: navigator.onLine !== false,
				hasCrypto: !!globalThis.crypto?.subtle,
			}),
		});
	}

	install(eventBus) {
		// Listen for answer submissions
		eventBus.on("answer:submitted", ({ word, isCorrect }) => {
			if (!this.isEnabled) return;

			// 1. Play sound effect chime
			this.playSoundEffect(isCorrect);

			// 2. Read the answer: the chosen voice pack's clip, or the system voice
			if (word?.wordJSON && word?.conjugation) {
				this.player.play(this.voiceId, word.wordJSON, word.conjugation).catch((err) => {
					// A bug: report it (the browser tests fail on console errors) and still read
					// the answer the way the plugin did before voice packs.
					console.error("[voice] couldn't read the answer:", err);
					const answer = word.conjugation.validAnswers?.[0];
					if (answer) this.speakJapanese(answer);
				});
			}
		});

		// Keep the button's label in the interface language
		eventBus.on("lang:changed", () => {
			const btn = document.getElementById("audio-toggle-btn");
			if (btn) this.updateButtonLabel(btn);
		});

		// Inject UI toggle into #plugin-dock, and the voice choice into the options
		eventBus.on("app:init", () => {
			this.injectToggleButton();
			this.injectVoiceSettings();
		});
	}

	/** Whether this browser can play Ogg Opus clips (Safari may not). */
	opusSupported() {
		if (this.canPlayOpus === null) {
			try {
				this.canPlayOpus = new Audio().canPlayType('audio/ogg; codecs="opus"') !== "";
			} catch {
				this.canPlayOpus = false;
			}
		}
		return this.canPlayOpus;
	}

	/**
	 * Lazy-initialize Web Audio Context on first user interaction
	 * to comply with browser autoplay policies.
	 */
	getAudioContext() {
		if (!this.audioCtx) {
			const AudioContext = window.AudioContext || window.webkitAudioContext;
			this.audioCtx = new AudioContext();
		}
		if (this.audioCtx.state === "suspended") {
			this.audioCtx.resume();
		}
		return this.audioCtx;
	}

	/**
	 * Synthesizes instant sound effects using Web Audio API oscillators.
	 */
	playSoundEffect(isCorrect) {
		try {
			const ctx = this.getAudioContext();
			const osc = ctx.createOscillator();
			const gain = ctx.createGain();

			osc.connect(gain);
			gain.connect(ctx.destination);

			const now = ctx.currentTime;

			if (isCorrect) {
				// High two-tone arpeggio (E5 -> A5) for correct answers
                osc.type = "sine";
				osc.frequency.setValueAtTime(659.25, now); // E5 (659Hz)
				osc.frequency.setValueAtTime(880.00, now + 0.12); // A5 (880Hz)

				gain.gain.setValueAtTime(0.2, now);
				gain.gain.linearRampToValueAtTime(0.01, now + 0.4);

				osc.start(now);
				osc.stop(now + 0.4);
			} else {
				// Low double buzz for incorrect answers
				osc.type = "sawtooth";
				osc.frequency.setValueAtTime(150, now);
				gain.gain.setValueAtTime(0.1, now);
				gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);

				osc.start(now);
				osc.stop(now + 0.25);
			}
		} catch (e) {
			console.warn("Audio Context playback failed:", e);
		}
	}

	/**
	 * Uses Web Speech API (SpeechSynthesis) to pronounce Japanese text.
	 */
	speakJapanese(text) {
		if (!("speechSynthesis" in window)) return;

		// Cancel any speech currently playing
		window.speechSynthesis.cancel();

		// Clean HTML tags if present
		const cleanText = text.replace(/<[^>]*>/g, "");

		const utterance = new SpeechSynthesisUtterance(cleanText);
		utterance.lang = "ja-JP";
		utterance.rate = 0.95; // Slightly deliberate pace for learning clarity

		// Select a Japanese voice if available
		const voices = window.speechSynthesis.getVoices();
		const jaVoice = voices.find((v) => v.lang.includes("ja"));
		if (jaVoice) {
			utterance.voice = jaVoice;
		}

		window.speechSynthesis.speak(utterance);
	}

	injectToggleButton() {
		if (document.getElementById("audio-toggle-btn")) return;

		const dock = document.getElementById("plugin-dock");
		if (!dock) return;

		const btn = document.createElement("button");
		btn.id = "audio-toggle-btn";
		btn.type = "button";
		btn.className = "tb-btn";

		this.updateButtonLabel(btn);

		btn.addEventListener("click", (e) => {
			e.stopPropagation();
			this.isEnabled = !this.isEnabled;
			writePref(AUDIO_PREF_KEY, this.isEnabled);
			this.updateButtonLabel(btn);

			if (!this.isEnabled) this.player.stop();
		});

		dock.appendChild(btn);
	}

	/**
	 * The voice choice in the options view, after the JLPT settings: the voice packs and the
	 * system voice, with the credits their licences ask for. It's saved as soon as it changes,
	 * separately from the drill settings.
	 */
	injectVoiceSettings() {
		if (document.getElementById("voice-settings")) return;
		const form = document.getElementById("options-form");
		if (!form) return;

		const options = [
			...VOICES.map((v) => ({ value: v.id, ja: v.labelJa, en: v.labelEn })),
			{ value: SYSTEM_VOICE, ja: "端末の音声", en: "Your device's voice" },
		];
		const section = document.createElement("div");
		section.id = "voice-settings";
		section.innerHTML = `
			<hr>
			<h3 data-ja="読み上げの声" data-en="Voice">Voice</h3>
			<p class="options-note" data-ja="回答後に答えを読み上げる声。録音を再生できないとき（オフラインや、Ogg Opus に対応していないブラウザ）は端末の音声で読み上げます。" data-en="The voice that reads each answer aloud. When a recording can't be played (offline, or in a browser without Ogg Opus), your device's voice reads it instead.">The voice that reads each answer aloud.</p>
			<div class="options-indent option-row">
				<label for="voice-select"><span data-ja="声：" data-en="Voice:">Voice:</span></label>
				<select id="voice-select">
					${options.map((o) => `<option value="${escapeHtml(o.value)}" data-ja="${escapeHtml(o.ja)}" data-en="${escapeHtml(o.en)}">${escapeHtml(o.en)}</option>`).join("")}
				</select>
			</div>
			<p class="options-note voice-credits">
				${VOICES.map((v) => `<a href="${escapeHtml(v.creditUrl)}" target="_blank" rel="noopener">${escapeHtml(v.credit)}</a>`).join("<br>")}
			</p>`;

		const jlpt = document.getElementById("jlpt-settings");
		if (jlpt) jlpt.after(section);
		else form.appendChild(section);
		applyStaticText(section);

		const select = section.querySelector("#voice-select");
		select.value = this.voiceId;
		select.addEventListener("change", () => {
			this.voiceId = validVoiceId(select.value);
			writePref(VOICE_PREF_KEY, this.voiceId);
			this.player.stop();
		});
	}

	updateButtonLabel(btn) {
		// A toggle button: the label says what it controls, aria-pressed says whether it's on
		btn.textContent = this.isEnabled ? t("🔊 音声オン", "🔊 Sound on") : t("🔇 音声オフ", "🔇 Sound off");
		btn.title = t("回答後にチャイムを鳴らし、答えを読み上げます", "Play a chime and read the answer aloud after each question");
		btn.setAttribute("aria-pressed", String(this.isEnabled));
		btn.classList.toggle("muted", !this.isEnabled);
	}
}
