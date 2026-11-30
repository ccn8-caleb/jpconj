// The stats page: practice heatmap, trends, accuracy by form, kinds of mistakes, leeches, the
// review forecast and every question's record. Numbers come from modules/stats.js; this draws
// them (plain SVG and HTML, sized to the page, redrawn on resize and language change).
import { t, getLang, onLangChange } from "./modules/i18n.js";
import { toggleDisplayNone } from "./modules/utils.js";
import { isModalOpen } from "./modal.js";
import { FORMS, getForm, formLabel } from "./modules/forms.js";
import { variantName } from "./modules/diagnosisText.js";
import { parseItemKey, LEGACY_STATS_KEY } from "./modules/progress.js";
import { MAX_BOX, MINUTE, HOUR, DAY } from "./modules/scheduler.js";
import { wordTypeToDisplayText } from "./modules/index.js";
import {
	inRange,
	dailySeries,
	bucket,
	dayStreaks,
	summary,
	progressSummary,
	forecast,
	byForm,
	mistakeKinds,
	leeches,
	heatmapWeeks,
	heatLevels,
	startOfDay,
} from "./modules/stats.js";

export const RANGES = [
	{ id: "7", days: 7, ja: "7日", en: "7 days" },
	{ id: "30", days: 30, ja: "30日", en: "30 days" },
	{ id: "90", days: 90, ja: "90日", en: "90 days" },
	{ id: "all", days: null, ja: "全期間", en: "All time" },
];
const RANGE_KEY = "jconj_stats_range";
const HEATMAP_WEEKS = 26;

export const KIND_LABELS = {
	"sound-change": { ja: "音便（て形・た形）", en: "て/た sound change" },
	"vowel-row": { ja: "五段の段", en: "Godan vowel row" },
	"verb-class": { ja: "動詞の種類", en: "Verb class" },
	"adjective-type": { ja: "い形容詞・な形容詞", en: "い/な adjective rules" },
	form: { ja: "別の活用形", en: "Another form" },
	variant: { ja: "丁寧さ・肯定否定", en: "Politeness or polarity" },
	unchanged: { ja: "辞書形のまま", en: "Left in dictionary form" },
	katakana: { ja: "カタカナ", en: "Typed in katakana" },
	typo: { ja: "打ち間違い", en: "Typo" },
	unknown: { ja: "その他", en: "Other" },
};

const esc = (text) =>
	String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const locale = () => (getLang() === "ja" ? "ja-JP" : "en-US");
const fmtDate = (ts, opts = { month: "short", day: "numeric" }) => new Date(ts).toLocaleDateString(locale(), opts);
const fmtNum = (n) => n.toLocaleString(locale());
const pct = (x) => (x == null ? "–" : `${Math.round(x * 100)}%`);
const plural = (n, one, many) => `${fmtNum(n)} ${n === 1 ? one : many}`;
const answersText = (n) => t(`${fmtNum(n)}問`, plural(n, "answer", "answers"));

function questionLabel(key) {
	const { wordId, formId, affirmative, polite } = parseItemKey(key);
	const form = getForm(formId);
	const variant = variantName({ affirmative, polite });
	return {
		word: wordId.replace(/\(.*\)$/, ""),
		form: `${form ? formLabel(form) : formId}${variant ? t(`（${variant}）`, ` (${variant})`) : ""}`,
	};
}

/** "now", "in 5 min", "in 3 h", "in 2 d" */
function describeDue(due, now = Date.now()) {
	if (due === undefined) return "–";
	const wait = due - now;
	if (wait <= 0) return t("今", "now");
	if (wait < HOUR) return t(`${Math.ceil(wait / MINUTE)}分後`, `in ${Math.ceil(wait / MINUTE)} min`);
	if (wait < DAY) return t(`${Math.round(wait / HOUR)}時間後`, `in ${Math.round(wait / HOUR)} h`);
	return t(`${Math.round(wait / DAY)}日後`, `in ${Math.round(wait / DAY)} d`);
}

