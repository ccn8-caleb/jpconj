# Katachi（形）

A drill for Japanese verb and adjective conjugations: type the form a question asks for (past, て-form, volitional, passive, causative, potential and more), with spaced repetition, JLPT levels and 1,700+ words.

**Live:** https://katachi.concatn8.com · **Changelog:** [CHANGELOG.md](CHANGELOG.md)

Katachi is a fork of [Japanese Conjugation Practice](https://github.com/baileysnyder/japanese-conjugation) by Bailey Snyder ([original app](http://baileysnyder.com/jconj/)), and keeps its GPL-3.0 licence. Since the fork, the conjugation engine has been rewritten to be data-driven, the dictionary has grown from 116 to 1,735 words, and JLPT filters, persisted spaced repetition and a new design have been added.

## Build Setup
```bash
# install dependencies
$ npm install

# serve with hot reload at localhost:1234 (Vite)
$ npm run dev

# build for production into /dist, then serve that build
$ npm run build
$ npm run preview

# run the test suite
$ npm test
```

## Browsers

Katachi is written for current browsers. Every change runs the browser tests (`tests/browsers.json`) once on its way through development in Chrome, Edge, Chromium, Firefox and WebKit, at desktop size and as an Android phone and an iPhone, and a deploy only goes out when they pass. Real Safari runs weekly. ✅ means checked on the date shown; ❔ means not checked yet, not that it fails. Real phones are checked by hand (the "Testing in browsers" guide in concatn8-modules).

| Browser | Opens and works | Install | Works offline | Last checked |
| --- | :---: | :---: | :---: | --- |
| Chrome / Edge, desktop | ✅ | ✅ | ❌ | 2026-12-01, automated (Chrome, Edge and Chromium) |
| Firefox, desktop | ✅ | not offered by Firefox | ❌ | 2026-12-01, automated |
| Safari, macOS | ✅ | ❔ | ❌ | 2026-12-01, automated in WebKit, Safari's engine. Real Safari: ❔ until the weekly run |
| Chrome, Android | ✅ | ✅ | ❌ | 2026-12-01, automated on an emulated Pixel 7. A real phone: ❔ |
| Safari, iPhone and iPad | ✅ | ❔ (Add to Home Screen) | ❌ | 2026-12-01, automated on an emulated iPhone 14 (WebKit). A real phone: ❔ |

Katachi has no service worker yet, so it needs a connection.

## Design

The look follows [Kanji Nexus](https://kanjinexus.concatn8.com/), a sibling concatn8 app: the same colour tokens with light and dark themes, a header with icon buttons and a 日本語 / EN switch, and card surfaces. The theme follows the system setting and the language follows the browser, until you pick one in the header.

- **Emblem:** a verb drawn as stem and endings: 形 on a white stem tile, the five godan rows (あいうえお) beside it as endings, and the う row (dictionary form) as a gold arrow pointing back into the stem. `src/icon.svg` is the detailed version (home-screen and Android icons, rendered to the PNGs), and `src/favicon.svg` is a simplified cut for the tab and header. `src/tests/icons.test.js` checks the PNG/ICO renders aren't blank. Its 形 is an outline of the glyph from [Noto Sans JP](https://fonts.google.com/noto/specimen/Noto+Sans+JP) Bold (SIL Open Font License).
- **Translations:** static text uses `data-ja` / `data-en` attributes, and code uses `t("日本語", "English")` from `src/modules/i18n.js`. `src/tests/i18n.test.js` checks that every string has both languages. Form names have a `labelJa` in `forms.json`; the English `label` is a stored key and must not change. Latin text uses a subset of [Inter](https://rsms.me/inter/) (SIL Open Font License, `src/c8/theme/inter-LICENSE.txt`, from the shared concatn8 theme); icons are from [Lucide](https://lucide.dev) (ISC).

## Versioning

The version lives in `src/modules/version.js` and `package.json` (they must match). Every release bumps the patch number and needs a `## [x.y.z]` entry in [CHANGELOG.md](CHANGELOG.md); the deploy workflow checks both and stamps the commit and date into the build. The version and build show under the app's options, and `curl -s https://jpconj.concatn8.com/ | grep app-version` shows what's live. 1.0.0 is reserved for when phase 5 (mistake review, stats page, sync) ships.

## Deployment

Work happens on feature branches merged into `development`, which runs the tests and the build but never deploys. Merging `development` into `master` deploys the site to GitHub Pages via `.github/workflows/deploy.yml`. The workflow runs the tests, builds with Vite (`vite.config.js`) and publishes `dist/`. Pull requests are tested and built too, and a redeploy can be started from the Actions tab ("Run workflow").

One-time setup in the repository's **Settings → Pages**:

1. Under **Build and deployment**, set **Source** to **GitHub Actions**.
2. For a custom domain, enter it under **Custom domain**, and add a DNS `CNAME` record pointing to `<username>.github.io`. With Actions deployments, GitHub ignores a `CNAME` file in the repository. If the DNS is on Cloudflare, keep the record **DNS only** (grey cloud) until GitHub has issued the HTTPS certificate, then tick **Enforce HTTPS**.

There's also a `Dockerfile` for self-hosting.

## How conjugation works

Conjugation is data-driven. The engine (`src/modules/conjEngine.js`) has no per-form logic of its own:

| File | Contents |
| --- | --- |
| `src/data/forms.json` | The forms the drill asks: label, emoji, parts of speech, and which affirmative/negative and plain/polite variants exist |
| `src/data/regularRules.json` | **endings** for godan and ichidan verbs (present, past, て, volitional, imperative); **derivations** that turn a verb into a new verb (書く → 書かれる is passive, an ichidan verb); **derivedForms**, which chain derivations (causative-passive = causative → passive) |
| `src/data/irregularRules.json` | Overrides and derivations for する, 来る, 行く, ある, 問う, including compounds like 勉強する |
| `src/data/adjectiveRules.json` | い- and な-adjective endings, plus いい / 良い |

Derived forms are ordinary verbs, so they combine with every ending; for example, passive + past gives 読まれた.

### Adding a form

1. Add an entry to `src/data/forms.json`.
2. Add its rules to `regularRules.json` (verbs) or `adjectiveRules.json` (adjectives).
3. Add a settings checkbox named `<pos><id>` (e.g. `verbconditional`) to `index.html`.
4. Append that setting name to the end of `orderedMaxScoreSettings` in `src/constants.js`.

`src/tests/forms.test.js` fails with a specific message until every step is done. `src/tests/integration.test.js` then checks every question for every word in the dictionary.

## Spaced repetition

Every question (a word in one form, e.g. 食べる, past, negative, polite) has a progress record saved in the browser (`localStorage`, key `jconj_progress_v1`). Scheduling lives in `src/modules/scheduler.js`; saving lives in `src/modules/progress.js`.

- **Answers move questions between boxes.** A correct answer moves a question up a box and pushes its next review further out: 5 minutes, 1 hour, 1 day, 3 days, 1 week, 3 weeks, then 2 months. A question you knew the first time waits an hour.
- **A miss comes back soon.** A wrong answer drops the question to box 0, and it returns after two other questions, as in the original app.
- **What gets asked next,** in order:
  1. Questions you just missed.
  2. Questions due for review, with new questions mixed in about a quarter of the time.
  3. New questions.
  4. If everything has been seen, the questions coming due soonest.
- **What you see.** The label between the streak counters says why a question was chosen (New, Review, Again or Practice) and how many are due. The stats page lists each question's accuracy, mastery box and next review.
- **Older data.** All-time counts from the old stats plugin are imported once.

Wrong answers are diagnosed by `src/modules/diagnosis.js`, which conjugates the word every other plausible way (other politeness/polarity, other forms, the other verb class, other て/た sound changes and vowel rows, swapped い/な rules) and reports which one was typed; `src/modules/diagnosisText.js` turns that into a one-line hint. Every answer is logged to IndexedDB by `src/modules/attempts.js` (`{ at, key, answer, correct, kind, detail, ms, session }`, at most 100,000).

**Review my mistakes** (`src/modules/review.js`, `src/modules/session.js`, `src/reviewPanel.js`) reads the attempt log. Over the last 30 days it finds:
- **Mistakes to review:** questions missed and not answered correctly since, plus leeches (missed three or more times).
- **Weak spots:** each diagnosed mistake is mapped to a pattern id, such as `sound:いて`, `class:godan-as-ichidan`, `row:a`, `form:passive|potential` or `adj:na-as-i`. `weakSpotFilter(id)` picks every question of that kind in the dictionary, so a drill reaches words the learner hasn't missed yet.

A `DrillSession` runs up to 20 questions. A missed question is requeued two places later, at most twice. Session answers are scheduled and logged like any other.

**The stats page** (📊 Stats; `src/statsPage.js`, numbers from `src/modules/stats.js`) is drawn from the attempt log and the progress store. Charts are plain SVG with hover tooltips, and each has a table view. It shows:
- today's answers, the day streak, reviews due now and questions mastered (box 5 or higher);
- a 26-week heatmap of answers per day;
- for a chosen period (7, 30 or 90 days, or all time):
  - answers, accuracy and median answer time;
  - accuracy over time, by day or by week;
  - accuracy by form;
  - kinds of mistakes;
  - leeches (questions missed three or more times), with a button to review them;
- a 14-day forecast of reviews coming due;
- every question's record, with CSV export and a button that deletes all progress and history.

**Your data** (the header's Data button; `src/dataPanel.js`). `src/modules/backup.js` defines one JSON snapshot: progress, compact answer history, best streaks, settings and a reset point. The panel uses it for:
- **Backup files**, restored by merging or replacing.
- **Transfer links:** gzip and base64url in `#import=…`. A fragment never reaches the server.
- **Optional Google Drive sync** (`src/modules/sync/`, with Google sign-in and the Drive calls from the shared `src/c8/drive/`). It keeps `katachi.json` in the hidden `appDataFolder`, using the `drive.appdata` scope and Google Identity Services tokens, with no backend.

Merging needs no conflict dialogs:
- each question keeps its most recent review;
- histories are combined;
- best streaks keep the higher score;
- data older than the reset point is dropped.

Of two reset points, the one decided last wins. "Delete all" decides one, and so does restoring a backup, which is what lets a backup undo an accidental delete.

Sync uses Katachi's OAuth client, set as `drive.clientId` in `src/c8/config.js`. Every origin the app is served from must be listed in the client's Authorized JavaScript origins, e.g. `http://localhost:1234` for local testing. An empty client ID hides sync.

Plugins can listen for `question:shown` (`{ word, reason, counts }`; during a session `reason` is `"session"` and `counts` is null) and `answer:submitted` on the event bus.

## Words

Words live in `src/data/dict/verbs.json` and `src/data/dict/adjectives.json`, one entry per line:

```json
{"word":"行く","reading":"いく","furigana":[["行","い"],["く"]],"type":"irr_verb","meaning":"go","group":"iku"}
```

| Field | |
| --- | --- |
| `word` | Written form. Also the word's key for stats (unless `id` is set), so don't change it for an existing word. |
| `reading` | Hiragana reading |
| `furigana` | `word` split into segments: `[kanji, reading]` or `[kana]` |
| `type` | `godan`, `ichidan`, `irr_verb`, `i_adj`, `na_adj` or `irr_adj` |
| `meaning` | English meaning |
| `group` | *(optional)* irregular rule in `irregularRules.json` (`suru`, `kuru`, `iku`, `aru`, `tou`) |
| `altSpellings` | *(optional)* other accepted written forms, e.g. `上る` for `上がる` |
| `excludeForms` | *(optional)* form ids the word doesn't have, e.g. `["potential"]` for `分かる` |
| `tags`, `jmdict` | *(optional)* labels such as `common`, and the JMdict entry the word came from |
| `id` | *(optional)* unique key for a homograph of an existing word, e.g. `開く(ひらく)` alongside `開く` (あく) |

`src/tests/words.test.js` validates every entry.

### Adding words from JMdict

```bash
$ npm run expand-words -- 歌う 運動する 美しい
$ npm run expand-words -- --dry-run かく      # preview without writing
```

The script looks each word up in [JMdict](https://www.edrdg.org/jmdict/j_jmdict.html), via [jmdict-simplified](https://github.com/scriptin/jmdict-simplified). The dictionary is downloaded once into `.cache/` (about 125 MB unpacked). The script then maps JMdict's part of speech to a word type, works out the furigana, and conjugates every drilled form before writing. It refuses words it can't handle and says why:
- **Ambiguous kana** (かく could be 書く, 描く or 欠く): it lists the options so you can type the kanji.
- **Unsupported classes** such as 愛する (vs-s).
- **Duplicates**, including other spellings of a word already in the dictionary (有る for ある).

JMdict is the property of the Electronic Dictionary Research and Development Group and is used under the [Creative Commons Attribution-ShareAlike 4.0 licence](https://www.edrdg.org/edrdg/licence.html). Entries added with the script record their JMdict id in the `jmdict` field.

### JLPT levels

Words are tagged `jlpt-n5` to `jlpt-n1` from the JLPT vocabulary lists:

```bash
$ npm run import-jlpt                          # (re)tag the dictionary's words
$ npm run import-jlpt -- --add --levels 5,4 --dry-run   # preview adding N5/N4 verbs and adjectives
```

- **Unofficial levels.** The JLPT no longer publishes official vocabulary lists, so these are Jonathan Waller's widely used reconstructions. A word listed at several levels gets the easiest one.
- **Matching.** A word matches a list entry by written form, or through JMdict when the list spells it differently (在る / 有る for ある, 綺麗 for きれい). Ambiguous kana such as はく stays untagged rather than guessed.
- **What `--add` imports.** It brings in only words whose primary sense is a verb or adjective, through the same validated pipeline as `expand-words`. It reports what it skips: unsupported classes such as honorific くださる (v5aru) and 愛する (vs-s), katakana words, and ambiguous entries.

In the app's options, **JLPT vocabulary** limits the drill to words at the chosen levels. Each conjugation form shows its level, and the **Select by JLPT level** buttons pick the forms up to N5 or N4. Form levels follow Waller's grammar lists (passive, potential, causative, causative-passive and volitional are N4 there), and are set by `jlpt` in `src/data/forms.json`.

JLPT level data comes from [Jonathan Waller's JLPT resources](https://www.tanos.co.uk/jlpt/) (Creative Commons Attribution), via [open-anki-jlpt-decks](https://github.com/jamsinclair/open-anki-jlpt-decks) (MIT, © 2020 Jamie Sinclair). The source is pinned to a specific commit in `src/scripts/lib/jlpt.js`. Only the level tags are stored in this repository.

## Voice packs

Voice packs are pre-recorded clips of every answer, made with text-to-speech engines on a machine with a GPU: 春日部つむぎ ([VOICEVOX](https://voicevox.hiroshiba.jp/)) and 小春音アミ ([Style-Bert-VITS2](https://github.com/litagin02/Style-Bert-VITS2), ノーマル style). They're hosted outside this repository; see [decision 001](docs/decisions/001-host-voice-packs-on-cloudflare-r2.md).

In the app, the audio plugin (`src/plugins/audioPlugin.js`, logic in `src/plugins/voicePack.js`) reads each answer with the voice chosen under **Options → Voice**: つむぎ by default, アミ, or the device's own voice (Web Speech). It works out the answer's clip id itself and loads `<base>/<voice>/<pack>/<clip id>.ogg`. When that can't work, it says why in the console (`[voice] system voice for …`) and the device's voice reads the answer instead: the browser can't play Ogg Opus (Safari may not), the device is offline, the clip is missing or fails, or it doesn't start within 1.5 s.

- **Voices and pack numbers** are in `src/data/voices.json`, with the credit each voice's licence asks for (shown under the voice choice).
- **The base URL** is `VITE_VOICE_BASE_URL` in `.env`, read at build time. Leave it empty to build without voice packs.

The tools are in `tools/voicebank/`:

| File | What it does |
|---|---|
| `run_batch.sh` | The whole run: export, clip list, then each voice in turn |
| `export_answers.mjs` | Every question the drill can ask, from the app's own engine, with its clip id |
| `build_answers.py` | The clip list (one per distinct answer), checking each reading |
| `gen_clips.py` | Synthesises and encodes clips (Opus 16 kb/s `.ogg`), skipping ones already made |
| `thermal_guard.sh` | Pauses the batch while the GPU is at 90 °C or above |
| `overrides.tsv` | Reading and accent corrections for VOICEVOX |
| `sbv2/` | Keeps Style-Bert-VITS2 on localhost: a server launcher and a patch |
| `upload_packs.py` | Uploads a voice's clips to the R2 bucket, skipping ones already there |

### Generating the packs

```bash
$ tools/voicebank/run_batch.sh       # about 6 hours for both voices on an RTX 3070
```

The output goes to `~/katachi-voicebank/` (`VOICEBANK_WORK`), never inside the repository: `audio/<voice>/<clip id>.ogg`, the clip list `answers.tsv`, `misreads.tsv` and `logs/`. Running it again resumes; finished clips are skipped. The engines run one at a time, each bound to `127.0.0.1`, and are stopped at the end. The script's header lists its settings (paths to the engines, encoder count, temperature limits).

- **Which clip is which.** A clip records the answer built from the written form (書かれる), which reads better than kana, and is identified by it together with the answer the app speaks today (かかれる). The id is the first 12 hex digits of SHA-1 of `kanji|kana`, defined once in `src/modules/voiceClips.js`. Changing that rule orphans every uploaded clip; `src/tests/voiceClips.test.js` pins it.
- **Readings.** Both engines read text with OpenJTalk. When it reads the kanji differently from the app's kana (homographs such as 開く あく / ひらく, or 来させられる as きたさせられる), the clip is made from the kana instead, so it never says the wrong word. `misreads.tsv` lists these (about 4%).
- **Overrides.** For VOICEVOX, `overrides.tsv` maps a clip's exact text to katakana with an accent mark, such as `書かれる` → `カカレ'ル` (the pitch drops after the mora before `'`). A changed override only applies to clips made after it: delete a clip to remake it.

### Uploading

Each voice is uploaded to `<voice>/<pack>/<clip id>.ogg` in the `concatn8-katachi-voicebank` bucket, served at `https://vox.katachi.concatn8.com`:

```bash
$ export R2_ENDPOINT=https://<account id>.r2.cloudflarestorage.com R2_BUCKET=concatn8-katachi-voicebank
$ read -rs R2_API_TOKEN && export R2_API_TOKEN     # a Cloudflare API token with R2 write access
$ W=~/katachi-voicebank
$ uv run tools/voicebank/upload_packs.py $W/audio/tsumugi tsumugi 1 --answers $W/answers.tsv
$ uv run tools/voicebank/upload_packs.py $W/audio/ami ami 1 --answers $W/answers.tsv
```

- **Credentials** come only from the environment (`R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY`, or an API token they're derived from). Use a short-lived token and revoke it afterwards. The app needs none: it reads clips through the public domain.
- **Repeatable.** Clips already in the bucket with the same content are skipped, so an interrupted upload can be run again. `--answers` uploads exactly the clip list and fails if any clip is missing locally.
- **Pack numbers.** A pack's files never change: they're served with a one-year `immutable` cache header. A regeneration that changes existing clips goes to a new pack number (`tsumugi/2/`), and the app's pack number is changed in the same release. Adding clips for new answers can reuse the current pack.
- **Upload before the release that needs them.** Cloudflare caches a "not found" answer for a few hours, so a clip asked for before it was uploaded can stay missing for a while.
- **CORS:** `--cors-origin https://katachi.concatn8.com` sets the bucket rule (GET and HEAD). Playing clips in an `<audio>` element doesn't need it.

### Setting up the engines

Needs Node.js 22 or later and an NVIDIA GPU (on WSL, the driver comes from Windows; `nvidia-smi` must work).

- **VOICEVOX engine:** the `linux-nvidia` build from [its releases](https://github.com/VOICEVOX/voicevox_engine/releases), unpacked to `~/voicevox/engine` (`VOICEVOX_DIR`). It's a split `.7z.001`/`.7z.002` archive; the standalone `7zz` from 7-zip.org unpacks it without root.
- **Style-Bert-VITS2:** clone it to `~/sbv2` (`SBV2_DIR`), then:

  ```bash
  $ uv venv venv --python 3.10      # it supports Python 3.9–3.11
  $ source venv/bin/activate
  $ uv pip install "torch<2.4" "torchaudio<2.4" --index-url https://download.pytorch.org/whl/cu118
  $ uv pip install -r requirements-infer.txt "setuptools<81" "transformers>=4.40,<4.50" imageio-ffmpeg
  $ python initialize.py            # downloads the default models, including koharune-ami
  $ git apply ../path/to/katachi/tools/voicebank/sbv2/localhost-worker.patch
  ```

  The pins matter: `transformers` 5 needs a newer torch than Style-Bert-VITS2 allows, and its text worker imports `pkg_resources`, which newer `setuptools` dropped. `imageio-ffmpeg` provides ffmpeg if the system has none. The patch keeps its text worker on `127.0.0.1` (upstream binds to the machine's hostname, which can be a public address).

Voice credits, required wherever the audio is published: `VOICEVOX:春日部つむぎ`, and `Style-Bert-VITS2モデル: 小春音アミ、あみたろの声素材工房 (https://amitaro.net/)`.

## To-do

- main.js refactor
    - break main.js into separate modules in order to facilitate adding future features
    - this refactor would make major changes to the original state from the baileysnyder repo

- adding additional features
    - the current state of this repository includes plugin functionality, without integrating too deeply with main.js
        - this allows for backwards compatibility with the baileysnyder codebase
    - expanding a library of plugins that can be added or removed without code changes
        - currently requires changes to the plugins/index.js to activate or disable plugins

- pre-generated voice packs for the audio plugin
    - one clip per drill answer, generated offline (VOICEVOX 春日部つむぎ and Style-Bert-VITS2 小春音アミ were tested), encoded as Opus 16 kb/s in `.ogg`, about 2 KB a clip
    - fall back to the system voice (Web Speech `speechSynthesis`, as the plugin works now) whenever a voice pack can't be used
        - the browser can't play Ogg Opus (check `audio.canPlayType('audio/ogg; codecs=opus')`); Safari may be one of these
        - or the clip for an answer is missing or fails to load
    - each voice's licence needs a credit in the app (e.g. `VOICEVOX:春日部つむぎ`)