import "./statsPlugin.css";
import { StatsManager } from "./statsManager.js";
import { MAX_BOX, MINUTE, HOUR, DAY } from "../../modules/scheduler.js";
import { t } from "../../modules/i18n.js";
import { getForm, formLabel } from "../../modules/forms.js";
import { wordTypeToDisplayText } from "../../modules/index.js";

const statsManager = new StatsManager();

/** "now", "in 5 min", "in 3 h", "in 2 d" */
function describeDue(due, now = Date.now()) {
	if (due === undefined) return "–";
	const wait = due - now;
	if (wait <= 0) return t("今", "now");
	if (wait < HOUR) return t(`${Math.ceil(wait / MINUTE)}分後`, `in ${Math.ceil(wait / MINUTE)} min`);
	if (wait < DAY) return t(`${Math.round(wait / HOUR)}時間後`, `in ${Math.round(wait / HOUR)} h`);
	return t(`${Math.round(wait / DAY)}日後`, `in ${Math.round(wait / DAY)} d`);
}

/** Mastery as "box/max", e.g. "3/7"; "–" for counts imported from older versions */
const describeBox = (box) => (box === undefined ? "–" : `${box}/${MAX_BOX}`);

export class StatsPlugin {
	constructor() {
		this.name = "StatsPlugin";
	}

	install(eventBus) {
		// Listen for answer submissions and record performance
		eventBus.on("answer:submitted", ({ word, isCorrect }) => {
			statsManager.recordAnswer(word, isCorrect);
		});

		// Inject button and set up UI overlays once core app boots
		// Keep the dock button's label in the interface language
		eventBus.on("lang:changed", () => {
			const button = document.getElementById("stats-button");
			if (button) button.textContent = t("📊 統計", "📊 Stats");
		});

		eventBus.on("app:init", ({ app }) => {
			// All-time statistics are the app's learning progress (modules/progress.js)
			statsManager.attach(app.progress, (id) => app.wordsById?.get(id));
			this.injectStatsButton(app);
		});
	}

	injectStatsButton(app) {
        if (document.getElementById("stats-button")) return;

        const dock = document.getElementById("plugin-dock");
        if (!dock) return;

        const statsBtn = document.createElement("button");
        statsBtn.id = "stats-button";
        statsBtn.type = "button";
        statsBtn.className = "tb-btn";
        statsBtn.textContent = t("📊 統計", "📊 Stats");

        dock.appendChild(statsBtn);

        document.body.addEventListener("click", (e) => {
            if (e.target && e.target.id === "stats-button") {
                e.stopPropagation();
                e.preventDefault();
                this.showStatsOverlay(app);
            }
        });
    }

    exportToCSV() {
		const data = statsManager.getAggregateBreakdown();
		if (data.length === 0) {
			alert(t("書き出すデータがありません。", "No data available to export."));
			return;
		}

		// Header includes specific word and English translation columns
		const headers = [
			"Word",
			"English Meaning",
			"Part of Speech",
			"Form",
			"Polite/Plain",
			"Polarity",
			"Accuracy (%)",
			"Correct",
			"Total",
			"Mastery",
			"Next review",
		];

		const rows = data.map((item) => [
			`"${item.wordBase}"`,
			`"${item.english}"`,
			`"${item.partOfSpeech}"`,
			`"${item.conjugationType}"`,
			`"${item.polite}"`,
			`"${item.affirmative}"`,
			item.percentage,
			item.correct,
			item.total,
			`"${describeBox(item.box)}"`,
			`"${item.due === undefined ? "" : new Date(item.due).toISOString()}"`,
		]);

		const csvContent =
			"\uFEFF" + [headers.join(","), ...rows.map((row) => row.join(","))].join("\n"); // \uFEFF adds UTF-8 BOM for Japanese Kanji support in Excel

		const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
		const url = URL.createObjectURL(blob);
		const link = document.createElement("a");

        const now = new Date();
        const pad = (num) => String(num).padStart(2, '0');

        const timestamp = [
            now.getFullYear(),
            pad(now.getMonth() + 1),
            pad(now.getDate()),
            pad(now.getHours()),
            pad(now.getMinutes()),
            pad(now.getSeconds()),
        ].join('');
        
		link.setAttribute("href", url);
		link.setAttribute("download", `katachi_stats_${timestamp}.csv`);
		link.style.visibility = "hidden";

		document.body.appendChild(link);
		link.click();
		document.body.removeChild(link);
		URL.revokeObjectURL(url);
	}