// --------------------------------------------------------------------------- charts

/** Clean y-axis maximum and ticks for counts. */
function niceTicks(max) {
	if (max <= 0) return { top: 4, ticks: [0, 2, 4] };
	const raw = max / 3;
	const mag = 10 ** Math.floor(Math.log10(raw));
	// Counts: whole-number steps only
	const step = Math.max(1, [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw));
	const top = Math.ceil(max / step) * step;
	const ticks = [];
	for (let v = 0; v <= top + 1e-9; v += step) ticks.push(Math.round(v));
	return { top, ticks };
}

/** Column chart: [{ value, label (axis, may be ""), tip }] */
function columnChart(points, { width, height = 150, ariaLabel }) {
	const pad = { top: 10, right: 6, bottom: 22, left: 34 };
	const plotW = width - pad.left - pad.right;
	const plotH = height - pad.top - pad.bottom;
	const { top, ticks } = niceTicks(Math.max(...points.map((p) => p.value)));
	const slot = plotW / points.length;
	const barW = Math.min(24, Math.max(2, slot - 2));
	const y = (v) => pad.top + plotH - (v / top) * plotH;
	const grid = ticks
		.map(
			(v) =>
				`<line class="viz-grid${v === 0 ? " viz-base" : ""}" x1="${pad.left}" x2="${width - pad.right}" y1="${y(v)}" y2="${y(v)}"/>` +
				`<text class="viz-tick" x="${pad.left - 6}" y="${y(v) + 4}" text-anchor="end">${fmtNum(v)}</text>`
		)
		.join("");
	const bars = points
		.map((p, i) => {
			const cx = pad.left + slot * i + slot / 2;
			const h = (p.value / top) * plotH;
			const r = Math.min(4, h, barW / 2);
			const x0 = cx - barW / 2;
			const yb = pad.top + plotH;
			// Rounded data end, square at the baseline
			const path =
				h > 0
					? `<path class="viz-bar" d="M${x0},${yb} V${yb - h + r} Q${x0},${yb - h} ${x0 + r},${yb - h} H${x0 + barW - r} Q${x0 + barW},${yb - h} ${x0 + barW},${yb - h + r} V${yb} Z"/>`
					: "";
			const anchor = i === points.length - 1 && points.length > 1 ? "end" : "middle";
			const label = p.label ? `<text class="viz-tick" x="${anchor === "end" ? pad.left + slot * (i + 1) : cx}" y="${height - 6}" text-anchor="${anchor}">${esc(p.label)}</text>` : "";
			return `<g class="viz-hit" data-tip="${esc(p.tip)}"><rect x="${pad.left + slot * i}" y="${pad.top}" width="${slot}" height="${plotH}" fill="transparent"/>${path}</g>${label}`;
		})
		.join("");
	return `<svg class="viz" width="${width}" height="${height}" role="img" aria-label="${esc(ariaLabel)}">${grid}${bars}</svg>`;
}

