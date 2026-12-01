# Katachi (jpconj) — notes for agents

Japanese conjugation drill, built with Parcel (`src/`, `npm run dev` / `build`). A fork of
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
- Branches: `master` deploys (`.github/workflows/deploy.yml`); pull requests are tested
  and built only. **[guess]** The shared feature → `development` → `master` flow isn't
  set up here yet; branch from `master` until it is.
