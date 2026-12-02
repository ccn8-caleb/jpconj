// Voice packs for the audio plugin: plays the pre-recorded clip of an answer, or falls back
// to the system voice (Web Speech) when it can't. See docs/decisions/001-host-voice-packs-on-cloudflare-r2.md.
//
// Clips live at <base URL>/<voice>/<pack>/<clip id>.ogg (Opus). The base URL comes from the
// build's VITE_VOICE_BASE_URL (.env); the voices and their pack numbers from data/voices.json.
// Kept free of DOM access (Audio, speech and timers are passed in) so it can be tested directly.
import voices from "../data/voices.json" with { type: "json" };
import { clipAnswers, clipId } from "../modules/voiceClips.js";

export const VOICES = Object.freeze(voices.map((v) => Object.freeze({ ...v })));
export const SYSTEM_VOICE = "system";
export const DEFAULT_VOICE = "tsumugi";
// How long a clip may take to start before the system voice reads the answer instead
export const START_TIMEOUT_MS = 1500;

/** The voice pack with this id, or null (the system voice isn't a pack). */
export function getVoice(id) {
	return VOICES.find((v) => v.id === id) ?? null;
}

/** A stored voice choice, or the default when it's missing or no longer offered. */
export function validVoiceId(id) {
	return id === SYSTEM_VOICE || getVoice(id) ? id : DEFAULT_VOICE;
}

/** Base URL of the voice packs, without a trailing slash; "" when the build has none. */
export function voiceBaseUrl() {
	return (import.meta.env?.VITE_VOICE_BASE_URL ?? "").replace(/\/+$/, "");
}

export function clipUrl(baseUrl, voice, id) {
	return `${baseUrl}/${voice.id}/${voice.pack}/${id}.ogg`;
}

/** Why a clip can't be tried, so the system voice must read the answer; null when it can. */
export function fallbackReason(voiceId, { baseUrl, canPlayOpus, online, hasCrypto }) {
	if (!getVoice(voiceId)) return `unknown voice "${voiceId}"`;
	if (!baseUrl) return "no voice pack URL in this build";
	if (!canPlayOpus) return "this browser can't play Ogg Opus";
	if (!online) return "offline";
	if (!hasCrypto) return "no Web Crypto here (the page isn't a secure context)";
	return null;
}

export class VoicePlayer {
	/**
	 * @param {object} deps
	 * @param {(url: string) => HTMLAudioElement} deps.createAudio
	 * @param {(text: string) => void} deps.speak        the system voice
	 * @param {() => void} [deps.cancelSpeech]
	 * @param {() => {baseUrl: string, canPlayOpus: boolean, online: boolean, hasCrypto: boolean}} deps.environment
	 * @param {(message: string) => void} [deps.log]     where expected fallbacks are reported
	 * @param {(message: string, err: unknown) => void} [deps.report]  where bugs are reported
	 */
	constructor({ createAudio, speak, cancelSpeech = () => {}, environment, log = (m) => console.info(m),
		report = (m, err) => console.error(m, err),
		// Wrapped, not stored as is: a browser's setTimeout throws "Illegal invocation" when it's
		// called as a method of another object (this.setTimer(...)).
		setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = (id) => clearTimeout(id),
		startTimeoutMs = START_TIMEOUT_MS }) {
		Object.assign(this, { createAudio, speak, cancelSpeech, environment, log, report, setTimer, clearTimer, startTimeoutMs });
		this.current = null; // { cancel() } for the answer being read
	}

	/** Stops whatever is being read. */
	stop() {
		this.current?.cancel();
		this.current = null;
		this.cancelSpeech();
	}

	/**
	 * Reads an answer aloud. Resolves to "clip", "system", or "stopped" (a newer answer or
	 * stop() came first).
	 */
	async play(voiceId, entry, conjugation) {
		this.stop();
		let stopped = false;
		const session = { cancel: () => { stopped = true; } };
		this.current = session;

		const { kanji, kana } = clipAnswers(entry, conjugation);
		const system = (reason) => {
			if (stopped) return "stopped";
			if (reason) this.log(`[voice] system voice for ${kana}: ${reason}`);
			this.speak(kana);
			return "system";
		};

		if (voiceId === SYSTEM_VOICE) return system(null);
		try {
			return await this.playClip(voiceId, kanji, kana, session, () => stopped, (v) => (stopped = v), system);
		} catch (err) {
			// A bug, not an expected fallback: say so loudly (the browser tests fail on
			// console errors), but still read the answer.
			this.report(`[voice] couldn't play the clip for ${kana}; using the system voice`, err);
			return system(null);
		}
	}

	async playClip(voiceId, kanji, kana, session, isStopped, setStopped, system) {
		const environment = this.environment();
		const reason = fallbackReason(voiceId, environment);
		if (reason) return system(reason);

		let id;
		try {
			id = await clipId(kanji, kana);
		} catch (err) {
			return system(`no clip id (${err?.message ?? err})`);
		}
		if (isStopped()) return "stopped";

		const audio = this.createAudio(clipUrl(environment.baseUrl, getVoice(voiceId), id));
		return await new Promise((resolve) => {
			let settled = false;
			const settle = (result) => {
				if (settled) return;
				settled = true;
				this.clearTimer(timer);
				resolve(result);
			};
			const abandon = (why) => {
				if (settled) return;
				audio.pause();
				audio.removeAttribute?.("src");
				settle(system(`clip ${voiceId}/${id} ${why}`));
			};
			session.cancel = () => {
				setStopped(true);
				audio.pause();
				settle("stopped");
			};
			const timer = this.setTimer(() => abandon(`didn't start within ${this.startTimeoutMs} ms`), this.startTimeoutMs);
			audio.addEventListener("playing", () => settle("clip"), { once: true });
			audio.addEventListener("error", () => abandon("failed to load"), { once: true });
			try {
				Promise.resolve(audio.play()).catch((err) => abandon(`couldn't play (${err?.name ?? err})`));
			} catch (err) {
				abandon(`couldn't play (${err?.name ?? err})`);
			}
		});
	}
}