/** Accuracy line (0–100%) with a crosshair per point: [{ value (0–1 or null), label, tip }] */
function lineChart(points, { width, height = 150, ariaLabel }) {
	const pad = { top: 10, right: 10, bottom: 22, left: 40 };
	const plotW = width - pad.left - pad.right;
	const plotH = height - pad.top - pad.bottom;
	const slot = plotW / points.length;
	const x = (i) => pad.left + slot * i + slot / 2;
	const y = (v) => pad.top + plotH - v * plotH;
	const grid = [0, 0.5, 1]
		.map(
			(v) =>
				`<line class="viz-grid${v === 0 ? " viz-base" : ""}" x1="${pad.left}" x2="${width - pad.right}" y1="${y(v)}" y2="${y(v)}"/>` +
				`<text class="viz-tick" x="${pad.left - 6}" y="${y(v) + 4}" text-anchor="end">${v * 100}%</text>`
		)
		.join("");
	// Segments break over days without answers
	const segments = [];
	let current = [];
	points.forEach((p, i) => {
		if (p.value == null) {
			if (current.length) segments.push(current);
			current = [];
		} else current.push([x(i), y(p.value)]);
	});
	if (current.length) segments.push(current);
	const lines = segments
		.map((seg) =>
			seg.length > 1
				? `<polyline class="viz-line" points="${seg.map(([a, b]) => `${a},${b}`).join(" ")}"/>`
				: `<circle class="viz-dot" cx="${seg[0][0]}" cy="${seg[0][1]}" r="4"/>`
		)
		.join("");
	const hits = points
		.map((p, i) => {
			const anchor = i === points.length - 1 && points.length > 1 ? "end" : "middle";
			const label = p.label ? `<text class="viz-tick" x="${anchor === "end" ? width - pad.right : x(i)}" y="${height - 6}" text-anchor="${anchor}">${esc(p.label)}</text>` : "";
			const marker = p.value == null ? "" : `<circle class="viz-dot viz-hover-only" cx="${x(i)}" cy="${y(p.value)}" r="4"/>`;
			return `<g class="viz-hit" data-tip="${esc(p.tip)}"><rect x="${pad.left + slot * i}" y="${pad.top}" width="${slot}" height="${plotH}" fill="transparent"/><line class="viz-crosshair" x1="${x(i)}" x2="${x(i)}" y1="${pad.top}" y2="${pad.top + plotH}"/>${marker}</g>${label}`;
		})
		.join("");
	return `<svg class="viz" width="${width}" height="${height}" role="img" aria-label="${esc(ariaLabel)}">${grid}${lines}${hits}</svg>`;
}

function heatmap(grid, { width }) {
	const dayLabelW = 30;
	const monthH = 16;
	const weeks = grid.length;
	const gap = 2;
	const cell = Math.max(6, Math.min(14, Math.floor((width - dayLabelW) / weeks) - gap));
	const level = heatLevels(grid.flat().filter(Boolean).map((d) => d.answers));
	const svgW = dayLabelW + weeks * (cell + gap);
	const svgH = monthH + 7 * (cell + gap);
	let lastMonth = null;
	const months = grid
		.map((week, w) => {
			const first = week.find(Boolean);
			if (!first) return "";
			const m = new Date(first.start).getMonth();
			if (m === lastMonth) return "";
			lastMonth = m;
			if (w > weeks - 2) return "";
			return `<text class="viz-tick" x="${dayLabelW + w * (cell + gap)}" y="11">${esc(fmtDate(first.start, { month: "short" }))}</text>`;
		})
		.join("");
	const dayNames = [1, 3, 5]
		.map((d) => {
			const name = new Date(2026, 10, 1 + d).toLocaleDateString(locale(), { weekday: "short" });
			return `<text class="viz-tick" x="0" y="${monthH + d * (cell + gap) + cell - 2}">${esc(name)}</text>`;
		})
		.join("");
	const cells = grid
		.flatMap((week, w) =>
			week.map((d, i) => {
				if (!d) return "";
				const tip = `${fmtDate(d.start, { month: "short", day: "numeric", weekday: "short" })}: ${
					d.answers ? `${answersText(d.answers)} · ${pct(d.correct / d.answers)}` : t("練習なし", "no practice")
				}`;
				return `<rect class="heat heat-${level(d.answers)} viz-hit" data-tip="${esc(tip)}" x="${dayLabelW + w * (cell + gap)}" y="${monthH + i * (cell + gap)}" width="${cell}" height="${cell}" rx="2"/>`;
			})
		)
		.join("");
	const legend = [0, 1, 2, 3, 4].map((l) => `<span class="heat-key heat-${l}"></span>`).join("");
	return `<svg class="viz" width="${svgW}" height="${svgH}" role="img" aria-label="${esc(
		t(`過去${HEATMAP_WEEKS}週間の練習量`, `Answers per day over the last ${HEATMAP_WEEKS} weeks`)
	)}">${months}${dayNames}${cells}</svg>
	<div class="heat-legend">${t("少", "Less")} ${legend} ${t("多", "More")}</div>`;
}