	showStatsOverlay(app) {
		const existing = document.getElementById("stats-modal");
		if (existing) existing.remove();

		const session = statsManager.getSessionSummary();
		const aggregates = statsManager.getAggregateBreakdown();
		aggregates.sort((a, b) => a.percentage - b.percentage);

		const modal = document.createElement("div");
		modal.id = "stats-modal";
		modal.className = "stats-modal-backdrop";

		const tableRows = aggregates
			.map(
				(item) => `
			<tr class="${item.percentage < 70 ? "low-accuracy" : ""}">
				<td><strong>${item.wordBase}</strong></td>
				<td>${item.partOfSpeech ? wordTypeToDisplayText(item.partOfSpeech) : ""}</td>
				<td>${getForm(item.conjugationType) ? formLabel(getForm(item.conjugationType)) : item.conjugationType}</td>
				<td>${{ polite: t("丁寧", "polite"), plain: t("普通", "plain") }[item.polite] ?? "–"}</td>
				<td>${{ affirmative: t("肯定", "affirmative"), negative: t("否定", "negative") }[item.affirmative] ?? "–"}</td>
				<td>${item.percentage}%</td>
				<td>${item.correct}/${item.total}</td>
				<td>${describeBox(item.box)}</td>
				<td>${describeDue(item.due)}</td>
			</tr>
		`
			)
			.join("");

		modal.innerHTML = `
			<div class="stats-modal-content">
				<h2>${t("活用の統計", "Conjugation Statistics")}</h2>
				<p><strong>${t("今回の正答率", "Session Accuracy")}:</strong> ${session.percentage}% (${session.correct}/${session.total})</p>
				
				<h3>${t("単語・活用形ごとの累計正答率", "All-Time Accuracy by Word & Form")}</h3>
				${
					aggregates.length === 0
						? `<p>${t("まだ記録がありません。練習を始めましょう！", "No data recorded yet. Start practicing!")}</p>`
						: `
					<table class="stats-table">
						<thead>
							<tr>
								<th>${t("単語", "Word")}</th>
								<th>${t("品詞", "Type")}</th>
								<th>${t("活用形", "Form")}</th>
								<th>${t("丁寧さ", "Polite")}</th>
								<th>${t("肯否", "Polarity")}</th>
								<th>${t("正答率", "Accuracy")}</th>
								<th>${t("回数", "Count")}</th>
								<th title="${t("間隔反復の段階：高いほど復習の間隔が長い", "Spaced-repetition box: higher means reviewed less often")}">${t("習熟度", "Mastery")}</th>
								<th>${t("次の復習", "Next review")}</th>
							</tr>
						</thead>
						<tbody>
							${tableRows}
						</tbody>
					</table>
				`
				}

				<div class="stats-modal-actions" style="margin-top: 20px; display: flex; gap: 10px; justify-content: flex-end;">
					<button id="export-csv-btn" class="stats-action-btn">${t("CSVを書き出す", "Export CSV")}</button>
					<button id="reset-stats-btn" class="stats-action-btn danger">${t("統計をすべてリセット", "Reset All Stats")}</button>
					<button id="close-stats-btn" class="stats-action-btn primary">${t("閉じる", "Close")}</button>
				</div>
			</div>
		`;

		document.body.appendChild(modal);

		document.getElementById("export-csv-btn").addEventListener("click", (evt) => {
			evt.stopPropagation();
			this.exportToCSV();
		});

		document.getElementById("reset-stats-btn").addEventListener("click", (evt) => {
			evt.stopPropagation();
			if (confirm(t("保存された統計と学習の進み具合をすべてリセットしますか？すべての問題が新規に戻ります。", "Reset all saved statistics and learning progress? Every question will be treated as new."))) {
				statsManager.resetAllData();
				modal.remove();
				this.showStatsOverlay(app);
			}
		});

		const closeModal = (evt) => {
			if (evt) evt.stopPropagation();
			modal.remove();
			if (app?.state?.activeScreen === 0) {
				const input = document.getElementById("main-text-input");
				if (input) input.focus();
			}
		};

		document.getElementById("close-stats-btn").addEventListener("click", closeModal);
		modal.addEventListener("click", (evt) => {
			if (evt.target === modal) closeModal(evt);
		});
	}
}