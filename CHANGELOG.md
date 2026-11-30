# Changelog

Versions follow [semver](https://semver.org/). The version lives in
`src/modules/version.js` (and `package.json`, which must match); every release needs an
entry here (CI checks it). Each deploy also carries a build id (commit hash), shown next to
the version under the app's options and in `<meta name="app-version">`.

**Numbering:** every release bumps the patch number (0.9.1, 0.9.2, …). The minor or major
number only moves for a milestone called out on purpose: 1.0.0 when phase 5 (mistake review,
stats page, sync) ships.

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