/** A collapsible table view of a chart's values. */
function tableView(headers, rows) {
	return `<details class="chart-table"><summary>${t("表で見る", "Show as table")}</summary>
		<table class="stats-table"><thead><tr>${headers.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead>
		<tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></details>`;
}

// --------------------------------------------------------------------------- page

export class StatsPage {
	/**
	 * @param {Object} deps
	 * @param {() => Promise<Object[]>} deps.attempts every logged attempt
	 * @param {import("./modules/progress.js").ProgressStore} deps.progress
	 * @param {(id: string) => Object|undefined} deps.lookup dictionary entry by word id
	 * @param {(keys: string[]) => void} deps.reviewKeys starts a review session of these questions
	 * @param {() => Promise<void>} deps.resetAll forgets all progress and history
	 * @param {() => void} deps.onClose
	 */
	constructor(deps) {
		this.deps = deps;
		this.view = document.getElementById("stats-view");
		this.body = document.getElementById("stats-body");
		this.tip = document.getElementById("stats-tip");
		this.open = false;
		try {
			this.range = RANGES.find((r) => r.id === localStorage.getItem(RANGE_KEY))?.id ?? "30";
		} catch {
			this.range = "30";
		}
		document.getElementById("stats-back-button").addEventListener("click", () => this.hide());
		document.addEventListener("keydown", (e) => {
			if (e.key === "Escape" && this.open && !isModalOpen()) this.hide();
		});
		this.body.addEventListener("click", (e) => this.onClick(e));
		this.body.addEventListener("pointerover", (e) => this.showTip(e));
		this.body.addEventListener("pointermove", (e) => this.moveTip(e));
		this.body.addEventListener("pointerout", (e) => {
			if (!e.relatedTarget?.closest?.(".viz-hit")) this.hideTip();
		});
		let resizeTimer;
		window.addEventListener("resize", () => {
			clearTimeout(resizeTimer);
			resizeTimer = setTimeout(() => this.open && this.render(), 150);
		});
		onLangChange(() => this.open && this.render());
	}

	async show() {
		this.open = true;
		this.attempts = await this.deps.attempts();
		toggleDisplayNone(this.view, false);
		await this.render();
		document.getElementById("stats-back-button").focus();
	}

	hide() {
		if (!this.open) return;
		this.open = false;
		this.hideTip();
		toggleDisplayNone(this.view, true);
		this.deps.onClose();
	}

	async refresh() {
		this.attempts = await this.deps.attempts();
		await this.render();
	}

	onClick(e) {
		const range = e.target.closest("[data-range]");
		if (range) {
			this.range = range.dataset.range;
			try {
				localStorage.setItem(RANGE_KEY, this.range);
			} catch {
				/* not remembered */
			}
			this.render();
			return;
		}
		if (e.target.closest("#stats-review-leeches")) {
			const keys = this.leechKeys ?? [];
			this.hide();
			this.deps.reviewKeys(keys);
			return;
		}
		if (e.target.closest("#stats-export-csv")) this.exportCsv();
		if (e.target.closest("#stats-reset")) {
			if (
				confirm(
					t(
						"すべての進捗と回答履歴を削除しますか？元に戻せません。",
						"Delete all progress and answer history? This can't be undone."
					)
				)
			) {
				this.deps.resetAll().then(() => this.refresh());
			}
		}
	}

	showTip(e) {
		const hit = e.target.closest?.(".viz-hit");
		if (!hit) return;
		this.tip.textContent = hit.dataset.tip;
		toggleDisplayNone(this.tip, false);
		this.moveTip(e);
	}

