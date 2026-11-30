# Japanese Conjugation Practice
A web app for practicing Japanese verb and adjective conjugations with basic spaced repition. 

Original app - URL: http://baileysnyder.com/jconj/
New app - https://jpconj.concatn8.com

## Build Setup
```bash
# install dependencies
$ npm install

# serve with hot reload at localhost:1234
$ npm run dev

# build for production
# minifies and outputs into /dist
$ npm run build

# run the test suite
$ npm test
```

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

## To-do

- main.js refactor
    - break main.js into separate modules in order to facilitate adding future features
    - this refactor would make major changes to the original state from the baileysnyder repo

- adding additional features
    - the current state of this repository includes plugin functionality, without integrating too deeply with main.js
        - this allows for backwards compatibility with the baileysnyder codebase
    - expanding a library of plugins that can be added or removed without code changes
        - currently requires changes to the plugins/index.js to activate or disable plugins