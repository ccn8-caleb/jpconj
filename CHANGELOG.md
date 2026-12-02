# Changelog

Versions follow [semver](https://semver.org/). The version lives in
`src/modules/version.js` (and `package.json`, which must match); every release needs an
entry here (CI checks it). Each deploy also carries a build id (commit hash), shown next to
the version under the app's options and in `<meta name="app-version">`.

**Numbering:** every release bumps the patch number (0.9.1, 0.9.2, …). The minor or major
number only moves for a milestone called out on purpose: 1.0.0 when phase 5 (mistake review,
stats page, sync) ships.

## [0.9.12] — 2026-12-02 — Recorded voices play again

0.9.11's recorded voices loaded but never played, and nothing read the answer instead. Answers are read aloud again: by the voice chosen under **Options → Voice**, or by your device's voice when a recording can't play.

### Fixed

- **Silent answers:** the player called the browser's timer in a way browsers refuse, so it
  stopped before playing. Its tests ran in Node, which allows it; a new test checks it the
  way browsers do.
- **Errors in reading an answer** now fall back to your device's voice instead of silence,
  and are reported as console errors, which the browser tests fail on.

## [0.9.11] — 2026-12-02 — Recorded voices

Answers are now read aloud by a recorded voice, the same on every device, instead of whatever voice the device has. Choose the voice under **Options → Voice**: 春日部つむぎ (the default), 小春音アミ, or your device's voice as before. When a recording can't be played (offline, or a browser that can't play Ogg Opus, which may include Safari), your device's voice reads the answer instead.

### Added

- **Voice packs:** a recording of every answer the drill can ask (35,221 per voice), made with
  VOICEVOX (春日部つむぎ) and Style-Bert-VITS2 (小春音アミ) and served from
  `vox.katachi.concatn8.com`. Each is about 2 KB and only loads when its answer is read.
  Readings the text-to-speech engines get wrong are recorded from kana instead.
- **Options → Voice:** the voice choice, with the credits the voices' licences ask for.
- **`tools/voicebank/`:** the scripts that generate and upload the voice packs (README
  "Voice packs"), and [decision 001](docs/decisions/001-host-voice-packs-on-cloudflare-r2.md)
  on where they're hosted.

## [0.9.10] — 2026-12-01 — Browser tests once per change

Nothing changes on screen. The browser tests now run once per change instead of on every pull request and push, which roughly halves their CI minutes: on every push to development, and on master only for code that hasn't already passed them on development, so every release is still tested before it deploys. Pull requests skip them. Takes concatn8-modules 0.1.7's copy of the tests.

## [0.9.9] — 2026-12-01 — Browser tests

Nothing changes on screen. Every push and pull request now checks Katachi in Chromium, Chrome, Edge, Firefox and WebKit (the engine in Safari), at desktop size and as an Android phone and an iPhone, and a deploy only goes out when they pass. Real Safari runs once a week on macOS.

### Added

- The concatn8 browser tests (concatn8-modules 0.1.6's `browsers` module), copied into
  `tests/c8/browsers/`, with Katachi's pages and steps in `tests/browsers.json`. They
  cover the drill: a question appears and an answer is marked.
- A `browsers` job in the deploy workflow, which the deploy needs, and a weekly
  `safari.yml` for real Safari.

### Changed

- `tools/check-copy.sh` refreshed from concatn8-modules 0.1.6: it ignores the browser
  tests' installed `node_modules`. CI checks `tests/c8` too.

## [0.9.8] — 2026-12-01 — Shared Drive sign-in

Nothing changes on screen, and Google Drive stays connected.

### Changed

- Google sign-in and the Drive file calls (`src/modules/sync/auth.js` and `drive.js`, first
  copied from Kanji Nexus) now come from concatn8-modules 0.1.3's `drive` module, copied
  into `src/c8/drive/`. Katachi's sync engine and merging (`src/modules/sync/driveSync.js`)
  stay here.
- The OAuth client ID moved from `src/modules/sync/config.js` to `src/c8/config.js`
  (`drive.clientId`). The sign-in token keeps its key, `katachi_gdrive_token`.

## [0.9.7] — 2026-12-01 — Family theme

Katachi now has its own accent colour, emerald green (`#047857`), taken from its icon:
buttons, links, focus rings and the selected options use it. A thin stripe in the icon's
gradient runs under the header, and the page background has a faint green tint.
Everything else stays the same, and matches the other concatn8 apps.

### Changed

- The font and design tokens come from the concatn8 family theme (concatn8-modules 0.1.1,
  copied into `src/c8/theme/`) instead of Katachi's own copy. `src/brand.css` holds
  Katachi's colours in it; Katachi's header and components stay its own.
- CI fails if the copy in `src/c8/` is edited (`tools/check-copy.sh`).
- The README and the sync config's example now name katachi.concatn8.com.

## [0.9.6] — 2026-12-01 — Built with Vite

Nothing changes in the app itself: it's now built with Vite instead of Parcel, the build
tool the other concatn8 apps' shared modules are planned around.

### Changed
- **Build tool.** `npm run dev` and `npm run build` use Vite. The dev server is still on
  http://localhost:1234, so the Google sign-in origin for local testing is unchanged.
  `npm run preview` serves the production build.
- **Static files** that the web manifest lists (icons, `favicon.ico`, the manifest itself
  and the social preview image) moved to `src/public/`, so they keep their names.

## [0.9.5] — 2026-12-01 — Google Drive sync on

### Changed
- **Google Drive sync is available.** The Data panel now offers "Sync with Google Drive",
  using Katachi's own Google sign-in. Your data goes to a hidden folder in your Drive that only
  Katachi can see.

## [0.9.4] — 2026-11-30 — Your data

### Added
- **Data panel.** A Data button in the header gathers everything about keeping and moving
  your progress and answer history:
  - **Backup:** download everything as a `.json` file, and restore it later.
  - **Transfer link:** copy a link that carries your data to another device, with no server
    involved; the data travels in the link itself. Very long histories are trimmed to the most
    recent answers that fit. Your progress always goes in full.
  - **Share backup file:** send a backup through the system share sheet, where the browser
    supports it.
  - **Google Drive sync (optional):** keep your data in your own Google Drive, in a hidden
    folder only Katachi can see, and in step across devices. It syncs a little after you
    answer and when you come back to the tab. If Google's sign-in expires (after about an
    hour), a dot on the Data button asks you to press "Sync now".
- **Restoring merges or replaces.** "Merge" combines a backup with this device's data,
  keeping the more recent record for each question. "Replace" makes this device match the
  backup, settings included.
- **Sync never asks which copy wins.** Answer histories are combined, each question keeps its
  most recent review, and best streaks keep the higher score. Deleting everything on one
  device deletes it everywhere, and restoring a backup afterwards brings it back.
- Each device keeps its own drill settings, language and theme.

### Changed
- Escape now closes any dialog, wherever the focus is.

## [0.9.3] — 2026-11-30 — Stats page

### Added
- **Stats page.** 📊 Stats now opens a full page in place of the old popup:
  - **At a glance:** today's answers and accuracy, your day streak (and longest), reviews
    due now and questions mastered.
  - **Practice heatmap:** answers per day over the last 26 weeks.
  - **For 7, 30 or 90 days, or all time:**
    - answers, accuracy and median answer time;
    - accuracy and answers over time, by day or by week;
    - accuracy by form, with weak forms in red;
    - the kinds of mistakes you make;
    - leeches (questions missed three or more times), with a button to review them.
  - **Coming up:** reviews due over the next 14 days, with overdue ones counted today.
  - **All questions:** every question's accuracy, mastery and next review, with CSV export.
- Hover any chart for exact numbers. Every chart can also be shown as a table.
- The page works in Japanese and English, in light and dark themes, and on phones. It
  remembers the period you chose.

### Changed
- The old stats window is gone; its table, CSV export and reset are on the stats page.
  Reset now also deletes the answer history.

## [0.9.2] — 2026-11-30 — Review my mistakes

### Added
- **Review my mistakes.** A 🎯 Review button under the card opens a panel listing the
  questions you've missed and not yet answered correctly, plus any you've missed three or
  more times. **Start** runs them as a session of up to 20, most recent first.
- **Weak-spot drills.** Diagnosed mistakes are grouped into patterns: a て/た sound change
  (〜いて, 〜って…), the ます-stem in て/た forms, う-verbs that look like る-verbs (帰る,
  走る), a godan vowel row, two forms you mix up (passive and potential), politeness or
  polarity, いい, な-adjectives ending in い (きれい), or leaving the dictionary form. Each
  shows how often it happened and examples from your own mistakes. **Drill** asks 20
  questions of that kind: your own misses first, then other words, within your settings
  where possible and from the whole dictionary otherwise.
- **Sessions.** A banner over the card shows the session, its progress and an End button.
  A missed question comes back two questions later (up to twice). At the end, a summary
  shows how many were right first time and which are still missed, with a button to try
  those again. Session answers update your progress and history like any other.

## [0.9.1] — 2026-11-30 — Why was that wrong?

### Added
- **Mistake diagnosis.** A wrong answer now says what went wrong, in English or Japanese:
  the dictionary form left unconjugated, the right form in the wrong politeness or polarity,
  another form (passive for potential), the wrong verb class (帰ます: る-verb rules on an
  う-verb), the wrong て/た sound change or the ます-stem (書って, 書きた), the wrong vowel
  row (書きない), い/な adjective rules swapped (高いじゃない, きれくない), katakana, or a
  one-key typo. The engine finds it by conjugating the word every other plausible way.
- **Answer history.** Every answer is saved in the browser (IndexedDB): what was typed, the
  diagnosis and the response time. It's the groundwork for "review my mistakes" and the
  stats page. Plugins also receive the diagnosis with each answer.

## [0.9.0] — 2026-11-30 — Katachi

The first release under the new name: **Katachi** in English, **カタチ** in Japanese. Katachi (形, "form") is a fork of
[Japanese Conjugation Practice](https://github.com/baileysnyder/japanese-conjugation) by
Bailey Snyder; this entry covers everything since the fork.

### Added
- **1,735 words** (from 116): JLPT N5–N1 verbs and adjectives imported from JMdict, each
  checked in every drilled form by the test suite. Homographs such as 開く (あく / ひらく)
  are separate words.
- **JLPT levels** for words (Jonathan Waller's lists) and for conjugation forms. The options
  can limit the drill to chosen word levels, and "Select by JLPT level" picks the forms up
  to N5 or N4.
- **Spaced repetition.** Progress is saved per question (word × form × variant). Missed
  questions come back after two others; known ones are spaced out from 5 minutes to 2
  months. A label shows why each question was chosen (New, Review, Again, Practice).
- **Stats:** all-time accuracy now includes each question's mastery and next review, and
  older stats are imported.
- **日本語 / EN switch** in the header, as in the other concatn8 apps. The whole interface is
  translated (question chips, options, messages, stats); the default follows the browser
  language, and the choice is remembered. Word meanings stay in English (JMdict).
- **Emblem:** a verb drawn as stem and endings. 形 sits on a white stem tile; beside it,
  the five godan rows (あいうえお) are its endings, and the う row (the dictionary form)
  is a gold arrow pointing back into the stem. It uses the family's rounded gradient square,
  in emerald. Used for the tab icon, header, home-screen and Android (maskable) icons.
- **Light and dark themes,** following the system setting until chosen in the header.
- **Version and changelog** link under the options.
- **Word tools:** `npm run expand-words` and `npm run import-jlpt` add words from JMdict and
  the JLPT lists, refusing ambiguous or unsupported ones rather than guessing.

### Changed
- **New look** shared with the other concatn8 language apps (Kanji Nexus): header, cards,
  toggle switches, Inter for Latin text.
- **Conjugation engine** rewritten to be data-driven: a form registry plus rule files,
  where derived forms (passive, causative, potential) are verbs in their own right. Negative
  polite derived forms also accept 〜ないです (書かれないです).
- **Footer** credits the original project, this version's source, JMdict and the JLPT lists;
  the donate button is gone.
- **Deployed with GitHub Pages** from this repository.

### Fixed
- Volitional questions could not be answered (the only accepted answer was
  "[object Object]").
- つくる (作る) and other verbs ending in くる/する were conjugated as 来る/する.
- 来る lost its kanji (来ます) and used the wrong stem in the passive, causative and potential.
- 問う, ある's potential and する's causative-passive were wrong.
- な-adjective negative polite accepted only two of its four forms; いい/かっこいい lost
  their 良い spellings and prefix.
- A correct ら-omitted potential (食べれる) froze the app.
- The verb and adjective type filters in the options did nothing.
- The う-verb / る-verb labels were swapped.
- A blank page when saved settings had no max-streak record.
- On phones, the on-screen keyboard closed after every answer.
- The installed app (home-screen icon) opened the original author's site.