	moveTip(e) {
		if (this.tip.classList.contains("display-none")) return;
		const { innerWidth } = window;
		const w = this.tip.offsetWidth;
		const x = Math.min(Math.max(8, e.clientX - w / 2), innerWidth - w - 8);
		this.tip.style.left = `${x}px`;
		this.tip.style.top = `${e.clientY - this.tip.offsetHeight - 12}px`;
	}

	hideTip() {
		toggleDisplayNone(this.tip, true);
	}

	async render() {
		const now = Date.now();
		const all = this.attempts ?? [];
		const entries = this.deps.progress.entries();
		const range = RANGES.find((r) => r.id === this.range) ?? RANGES[1];
		const scoped = inRange(all, range.days, now);
		// Inside a section's padding and border (see .stats-section)
		const width = Math.max(240, this.body.clientWidth - 30);

		const streaks = dayStreaks(all, now);
		const state = progressSummary(entries, now);
		const today = summary(inRange(all, 1, now));
		const s = summary(scoped);

		const tile = (label, value, sub = "") =>
			`<div class="stat-tile"><p class="stat-label">${label}</p><p class="stat-value">${value}</p>${sub ? `<p class="stat-sub">${sub}</p>` : ""}</div>`;

		// Trend: daily for up to 30 days, weekly beyond
		const firstAt = all.length ? Math.min(...all.map((a) => a.at)) : now;
		const spanDays = range.days ?? Math.max(7, Math.round((startOfDay(now) - startOfDay(firstAt)) / DAY) + 1);
		const daily = dailySeries(all, spanDays, now);
		const weekly = spanDays > 31;
		const buckets = weekly ? bucket(daily, 7) : daily.map((d) => ({ ...d, end: d.start }));
		const every = Math.ceil(buckets.length / Math.max(4, Math.floor(width / 70)));
		const periodName = (b) =>
			weekly ? `${fmtDate(b.start)} – ${fmtDate(b.end)}` : fmtDate(b.start, { month: "short", day: "numeric", weekday: "short" });
		const axisLabel = (b, i) => ((buckets.length - 1 - i) % every === 0 ? fmtDate(b.start) : "");
		const accuracyPoints = buckets.map((b, i) => ({
			value: b.answers ? b.correct / b.answers : null,
			label: axisLabel(b, i),
			tip: `${periodName(b)}: ${b.answers ? `${pct(b.correct / b.answers)} (${fmtNum(b.correct)}/${fmtNum(b.answers)})` : t("練習なし", "no practice")}`,
		}));
		const answerPoints = buckets.map((b, i) => ({
			value: b.answers,
			label: axisLabel(b, i),
			tip: `${periodName(b)}: ${answersText(b.answers)}`,
		}));

		// Accuracy by form, in the registry's order
		const forms = byForm(scoped, FORMS.map((f) => f.id));
		const formRows = forms
			.map((f) => {
				const acc = f.correct / f.answers;
				return `<li class="meter-row">
					<span class="meter-name">${esc(getForm(f.formId) ? formLabel(getForm(f.formId)) : f.formId)}</span>
					<span class="meter"><span class="meter-fill${acc < 0.7 ? " low" : ""}" style="width:${Math.round(acc * 100)}%"></span></span>
					<span class="meter-value">${pct(acc)} <span class="muted">· ${fmtNum(f.answers)}</span></span>
				</li>`;
			})
			.join("");

		// Kinds of mistakes, most common first
		const kinds = mistakeKinds(scoped);
		const maxKind = Math.max(1, ...kinds.map((k) => k.count));
		const kindRows = kinds
			.map((k) => {
				const l = KIND_LABELS[k.kind] ?? KIND_LABELS.unknown;
				return `<li class="meter-row">
					<span class="meter-name">${esc(t(l.ja, l.en))}</span>
					<span class="hbar-track"><span class="hbar" style="width:${(100 * k.count) / maxKind}%"></span></span>
					<span class="meter-value">${fmtNum(k.count)}</span>
				</li>`;
			})
			.join("");

		// Leeches
		const leechList = leeches(scoped).filter((l) => this.deps.isQuestion(l.key));
		this.leechKeys = leechList.map((l) => l.key);
		const leechRows = leechList
			.slice(0, 15)
			.map((l) => {
				const q = questionLabel(l.key);
				return `<li class="leech-row">
					<span class="leech-word" lang="ja">${esc(q.word)}</span>
					<span class="leech-form">${esc(q.form)}</span>
					<span class="leech-count">${t(`${l.attempts}回中${l.misses}回ミス`, `${l.misses} of ${l.attempts} missed`)}</span>
					<span class="leech-last ${l.lastCorrect ? "ok" : "miss"}">${l.lastCorrect ? t("前回 ○", "last ○") : t("前回 ×", "last ×")}</span>
				</li>`;
			})
			.join("");

		// Forecast
		const coming = forecast(entries, 14, now);
		const forecastPoints = coming.map((d, i) => ({
			value: d.due,
			label: i === 0 ? t("今日", "Today") : i % Math.max(2, Math.ceil(14 / Math.max(4, Math.floor(width / 60)))) === 0 ? fmtDate(d.start, { day: "numeric" }) : "",
			tip: `${i === 0 ? t("今日（期限切れを含む）", "Today (including overdue)") : fmtDate(d.start, { month: "short", day: "numeric", weekday: "short" })}: ${t(
				`${fmtNum(d.due)}問`,
				plural(d.due, "review", "reviews")
			)}`,
		}));

		// Every question's record (the former stats window)
		const rows = entries
			.filter(([, r]) => r.seen > 0)
			.map(([key, r]) => ({ key, r, acc: (r.correct ?? 0) / r.seen }))
			.sort((a, b) => a.acc - b.acc || b.r.seen - a.r.seen);
		const questionRows = rows
			.slice(0, 300)
			.map(({ key, r, acc }) => {
				const q = questionLabel(key);
				const entry = this.deps.lookup(parseItemKey(key).wordId);
				return `<tr class="${acc < 0.7 ? "low-accuracy" : ""}"><td lang="ja"><strong>${esc(q.word)}</strong></td>
					<td>${esc(entry ? wordTypeToDisplayText(entry.type) : "")}</td><td>${esc(q.form)}</td>
					<td>${pct(acc)}</td><td>${fmtNum(r.correct ?? 0)}/${fmtNum(r.seen)}</td>
					<td>${r.box === undefined ? "–" : `${r.box}/${MAX_BOX}`}</td><td>${describeDue(r.due, now)}</td></tr>`;
			})
			.join("");

		const empty = (text) => `<p class="stats-empty">${text}</p>`;
		const noAnswers = t("この期間の回答はまだありません。", "No answers in this period yet.");

		this.body.innerHTML = `
			<div class="stat-tiles">
				${tile(t("今日", "Today"), today.answers ? fmtNum(today.answers) : "0", today.answers ? t(`正答率 ${pct(today.accuracy)}`, `${pct(today.accuracy)} correct`) : t("まだ回答なし", "No answers yet"))}
				${tile(t("連続練習日数", "Day streak"), fmtNum(streaks.current), t(`最長 ${fmtNum(streaks.longest)}日`, `Longest ${plural(streaks.longest, "day", "days")}`))}
				${tile(t("復習待ち", "Due now"), fmtNum(state.due), t(`学習中 ${fmtNum(state.learning)}問`, `${fmtNum(state.learning)} learning`))}
				${tile(t("習得済み", "Mastered"), fmtNum(state.mastered), t("次の復習が1週間以上先", "Next review a week or more away"))}
			</div>

			<section class="stats-section">
				<h3>${t("練習の記録", "Practice")}</h3>
				<p class="stats-note">${t(`過去${HEATMAP_WEEKS}週間、1日ごとの回答数`, `Answers per day, last ${HEATMAP_WEEKS} weeks`)}</p>
				<div class="heatmap-wrap">${heatmap(heatmapWeeks(all, HEATMAP_WEEKS, now), { width })}</div>
				${tableView(
					[t("日付", "Date"), t("回答数", "Answers"), t("正答率", "Accuracy")],
					heatmapWeeks(all, HEATMAP_WEEKS, now)
						.flat()
						.filter((d) => d?.answers)
						.reverse()
						.map((d) => [fmtDate(d.start, { year: "numeric", month: "short", day: "numeric" }), fmtNum(d.answers), pct(d.correct / d.answers)])
				)}
			</section>

			<div class="stats-filter" role="group" aria-label="${esc(t("期間", "Period"))}">
				${RANGES.map(
					(r) => `<button type="button" class="range-btn" data-range="${r.id}" aria-pressed="${r.id === range.id}">${t(r.ja, r.en)}</button>`
				).join("")}
			</div>

			<div class="stat-tiles">
				${tile(t("回答数", "Answers"), fmtNum(s.answers), t(`${fmtNum(s.questions)}種類の問題`, `${plural(s.questions, "question", "different questions")}`))}
				${tile(t("正答率", "Accuracy"), pct(s.accuracy), s.answers ? `${fmtNum(s.correct)}/${fmtNum(s.answers)}` : "")}
				${tile(t("回答時間（中央値）", "Median answer time"), s.medianMs == null ? "–" : t(`${(s.medianMs / 1000).toFixed(1)}秒`, `${(s.medianMs / 1000).toFixed(1)} s`))}
			</div>

			<section class="stats-section">
				<h3>${t("正答率の推移", "Accuracy")}</h3>
				<p class="stats-note">${weekly ? t("週ごと", "By week") : t("日ごと", "By day")}</p>
				${s.answers ? lineChart(accuracyPoints, { width, ariaLabel: t("正答率の推移", "Accuracy over time") }) : empty(noAnswers)}
				<h3>${t("回答数の推移", "Answers")}</h3>
				${s.answers ? columnChart(answerPoints, { width, ariaLabel: t("回答数の推移", "Answers over time") }) : ""}
				${
					s.answers
						? tableView(
								[weekly ? t("週", "Week") : t("日付", "Date"), t("回答数", "Answers"), t("正答率", "Accuracy")],
								[...buckets].reverse().filter((b) => b.answers).map((b) => [periodName(b), fmtNum(b.answers), pct(b.correct / b.answers)])
						  )
						: ""
				}
			</section>

			<section class="stats-section">
				<h3>${t("活用形ごとの正答率", "Accuracy by form")}</h3>
				${forms.length ? `<ul class="meter-list">${formRows}</ul>` : empty(noAnswers)}
			</section>

			<section class="stats-section">
				<h3>${t("間違いの種類", "Kinds of mistakes")}</h3>
				${kinds.length ? `<ul class="meter-list">${kindRows}</ul>` : empty(t("この期間の間違いはありません。", "No mistakes in this period."))}
			</section>

			<section class="stats-section">
				<div class="section-head">
					<h3>${t("苦手な問題", "Leeches")}</h3>
					${leechList.length ? `<button type="button" class="tb-btn primary" id="stats-review-leeches">${t(`復習する（${Math.min(20, leechList.length)}問）`, `Review ${Math.min(20, leechList.length)}`)}</button>` : ""}
				</div>
				<p class="stats-note">${t("この期間に3回以上間違えた問題", "Questions missed three or more times in this period")}</p>
				${leechList.length ? `<ul class="leech-list">${leechRows}</ul>` : empty(t("ありません。", "None."))}
			</section>

			<section class="stats-section">
				<h3>${t("今後の復習", "Coming up")}</h3>
				<p class="stats-note">${t("今後14日間に復習予定の問題数", "Reviews due over the next 14 days")}</p>
				${columnChart(forecastPoints, { width, ariaLabel: t("今後14日間の復習予定", "Reviews due over the next 14 days") })}
				${tableView(
					[t("日付", "Date"), t("復習", "Reviews")],
					coming.map((d, i) => [i === 0 ? t("今日（期限切れを含む）", "Today (including overdue)") : fmtDate(d.start, { month: "short", day: "numeric", weekday: "short" }), fmtNum(d.due)])
				)}
			</section>

			<section class="stats-section">
				<details class="all-questions">
					<summary><h3>${t(`すべての問題（${fmtNum(rows.length)}）`, `All questions (${fmtNum(rows.length)})`)}</h3></summary>
					<p class="stats-note">${t("正答率の低い順", "Lowest accuracy first")}${rows.length > 300 ? t("（上位300問）", " (first 300)") : ""}</p>
					${
						rows.length
							? `<div class="table-scroll"><table class="stats-table"><thead><tr>
								<th>${t("単語", "Word")}</th><th>${t("品詞", "Type")}</th><th>${t("活用形", "Form")}</th>
								<th>${t("正答率", "Accuracy")}</th><th>${t("回数", "Count")}</th>
								<th title="${esc(t("間隔反復の段階：高いほど復習の間隔が長い", "Spaced-repetition box: higher means reviewed less often"))}">${t("習熟度", "Mastery")}</th>
								<th>${t("次の復習", "Next review")}</th></tr></thead><tbody>${questionRows}</tbody></table></div>`
							: empty(t("まだ記録がありません。練習を始めましょう！", "No data recorded yet. Start practicing!"))
					}
					<div class="k-modal-actions">
						<button type="button" class="tb-btn" id="stats-export-csv">${t("CSVを書き出す", "Export CSV")}</button>
						<button type="button" class="tb-btn danger" id="stats-reset">${t("進捗と履歴をすべて削除", "Delete all progress and history")}</button>
					</div>
				</details>
			</section>`;
	}

