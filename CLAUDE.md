# Katachi — notes for agents

Katachi (repository `ccn8-caleb/katachi`, formerly `jpconj`): a Japanese conjugation drill, built with Vite (`src/`, `npm run dev` / `build`; `vite.config.js`). A fork of
baileysnyder/japanese-conjugation, kept under GPL-3.0. Its look follows Kanji Nexus, and
its Google Drive sync (`src/modules/sync/`) is a cousin of Kanji Nexus's
(`site/js/sync/google-drive/`): when changing either, check whether the same change
belongs in the other.

Follow the AI build rules in the private repository `ccn8-caleb/org-philosophy`
(`ai-build-rules.md`); its `docs/project-conventions.md` holds the branch, version and
changelog conventions this repository shares with the other concatn8 projects. If this
session can't read that repository, say so before starting.

- How conjugation works, adding a form, spaced repetition, words and JLPT levels:
  [README.md](README.md). Keep it current in the same change.
- The engine is data-driven: forms and rules live in `src/data/*.json`, and
  `src/modules/conjEngine.js` has no per-form logic. Add a form by adding data.
- Tests: `npm test` (`node --test src/tests/*.test.js`). There's a test per dictionary
  word, so a rule change is checked against every word.
- Translations: every string needs Japanese and English (`t("日本語", "English")` or
  `data-ja` / `data-en`); `src/tests/i18n.test.js` checks it. A form's English `label` is
  a stored key: never change it.
- Theme and Drive sign-in: the font and design tokens (`src/c8/theme/`, imported at the top
  of `src/style.css`) and Google sign-in and Drive file calls (`src/c8/drive/`) come from a
  copied ccn8-caleb/concatn8-modules release, with Katachi's settings for them in
  `src/c8/config.js`. **Never edit it here**:
  change the module there, release it, and copy it in with that repository's
  `tools/vendor.sh src/c8`; CI fails on an edited copy (`tools/check-copy.sh`). Katachi's
  colours in that theme are in `src/brand.css`; its header and components stay in
  `src/style.css`.
- Browser tests: `tests/c8/browsers/` is a copied concatn8-modules release (never edit
  it; refresh it with that repository's `tools/vendor.sh tests/c8`), and
  `tests/browsers.json` lists the page, its `ready` selector and the steps that exercise
  it. CI's `browsers` job, once per change (every push to development; on master only
  for code development hasn't already passed), builds the app and runs them in Chromium, Chrome, Edge,
  Firefox and WebKit, and the deploy needs it. When the drill's controls change, update
  the steps in the same change. How to run them locally: the "Testing in browsers" guide
  in concatn8-modules.
- Versioning: patch bump per release in `src/modules/version.js` **and** `package.json`
  (CI fails if they differ), plus a `## [x.y.z] — YYYY-MM-DD — Title` entry in
  CHANGELOG.md. 1.0.0 is reserved for phase 5 (see README "Versioning").
- Files the web manifest lists live in `src/public/` and are copied as they are; anything
  imported from HTML, CSS or JS is bundled. Put a new icon or manifest asset in
  `src/public/`.
- Branches: feature → `development` (checks only) → `master` (deploys, via
  `.github/workflows/deploy.yml`).
