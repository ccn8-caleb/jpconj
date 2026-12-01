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
- Versioning: patch bump per release in `src/modules/version.js` **and** `package.json`
  (CI fails if they differ), plus a `## [x.y.z] — YYYY-MM-DD — Title` entry in
  CHANGELOG.md. 1.0.0 is reserved for phase 5 (see README "Versioning").
- Files the web manifest lists live in `src/public/` and are copied as they are; anything
  imported from HTML, CSS or JS is bundled. Put a new icon or manifest asset in
  `src/public/`.
- The app moved from jpconj.concatn8.com in 0.9.7. The old address runs this same build,
  which carries each device's data to the new one (`src/modules/move.js`, README "Moving
  address"). Don't remove a `MOVED` entry while its old address is still served.
- Branches: feature → `development` (checks only) → `master` (deploys, via
  `.github/workflows/deploy.yml`).