	exportCsv() {
		const rows = this.deps.progress.entries().filter(([, r]) => r.seen > 0);
		if (!rows.length) {
			alert(t("書き出すデータがありません。", "No data available to export."));
			return;
		}
		const quote = (v) => `"${String(v).replace(/"/g, '""')}"`;
		const headers = ["Word", "English Meaning", "Part of Speech", "Form", "Polite/Plain", "Polarity", "Accuracy (%)", "Correct", "Total", "Mastery", "Next review"];
		const lines = rows.map(([key, r]) => {
			const { wordId, formId, affirmative, polite } = parseItemKey(key);
			const entry = this.deps.lookup(wordId);
			return [
				quote(wordId),
				quote(entry?.meaning ?? ""),
				quote(entry?.type ?? ""),
				quote(getForm(formId)?.label ?? formId),
				quote(polite == null ? "na" : polite ? "polite" : "plain"),
				quote(affirmative == null ? "na" : affirmative ? "affirmative" : "negative"),
				Math.round(((r.correct ?? 0) / r.seen) * 100),
				r.correct ?? 0,
				r.seen,
				quote(r.box === undefined ? "–" : `${r.box}/${MAX_BOX}`),
				quote(r.due === undefined ? "" : new Date(r.due).toISOString()),
			].join(",");
		});
		// The BOM lets Excel read the kanji as UTF-8
		const blob = new Blob(["﻿" + [headers.join(","), ...lines].join("\n")], { type: "text/csv;charset=utf-8;" });
		const url = URL.createObjectURL(blob);
		const link = document.createElement("a");
		const d = new Date();
		const p = (n) => String(n).padStart(2, "0");
		link.href = url;
		link.download = `katachi_stats_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.csv`;
		document.body.appendChild(link);
		link.click();
		link.remove();
		URL.revokeObjectURL(url);
	}
}

/** Clears the old pre-progress statistics too, when everything is reset. */
export function clearLegacyStats() {
	try {
		localStorage.removeItem(LEGACY_STATS_KEY);
	} catch {
		/* storage unavailable */
	}
}
