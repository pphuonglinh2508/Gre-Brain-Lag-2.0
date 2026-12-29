# GRE Brain Lag

A GRE vocabulary website for distracted brains: 1,878 words with English and Vietnamese meanings, a drawing for every word, 79 comic episodes and 2,577 practice questions.


## Why I built it

While studying for the GRE, I logged 4,134 vocabulary answers in the first version of this site, from October 1 to December 19, 2026.

| Task | Right |
| --- | --- |
| Choose what a word means | 87% |
| Find its synonym pair | 40% |

The two tasks are not equally hard: guessing gets 1 in 4 on the first and 1 in 15 on the second. The pair score comes from 80 questions and one learner. Still, the gap was large, and synonym pairs are a real GRE question type, so I redesigned the site around it. The Case study page has the full story.

## How it works

- One Start button. Each session mixes review, new words and GRE-style questions.
- Spaced review. The site predicts the chance of remembering each word, and brings it back when that falls to 90%. The model is in `js/memory.js`.
- A log that can test the model. Every answer saves the prediction made before it. `analysis/calibration.sql` compares predicted recall with real recall. The growth rates are still assumptions until enough reviews are logged.

## Files

| Path | What it holds |
| --- | --- |
| `index.html` | Page shell, navigation and credits |
| `css/styles.css` | Colours, type and layout |
| `js/app.js` | Pages, study sessions, search, backup |
| `js/memory.js` | The spaced-review model |
| `js/comic-kit.js` | Characters and props for the comics |
| `js/word-art*.js` | One SVG drawing per word, in batches |
| `data/words.json` | Words, meanings, examples and memory hooks |
| `data/sets.json`, `comics.json`, `clusters.json`, `usage.json` | Word sets, comic scripts, synonym groups, usage notes |
| `data/q-*.json` | Practice questions: text completion (`tc`), synonym pairs (`se`), signal words (`sig`), double meanings (`dm`) |
| `data/study-log.json` | My quiz scores, used on the Case study page |
| `analysis/calibration.sql` | The query that checks the model |

It is plain HTML, CSS and JavaScript, with no framework and no build step.

## Run it

The page loads its data files, so it needs a small web server. Opening `index.html` directly will not work.

```
python3 -m http.server 8000
```

Then open http://localhost:8000.

Progress is saved in your own browser. Use the Progress page to back it up or move it to another device.

## Credits

The core sets use the word list by [GregMAT](https://www.gregmat.com). The A to Z list is by [Vince Kotchian](https://greverbalcourse.teachable.com/courses/555964). This site is not affiliated with GregMAT, Vince Kotchian or ETS.

Made by Linh Phạm, with help from Claude, an AI assistant, on the code and drawings.
