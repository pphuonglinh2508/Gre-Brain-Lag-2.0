/* GRE Brain Lag: one page, plain JavaScript, no framework.
   Views are functions that return HTML; the address hash picks the view; data files load when first needed. */
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const stem = w => w.toLowerCase().slice(0, Math.max(4, w.length - 3));
const fold = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pct = x => Math.round(x * 100) + '%', num = n => n.toLocaleString('en-US');
const plural = (n, w) => `${num(n)} ${w}${n === 1 ? '' : 's'}`;

/* ---------- data ---------- */
const files = {};
const get = n => files[n] ||= fetch(`data/${n}.json`).then(r => { if (!r.ok) throw Error(n); return r.json(); }).catch(e => { delete files[n]; throw e; });
let WORDS = [], SETS = [], COMICS = {}, CLUSTERS = [], BY = {}, BYKEY = {}, FAM = {};
function script(src) { return new Promise((ok, no) => { const t = document.createElement('script'); t.src = src; t.onload = ok; t.onerror = no; document.head.append(t); }); }

/* ---------- saved state ---------- */
const LS = 'gbl-v2';
let S = {mem: {}, log: [], size: 0};
try { S = Object.assign(S, JSON.parse(localStorage.getItem(LS) || '{}')); } catch (e) {}
const keepLocal = () => { try { localStorage.setItem(LS, JSON.stringify(S)); } catch (e) {} };
const save = () => { keepLocal(); if (cloud) { clearTimeout(syncT); syncT = setTimeout(sync, 4000); } };

/* ---------- private sync (signed-in people who may save on this page) ----------
   Documents live under data/users/<id>/, which nobody else can read, the page's owner included for other people's.
   "progress" holds the word memory; answers are kept in one document per day. Two devices merge: the later review of a word wins. */
let cloud = null, syncT = 0, syncing = null, again = false, remote = {};
function merge(a, b) {
  const cleared = Math.max(a.cleared || 0, b.cleared || 0);
  const trim = x => (x.cleared || 0) < cleared ? {mem: Object.fromEntries(Object.entries(x.mem).filter(([, m]) => m.l > cleared)), log: x.log.filter(r => r[0] > cleared)} : x;
  a = trim(a); b = trim(b); const mem = {...a.mem};
  for (const [w, m] of Object.entries(b.mem)) if (!mem[w] || m.l > mem[w].l) mem[w] = m;
  const have = new Set(a.log.map(r => r[0] + r[1]));
  return {mem, cleared, log: [...a.log, ...b.log.filter(r => !have.has(r[0] + r[1]))].sort((x, y) => x[0] - y[0])};
}
const docsOf = x => {
  const out = {progress: JSON.stringify({cleared: x.cleared || 0, mem: Object.fromEntries(Object.entries(x.mem).sort((p, q) => p[0] < q[0] ? -1 : 1))})}, days = {};
  x.log.forEach(r => (days['log-' + new Date(r[0]).toISOString().slice(0, 10)] ||= []).push(r));
  for (const d in days) out[d] = JSON.stringify(days[d]); return out;
};
async function sync() {
  if (!cloud) return; if (syncing) { again = true; return syncing; }
  syncing = (async () => {
    const snap = await cloud.limit(1000).get(); if (snap.metadata.fromCache) return;
    remote = Object.fromEntries(snap.docs.map(d => [d.id, d.data().json])); const there = {mem: {}, log: [], cleared: 0};
    for (const [id, j] of Object.entries(remote)) { const v = JSON.parse(j); if (id === 'progress') { there.mem = v.mem; there.cleared = v.cleared; } else if (id.startsWith('log-')) there.log.push(...v); }
    const before = docsOf(S); Object.assign(S, merge(S, there)); keepLocal(); const now = docsOf(S);
    for (const id in now) if (now[id] !== remote[id]) await cloud.doc(id).set({json: now[id]});
    for (const id in remote) if (id.startsWith('log-') && !now[id]) await cloud.doc(id).delete();
    if (!F && WORDS.length && JSON.stringify(before) !== JSON.stringify(now)) document.activeElement?.id === 'q' ? drawFound() : route();
  })().catch(e => { if (e?.code !== 'unavailable' && e?.code !== 'resource_exhausted') cloud = null; }).finally(() => { syncing = null; if (again) { again = false; sync(); } });
  return syncing;
}
async function connect() {
  if (!window.claude?.use) return;
  try { const [db, user] = await Promise.all([claude.use('db'), claude.use('user')]), id = db && user && await user.id(); if (!id) return; cloud = db.collection('data/users/' + id); await sync(); if (cloud && !F && location.hash === '#progress') route(); } catch (e) { cloud = null; }
}
document.addEventListener('visibilitychange', () => { clearTimeout(syncT); sync(); });
/* every answer becomes one row: time, word, activity, result (0 / .5 / 1), recall predicted just before, days since last review, seconds taken */
function record(w, mode, r, t0) {
  const m = S.mem[w], now = Date.now();
  S.log.push([now, w, mode, r, m ? +recall(m, now).toFixed(3) : null, m ? +((now - m.l) / DAY).toFixed(3) : null, +Math.min(600, (now - t0) / 1e3).toFixed(1)]);
  if (S.log.length > 20000) S.log = S.log.slice(-20000);
}
const seen = () => Object.keys(S.mem).filter(w => BY[w]);
const due = () => seen().filter(w => isDue(S.mem[w])).sort((a, b) => recall(S.mem[a]) - recall(S.mem[b]));
const fresh = () => SETS.flatMap(s => s.w).filter((w, i, a) => !S.mem[w] && a.indexOf(w) === i);
const mastered = () => seen().filter(w => S.mem[w].s >= MASTERED);

/* ---------- pictures ---------- */
function panel(ref) {
  const [id, i] = ref.split('/'), c = COMICS[id], p = c.p[i], st = SETS.find(s => s.id === id);
  const label = [p.cap, ...(p.bub || []).map(b => b[1])].filter(Boolean).join(' ').replace(/\*/g, '');
  return `<div class="pic">${comicPanel(p, {n: id, w: st.w.map(w => [w]), keys: st.w.map(w => BY[w].k)}, label)}</div>`;
}
const ART_FILES = ['comic-kit', 'word-art', 'word-art-2', 'word-art-3', 'word-art-4', 'word-art-5', 'word-art-6', 'word-art-7', 'word-art-8', 'word-art-9', 'word-art-10', 'word-art-11', 'word-art-12', 'word-art-13', 'word-art-14', 'word-art-15', 'word-art-16', 'word-art-17', 'word-art-18', 'word-art-19'];
/* One word, one picture: its own drawn scene when there is one, otherwise the comic panel that uses the word. */
function picture(x) {
  const own = ART[x.w], older = WORD_ART[x.w];
  if (own) return `<div class="pic">${sceneSVG(own[1](), esc(own[0]))}</div>`;
  return older ? `<div class="pic">${older()}</div>` : panel(x.c);
}
const sayBtn = w => 'speechSynthesis' in window ? `<button class="btn" data-say="${esc(w)}">Hear it</button>` : '';
function say(w) { try { const u = new SpeechSynthesisUtterance(w); u.lang = 'en-US'; u.rate = .85; speechSynthesis.cancel(); speechSynthesis.speak(u); } catch (e) {} }
const same = x => [...new Set([...(BY[x.y] ? [x.y] : []), ...(FAM[x.w] || []).flatMap(c => c.w)])].filter(w => w !== x.w && BY[w]);

/* ---------- views ---------- */
const SIZES = [['Low energy', 'about 5 min', 4, 8, 2], ['Focused', 'about 10 min', 8, 14, 4], ['Challenge', 'about 15 min', 12, 22, 7]];
const planFor = i => { const [, , n, r, q] = SIZES[i], d = due().slice(0, r); return {rev: d, neu: fresh().slice(0, n), q: seen().length || n ? q : 0}; };
/* The Today scene follows the energy you pick: colour, headline and cast change together. */
const at = (name, x, y, z = 1) => `<g transform="translate(${x},${y})">${prop(name, z)}</g>`;
const MOODS = [
  ['Half asleep? Do a tiny one.', 'Mai dozes off by the sofa while Mochi the cat sleeps on it', () => at('moon', 372, 92, 1.1) + at('sofa', 190, 258, 2.1) + person('mai', 150, 262, 'sleep', 'stand') + cat(262, 214, 'sleep') + at('boba', 372, 258, 1.1)],
  ['Awake enough. Let’s go.', 'Mai reads a book while Mochi the cat watches', () => at('bulb', 176, 92, .9) + at('plant', 52, 258, 1.3) + person('mai', 176, 258, 'happy', 'hold', false, 1.2, 'book') + cat(318, 258, 'neutral', true, 1.35)],
  ['Final boss mode. Bà is watching.', 'Grandma Bà stands with hands on hips while Mai, Kevin and an angry Mochi get ready', () => at('bolt', 214, 88, 1.1) + person('ba', 72, 258, 'angry', 'hips', false, 1.25) + person('mai', 206, 258, 'shock', 'run', true) + person('kevin', 306, 258, 'smug', 'cheer') + cat(396, 258, 'angry', true, .95)]
];
const stage = (label, draw) => `<svg class="stage" viewBox="0 0 440 260" role="img" aria-label="${label}">${draw()}</svg>`;
const views = {
  today() {
    const d = due().length, any = seen().length, p = planFor(S.size);
    const parts = [p.rev.length && plural(p.rev.length, 'review'), p.neu.length && plural(p.neu.length, 'new word'), plural(p.q, 'question')].filter(Boolean).join(', ');
    return `<section class="mood m${S.size}"><div class="wrap hero"><div class="stack">
      <h1>${MOODS[S.size][0]}</h1>
      <p>${parts}, ${SIZES[S.size][1]}. ${any ? (d ? 'The words you’re closest to forgetting come first.' : 'Nothing is due, so this is all bonus.') : 'The site picks the words and brings them back before you forget them.'}</p>
      <div class="seg" role="group" aria-label="How much energy do you have?">${SIZES.map((z, k) => `<button data-size="${k}" aria-pressed="${k === S.size}">${z[0]}</button>`).join('')}</div>
      <p><button class="btn main big" data-start="today">Start</button></p></div>
      ${stage(MOODS[S.size][1], MOODS[S.size][2])}</div></section>
    <section class="band"><div class="wrap">${any ? `<div class="figs">
      <p><b>${num(any)}</b>words met</p><p><b>${num(d)}</b>ready to review</p><p><b>${num(mastered().length)}</b>mastered</p><p><b>${num(S.log.length)}</b>answers logged</p></div>`
      : `<div class="two"><div class="stack"><h2>How a session works</h2><p>Try to recall the meaning first, then turn the card and say honestly how it went. Your answer sets the day that word comes back.</p></div>
      <div class="stack"><h2>What’s inside</h2><p>1,878 words with Vietnamese meanings, 79 comic episodes and 2,577 practice questions. No account needed.</p></div></div>`}</div></section>
    <section class="band soft"><div class="wrap two"><div class="stack"><h2>Need a brain break?</h2><p>Read a comic episode instead. The bold words are vocabulary, and reading doesn’t count against you.</p><p><a class="btn" href="#${breakSet()}">Read an episode</a></p></div>
      <div class="stack"><h2>Missed a few days?</h2><p>There is no streak to lose. Start where you are: the words closest to being forgotten come first, and a session never grows past the length you chose.</p></div></div></section>`;
  },
  study() {
    return `<section class="band"><div class="wrap stack"><h1>Study</h1>
      <label for="q">Search 1,878 words by English, Vietnamese or meaning</label>
      <input class="search" id="q" type="search" placeholder="Try sad, or buồn" autocomplete="off" value="${esc(find.q)}">
      <div class="chips" role="group" aria-label="Filter">${[['all', 'All words'], ['due', 'Due'], ['weak', 'Weakest'], ['done', 'Mastered']].map(f => `<button class="chip" data-filter="${f[0]}" aria-pressed="${find.f === f[0]}">${f[1]}</button>`).join('')}</div>
      <div id="found" aria-live="polite"></div></div></section>
    <div id="allsets">${[['set-', 'Core sets', '37 sets, 1,107 words. Word list by <a href="https://www.gregmat.com">GregMAT</a>.'], ['more-', 'More words', 'An A to Z list by <a href="https://greverbalcourse.teachable.com/courses/555964">Vince Kotchian</a>. Words you met in the core sets keep their progress.']].map((g, i) => `<section class="band${i ? '' : ' soft'}"><div class="wrap stack"><h2>${g[1]}</h2><p class="mute">${g[2]}</p><div class="sets">
      ${SETS.filter(s => s.id.startsWith(g[0])).map(s => { const k = s.w.filter(w => S.mem[w]).length; return `<a href="#${s.id}"><b>${s.n}</b><h3>${esc(s.t)}</h3><div><small>${k ? `${k} of ${s.w.length} met` : `${s.w.length} words`}</small>${k ? `<div class="bar"><i style="width:${k / s.w.length * 100}%"></i></div>` : ''}</div></a>`; }).join('')}</div></div></section>`).join('')}</div>`;
  },
  set(id) {
    const s = SETS.find(x => x.id === id), c = COMICS[id], k = s.w.filter(w => !S.mem[w]).length;
    const list = SETS.filter(x => x.id.split('-')[0] === id.split('-')[0]), i = list.indexOf(s), nx = list[i + 1];
    return `<section class="band"><div class="wrap stack"><p><a href="#study">Back to Study</a></p><h1>${esc(s.t)}</h1><p>${id.startsWith('set') ? 'Core set' : 'More words, set'} ${s.n}. ${s.w.length} words in one ${c.p.length}-panel story. Tap a bold word to see its card. Word list by ${id.startsWith('set') ? 'GregMAT' : 'Vince Kotchian'}.</p>
      <p class="row"><button class="btn main" data-start="${id}">${k ? `Learn ${Math.min(k, 10)} new words` : 'Review this set'}</button>${nx ? `<a class="btn" href="#${nx.id}">Next set</a>` : ''}</p>
      <div class="strip">${c.p.map((p, j) => panel(id + '/' + j)).join('')}</div><h2>Words in this set</h2>${wordList(s.w)}</div></section>`;
  },
  practice() {
    const M = [['tc', 'Text completion', 'Choose the word the sentence needs. Same format as a one-blank GRE question.', 'The critic’s review was so <span class="blank">&nbsp;</span> that the cast framed it.'],
      ['se', 'Synonym pairs', 'Choose two words that give the sentence the same meaning. This is GRE sentence equivalence, and the hardest skill here.', 'Pick 2 of 6'],
      ['sig', 'Signal words', 'Use words like although and moreover to see which way the sentence turns.', '<mark>Although</mark> tired, she was…'],
      ['dm', 'Double meanings', 'Everyday words with a second meaning the GRE likes to test.', 'Does table mean furniture, or postpone?']];
    return `<section class="band"><div class="wrap stack"><h1>Practice</h1><p>Ten questions at a time, each with an explanation. Text completion also updates when a word comes back.</p>
      <div class="modes">${M.map(m => { const l = S.log.filter(r => r[2] === m[0]), a = l.filter(r => r[3] === 1).length; return `<article><h2>${m[1]}</h2><p>${m[2]}</p><p class="eg">${m[3]}</p><small>${l.length ? `${pct(a / l.length)} right in ${plural(l.length, 'question')}` : 'Not tried yet'}</small><button class="btn" data-start="${m[0]}" aria-label="Start ${m[1]}">Start 10 questions</button></article>`; }).join('')}</div></div></section>`;
  },
  progress() {
    const ks = seen(), L = S.log, lastMonth = L.filter(r => r[2] === 'card' && r[5] >= .5);
    const held = lastMonth.length ? lastMonth.filter(r => r[3] > 0).length / lastMonth.length : null;
    const bins = [[0, .7, 'under 70%'], [.7, .8, '70s'], [.8, .9, '80s'], [.9, .95, '90–95%'], [.95, 1.01, '95%+']].map(b => [b[2], ks.filter(w => { const r = recall(S.mem[w]); return r >= b[0] && r < b[1]; }).length]), top = Math.max(1, ...bins.map(b => b[1]));
    const cal = [[0, .8, 'Under 80%'], [.8, .9, '80 to 90%'], [.9, 1.01, 'Over 90%']].map(b => { const r = L.filter(x => x[4] != null && x[5] >= .5 && (x[2] === 'card' || x[2] === 'tc') && x[4] >= b[0] && x[4] < b[1]); return [b[2], r.length, r.length ? r.filter(x => x[3] > 0).length / r.length : 0]; });
    const weak = ks.map(w => [w, L.filter(r => r[1] === w && r[3] === 0).length]).filter(x => x[1]).sort((a, b) => b[1] - a[1] || S.mem[a[0]].s - S.mem[b[0]].s).slice(0, 8);
    return `<section class="band"><div class="wrap stack"><h1>${ks.length ? 'What you actually remember' : 'Your progress starts with one session'}</h1>
      ${ks.length ? `<div class="figs" style="margin-top:28px"><p><b>${num(ks.length)}</b>words met</p><p><b>${num(due().length)}</b>ready to review</p><p><b>${num(mastered().length)}</b>mastered</p><p><b>${held == null ? '–' : pct(held)}</b>recalled on review</p></div>
      <p class="mute">A word counts as mastered once the model expects you to hold it for ${MASTERED} days. Getting it right once is not enough: it takes about four spaced successes.</p>`
      : `<p>Finish a session and this page shows which words are fading, which keep tripping you up, and whether the site’s predictions about your memory are right. To see it with real numbers, <a href="#case-study">read the case study</a>.</p><p><button class="btn main" data-start="today">Start a session</button></p>`}</div></section>
    ${ks.length ? `<section class="band soft"><div class="wrap two"><div class="stack"><h2>Chance you’d recall each word right now</h2><div><div class="cols">${bins.map(b => `<div>${b[1] || ''}<i style="height:${b[1] / top * 85}%"></i></div>`).join('')}</div><div class="axis" style="display:grid;grid-template-columns:repeat(5,1fr);gap:6px;text-align:center">${bins.map(b => `<span>${b[0]}</span>`).join('')}</div></div></div>
      <div class="stack"><h2>Is the prediction any good?</h2><p>When the model says you have this chance, how often are you right?</p><div class="hbars">${cal.map(c => `<span>${c[0]}</span><div class="bar"><i style="width:${c[2] * 100}%"></i></div><span class="num">${c[1] ? pct(c[2]) : '–'}</span>`).join('')}</div><small>Uses reviews at least half a day apart: ${num(cal.reduce((a, c) => a + c[1], 0))} so far. Treat it as a hint until there are a few hundred.</small></div></div></section>
      ${weak.length ? `<section class="band"><div class="wrap stack"><h2>Words that keep slipping</h2>${wordList(weak.map(x => x[0]))}</div></section>` : ''}` : ''}
    <section class="band${ks.length ? ' soft' : ''}"><div class="wrap stack"><h2>Your data</h2><p>${cloud ? 'Your progress is saved privately to your Claude account, so it follows you between phone and computer.' : 'Everything stays in this browser. Take a copy to move to another device.'} You can open the answer log in Excel, SQL or Python.</p>
      <p class="row"><button class="btn" data-save="json">Save a backup</button><button class="btn" data-save="csv" ${L.length ? '' : 'disabled'}>Export answer log (CSV)</button><label class="btn" for="imp">Restore a backup</label><input id="imp" type="file" accept=".json,application/json" style="position:absolute;opacity:0;width:1px;height:1px"></p>
      <p class="mute">Backups from the first version of this site work here too.</p><p id="msg" role="status"></p>
      <details><summary>Start over</summary><p>This erases every word and answer you have saved here, on all your devices. Save a backup first if you may want them.</p><p style="margin-top:12px"><button class="btn" data-reset>Erase my progress</button></p></details></div></section>`;
  },
  'case-study'() {
    return `<section class="sun"><div class="wrap hero"><div class="stack"><h1>Knowing a word is not the same as using it</h1>
      <p>While studying for the GRE, Linh Phạm built this site and logged 4,134 vocabulary answers in it over eleven weeks. The scores showed a gap that the first design had hidden, so the second design is built around it.</p></div>
      <div class="two" style="gap:20px"><p><b style="font-size:clamp(52px,8vw,84px);line-height:1;display:block;font-weight:800;letter-spacing:-.04em">87%</b>right when asked what a word means</p><p><b style="font-size:clamp(52px,8vw,84px);line-height:1;display:block;font-weight:800;letter-spacing:-.04em">40%</b>right when asked to find its synonym pair</p></div></div></section>
    <section class="band"><div class="wrap two"><div class="stack"><h2>Every quiz, October 1 to December 19, 2026</h2><p>Each dot is one quiz. The line is the overall score.</p><div id="strip"></div></div>
      <div class="stack"><h2>How far this evidence goes</h2><p>The two formats are not equally hard. Guessing gets a meaning question right 1 time in 4, and a pick-two-of-six question 1 time in 15. So a gap was expected; its size is what mattered, because sentence equivalence is a real GRE question type.</p>
      <p>The pair score rests on 80 questions from one learner. The first 60 went 19 right; the last 20, in December, went 13 right. That is encouraging, but 20 questions are too few to call a trend.</p><p>The first version saved only totals for each word. It could say that a word was missed twice, but not when, or after how long. That made forgetting impossible to measure.</p></div></div></section>
    <section class="band soft"><div class="wrap stack"><h2>What changed because of it</h2><div class="two"><div class="stack"><h3>Before</h3><p>Six equal menu buttons. The learner had to pick an activity, and it was usually a meaning quiz: 56 of 76 sessions.</p><p>Progress counted right answers. 176 of 1,284 words had been answered only once, correctly, and looked learned.</p><p>One 46.2 MB file, loaded in full before the first card.</p></div>
      <div class="stack"><h3>After</h3><p>One Start button. Every session mixes recall, new words and GRE-style questions, synonym pairs included.</p><p>Progress predicts recall. A word is mastered only after about four successes spread over weeks.</p><p>About 3.1 MB in total, with each question bank loaded only when it is used.</p></div></div></div></section>
    <section class="band"><div class="wrap two"><div class="stack"><h2>How the site decides when a word returns</h2><p>Memory fades along a curve. Each successful recall makes the next curve flatter, so the gaps grow. The site brings a word back when it expects a 90% chance of recall.</p><div class="chips" role="group" aria-label="Scenario"><button class="chip" data-curve="22222" aria-pressed="true">Always got it</button><button class="chip" data-curve="22022" aria-pressed="false">Forgot once</button></div><p id="curvetext" role="status"></p></div>
      <div><svg class="curve" id="curve" role="img" aria-label="Predicted recall over 80 days, with a jump back to 100% at each review"></svg></div></div></section>
    <section class="band soft"><div class="wrap stack"><h2>Is the model right?</h2><p>The site predicts the chance of remembering a word before each answer, then saves the prediction, the result and the days since the last review. The growth rates are still assumptions. After a few hundred spaced reviews, the log can show whether “90%” really means 90%.</p>
      <details><summary>See the SQL</summary><p>It groups reviews by predicted recall, in steps of 5 points, and compares each group with how often the word was really recalled.</p><pre class="sql"><code>SELECT ROUND(predicted_recall * 20)
         / 20 AS predicted,
       AVG(CASE WHEN result > 0
           THEN 1.0 ELSE 0 END)
         AS recalled,
       COUNT(*) AS reviews
FROM answer_log
WHERE days_since_review >= 0.5
  AND activity IN ('card', 'tc')
GROUP BY 1
ORDER BY 1;</code></pre></details></div></section>
    <section class="band"><div class="wrap stack"><h2>Try it</h2><p>The shortest session is four new words and two questions.</p><p><button class="btn main big" data-start="demo">Start a short session</button></p></div></section>`;
  }
};
const breakSet = () => { const w = seen().sort((a, b) => S.mem[b].l - S.mem[a].l)[0]; return w ? BY[w].c.split('/')[0] : 'set-1'; };
const wordList = ws => `<ul class="words">${ws.map(w => { const x = BY[w], m = S.mem[w]; return `<li><button data-word="${esc(x.k)}"><b>${esc(w)}</b><span>${esc(x.d)}</span><i>${m ? (m.s >= MASTERED ? 'mastered' : isDue(m) ? 'due' : 'learning') : ''}</i></button></li>`; }).join('')}</ul>`;

/* ---------- search ---------- */
const find = {q: '', f: 'all'};
// everyday words people search with, and the plainer words the definitions use
const THEME = {sad: 'gloom gloomy sorrow sorrowful mournful grief dejected miserable depressed unhappy melancholy', angry: 'anger rage furious irritable hostile', happy: 'joy joyful cheerful delight merry', brief: 'short concise fleeting temporary momentary', lazy: 'idle sluggish inactive', stubborn: 'obstinate unyielding', rude: 'disrespectful impolite insolent', talkative: 'chatty wordy', calm: 'peaceful tranquil composed', brave: 'courage bold fearless'};
THEME.buon = THEME.sad + ' sad';
function search(q) {
  q = fold(q.trim()); if (!q) return WORDS.map(x => x.w);
  const whole = new RegExp('(^|[^a-z])' + q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '($|[^a-z])');
  const theme = THEME[q] && new RegExp('\\b(' + THEME[q].split(' ').join('|') + ')\\b');
  return WORDS.map(x => {
    const w = fold(x.w); let n = 0;
    if (w === q) n = 9; else if (w.startsWith(q)) n = THEME[q] ? 1 : 7; else if (fold(x.y) === q) n = 6;
    else if ((FAM[x.w] || []).some(c => whole.test(fold(c.t)) || c.w.includes(q))) n = 5;
    else if (whole.test(fold(x.d))) n = 4; else if (theme && (theme.test(fold(x.d)) || theme.test(fold(x.y)))) n = 3.5; else if (whole.test(fold(x.v))) n = 3; else if (q.length > 2 && w.includes(q)) n = 2;
    return [x.w, n];
  }).filter(x => x[1]).sort((a, b) => b[1] - a[1]).map(x => x[0]);
}
function drawFound() {
  const on = find.q.trim() || find.f !== 'all'; $('#allsets').hidden = !!on; if (!on) { $('#found').innerHTML = ''; return; }
  let r = search(find.q);
  if (find.f === 'due') r = r.filter(w => isDue(S.mem[w])); if (find.f === 'done') r = r.filter(w => S.mem[w]?.s >= MASTERED);
  if (find.f === 'weak') r = r.filter(w => S.mem[w]).sort((a, b) => S.mem[a].s - S.mem[b].s).slice(0, 40);
  $('#found').innerHTML = r.length ? `<p class="mute" style="padding-bottom:10px">${plural(r.length, 'word')}${r.length > 60 ? ', showing the first 60' : ''}</p>${wordList(r.slice(0, 60))}` : `<p>${find.q.trim() ? 'No words match. Try a simpler meaning, such as angry or brief.' : 'Nothing here yet. Words appear after your first sessions.'}</p>`;
}

/* ---------- word details ---------- */
async function openWord(key) {
  const x = BYKEY[key]; if (!x) return; const m = S.mem[x.w], d = $('#dlg'), sm = same(x);
  d.innerHTML = `<div class="stack"><div class="row" style="justify-content:space-between"><h2 class="w sm">${esc(x.w)}</h2><button class="btn" data-close>Close</button></div>
    <p class="pron">${esc(x.p)}${x.s ? ', ' + esc(x.s) : ''}</p><p class="def">${esc(x.d)}</p><p class="vn" lang="vi">${esc(x.v)}</p>${picture(x)}<p class="mn">${esc(x.m)}</p><p>${esc(x.e)}</p><p id="use"></p>
    ${sm.length ? `<h3>Close in meaning</h3><div class="chips">${sm.slice(0, 8).map(w => `<button class="chip" data-word="${esc(BY[w].k)}">${esc(w)}</button>`).join('')}</div>` : ''}
    <p class="row">${sayBtn(x.w)}<a class="btn" href="#${x.c.split('/')[0]}">See it in a comic</a></p><p class="mute">${m ? `Seen ${plural(m.n, 'time')}. Comes back ${isDue(m) ? 'today' : whenText(m)}.` : 'You haven’t studied this word yet.'}</p></div>`;
  if (!d.open) d.showModal(); d.scrollTop = 0;
  try { const u = Object.fromEntries(await get('usage')); if (u[x.w] && $('#use', d)) $('#use', d).textContent = u[x.w]; } catch (e) {}
}

/* ---------- questions ---------- */
async function questions(mode, n, prefer = []) {
  const all = await get('q-' + mode), pool = shuffle(all), p = new Set(prefer);
  let pick;
  if (mode === 'tc') { const core = new Set(SETS.slice(0, 3).flatMap(s => s.w)), known = pool.filter(q => S.mem[q.w]); const near = pool.filter(q => p.has(q.w)); pick = [...new Set([...near, ...(known.length >= n ? known : [...known, ...pool.filter(q => core.has(q.w))])])]; }
  else if (mode === 'se') { const k = pool.filter(q => q.a.some(w => S.mem[w])); pick = [...new Set([...k, ...pool])]; }
  else pick = pool;
  return pick.slice(0, n).map(q => {
    if (mode === 'dm') {
      const b = Math.random() < .65, words = t => new Set((t.toLowerCase().match(/[a-z]{4,}/g) || []).map(k => k.slice(0, 5))), mine = new Set([...words(q.a), ...words(q.b)]);
      const others = pool.filter(o => o.w !== q.w && ![...words(o.b)].some(k => mine.has(k))).slice(0, 2).map(o => o.b);
      return {type: 'q', mode, w: q.w, ask: `What does ${q.w} mean here?`, html: esc(b ? q.sb : q.sa).replace(/\*([^*]+)\*/g, '<mark>$1</mark>'), opts: shuffle([{t: q.a, ok: !b}, {t: q.b, ok: b}, ...others.map(t => ({t, ok: false}))]), need: 1, why: q.t};
    }
    const ans = q.a || [q.c[0]];
    return {type: 'q', mode, w: q.w, ans, ask: mode === 'se' ? 'Choose the two words that give the sentence the same meaning' : mode === 'sig' ? 'Follow the highlighted signal, then choose the word' : 'Choose the word that fits',
      raw: q.s, html: sentence(q.s), opts: shuffle(q.c.map(t => ({t, ok: ans.includes(t)}))), need: ans.length, why: q.x};
  });
}
const sentence = (s, fill) => esc(s).replace(/\[\[(.+?)\]\]/g, '<mark>$1</mark>').replace(/___/g, fill ? `<span class="blank full">${esc(fill)}</span>` : '<span class="blank" role="img" aria-label="blank">&nbsp;</span>');

/* ---------- focus session ---------- */
let F = null;
async function start(kind) {
  let items = []; const cards = ws => ws.map(w => ({type: 'card', w}));
  try {
    if (views[kind] || kind === 'demo') {
      const p = planFor(kind === 'demo' ? 0 : S.size), c = [...p.rev, ...p.neu];
      const pairs = Math.max(1, Math.floor(p.q / 3)), q = shuffle([...await questions('tc', p.q - pairs, c), ...await questions('se', pairs)]);
      items = [...cards(p.rev), ...cards(p.neu), ...q];
    } else if (SETS.some(s => s.id === kind)) {
      const s = SETS.find(s => s.id === kind), n = s.w.filter(w => !S.mem[w]);
      items = cards(n.length ? n.slice(0, 10) : shuffle(s.w));
    } else items = await questions(kind, 10);
  } catch (e) { const m = $('#msg') || $('main').insertAdjacentElement('afterbegin', Object.assign(document.createElement('p'), {id: 'msg', className: 'wrap'})); m.textContent = 'The questions didn’t load. Check your connection and press Start again.'; return; }
  F = {items, i: 0, total: items.length, ok: 0, part: 0, miss: 0, again: {}, back: document.activeElement}; $('#focus').hidden = false; document.body.style.overflow = 'hidden'; $$('header,main,footer').forEach(e => e.inert = true); step();
}
function shell(body) {
  const f = $('#focus'); f.innerHTML = `<div><div class="fbar"><button class="link" data-exit>Stop here</button><div class="bar" role="progressbar" aria-label="Session progress" aria-valuemin="0" aria-valuemax="${F.items.length}" aria-valuenow="${F.i}"><i style="width:${F.i / F.items.length * 100}%"></i></div></div>${body}</div>`; f.scrollTop = 0;
}
function step() {
  if (F.i >= F.items.length) return done(); const it = F.items[F.i]; F.t0 = Date.now(); F.picked = []; F.open = false; F.answered = false;
  if (it.type === 'card') { const x = BY[it.w]; shell(`<div class="card front"><p class="mute">${S.mem[x.w] ? 'What does this mean?' : 'New word: any guess?'}</p><h2 class="w" tabindex="-1">${esc(x.w)}</h2><p class="pron">${esc(x.p)}${x.s ? ', ' + esc(x.s) : ''}</p>${sayBtn(x.w)}</div><div class="grades" style="grid-template-columns:1fr"><button class="btn main big" data-reveal>Show the meaning</button></div>`); $('#focus .w').focus({preventScroll: true}); return; }
  shell(`<div class="stack"><p class="mute" id="ask" tabindex="-1">${esc(it.ask)}</p><p class="sent">${it.html}</p><div class="opts${it.need > 1 ? ' six' : ''}">${it.opts.map((o, i) => `<button class="opt" data-opt="${i}" ${it.need > 1 ? 'aria-pressed="false"' : ''}>${esc(o.t)}<span></span></button>`).join('')}</div><div id="why" class="stack" role="status"></div></div>`); $('#ask').focus({preventScroll: true});
}
function reveal() {
  const x = BY[F.items[F.i].w], m = S.mem[x.w]; F.open = true; F.think = Date.now();
  const L = ['Forgot', 'Still learning', 'Got it'];
  shell(`<div class="card stack"><div class="row" style="justify-content:space-between"><h2 class="w sm" tabindex="-1">${esc(x.w)}</h2>${sayBtn(x.w)}</div><p class="def">${esc(x.d)}</p><p class="vn" lang="vi">${esc(x.v)}</p>
    <div class="back">${picture(x)}<div class="stack"><p class="mn">${esc(x.m)}</p><details><summary>Example and synonyms</summary><p>${esc(x.e)}</p><p style="margin-top:10px"><b>Close in meaning:</b> ${esc([...new Set([x.y, ...same(x)])].filter(Boolean).slice(0, 6).join(', '))}</p></details></div></div></div>
    <div class="grades">${L.map((l, g) => `<button class="btn" data-grade="${g}">${l}<span>${whenText(grade(m, g))}</span></button>`).join('')}</div>`); $('#focus .w').focus({preventScroll: true});
}
function gradeCard(g) {
  const w = F.items[F.i].w, isNew = !S.mem[w]; record(w, 'card', [0, .5, 1][g], F.t0); S.mem[w] = grade(S.mem[w], g); save();
  [() => F.miss++, () => F.part++, () => F.ok++][g]();
  if (g === 0 && (F.again[w] || 0) < 2) { F.again[w] = (F.again[w] || 0) + 1; F.items.splice(Math.min(F.items.length, F.i + 4), 0, {type: 'card', w}); }
  F.i++; step();
}
function choose(i) {
  const it = F.items[F.i]; if (F.answered) return; const k = F.picked.indexOf(i); k >= 0 ? F.picked.splice(k, 1) : F.picked.push(i);
  if (it.need > 1) $$('#focus .opt').forEach((b, j) => b.setAttribute('aria-pressed', F.picked.includes(j)));
  if (F.picked.length < it.need) return;
  F.answered = true; const right = F.picked.filter(j => it.opts[j].ok).length, r = right === it.need ? 1 : right ? .5 : 0;
  record(it.w, it.mode, r, F.t0); if (it.mode === 'tc') S.mem[it.w] = grade(S.mem[it.w], r === 1 ? 2 : 0); save();
  r === 1 ? F.ok++ : r ? F.part++ : F.miss++;
  $$('#focus .opt').forEach((b, j) => { b.disabled = true; const o = it.opts[j]; if (o.ok) { b.classList.add('right'); $('span', b).textContent = F.picked.includes(j) ? '✓ Correct' : '✓ Answer'; } else if (F.picked.includes(j)) { b.classList.add('wrong'); $('span', b).textContent = '✕ Not this'; } });
  if (it.raw) $('#focus .sent').innerHTML = sentence(it.raw, it.ans.join(' / '));
  const x = BY[it.w];
  $('#why').innerHTML = `<h3>${r === 1 ? 'Correct' : r ? 'One of the two' : 'Not this time'}</h3><p>${esc(it.why || '')}</p>${x && it.mode !== 'dm' ? `<p><b>${esc(x.w)}</b>: ${esc(x.d)}. <span lang="vi">${esc(x.v)}</span></p>` : ''}<p><button class="btn main" data-next>Continue</button></p>`;
  const n = $('[data-next]'); n.focus({preventScroll: true}); n.scrollIntoView({block: 'nearest'});
}
function done() {
  const d = due().length, soon = [...new Set(F.items.filter(x => x.type === 'card').map(x => x.w))].slice(0, 12);
  shell(`<div class="stack">${stage('Mai cheers and Mochi the cat smiles', () => person('mai', 170, 258, 'happy', 'cheer', false, 1.15) + cat(292, 258, 'happy', true, 1.25))}<h1 tabindex="-1">Done. That counts.</h1><p>${plural(F.ok, 'right answer')}, ${num(F.part)} partly there, ${num(F.miss)} to see again.</p>${soon.length ? `<h3>When these come back</h3><table><tbody>${soon.map(w => `<tr><td><b>${esc(w)}</b></td><td>${whenText(S.mem[w])}</td></tr>`).join('')}</tbody></table>` : ''}<p class="mute">${d ? `${plural(d, 'word')} ready whenever you have the energy.` : 'Nothing else is due today.'}</p><p class="row"><button class="btn main" data-exit>Finish</button><button class="btn" data-more>See my progress</button></p></div>`); $('#focus h1').focus({preventScroll: true});
}
function leave(to) { $('#focus').hidden = true; $('#focus').innerHTML = ''; document.body.style.overflow = ''; sync(); $$('header,main,footer').forEach(e => e.inert = false); F = null; if (to && location.hash !== to) location.hash = to; else route(); }

/* ---------- case study charts ---------- */
async function strip() {
  const L = await get('study-log'), rows = [['meaning', 'Meaning quizzes', 'var(--sky)'], ['pairs', 'Synonym pairs, pick 2 of 6', 'var(--pop)']];
  if (!$('#strip')) return;
  $('#strip').innerHTML = rows.map(([k, name, c]) => { const r = L.filter(x => x.k === k), q = r.reduce((a, x) => a + x.n, 0), avg = r.reduce((a, x) => a + x.s, 0) / q, used = {};
    return `<div class="dhead"><span><b style="font-size:17px">${name}</b><br><small>${r.length} quizzes, ${num(q)} questions</small></span><b style="color:${c}">${pct(avg)}</b></div><div class="dots" style="--c:${c}" role="img" aria-label="${name}: ${pct(avg)} overall">${r.map(x => { const p = x.s / x.n * 100, b = Math.round(p / 2.5), n = used[b] = (used[b] ?? -1) + 1; return `<i style="left:${p}%;bottom:${(n % 6) * 11}px"></i>`; }).join('')}<b style="left:${avg * 100}%"></b></div>`; }).join('') + '<div class="axis"><span>0% right</span><span>50%</span><span>100%</span></div>';
}
let curveCase = '22222';
function curve() {
  const v = $('#curve'); if (!v) return; const W = v.clientWidth, H = 270, T = 80, x = t => 40 + t / T * (W - 50), y = r => 14 + (1 - r) / .15 * (H - 50);
  let m = null, t = 0, d = '', marks = '', days = [];
  for (const c of curveCase) { m = grade(m, +c, t * DAY); days.push(Math.round(t)); marks += t <= T ? `<circle cx="${x(t)}" cy="${y(1)}" r="6" fill="${c === '2' ? 'var(--sky)' : 'var(--pop)'}"/>` : ''; const end = Math.min(T, t + m.s); d += `M${x(Math.min(t, T))},${y(1)}`; for (let i = 1; i <= 24; i++) { const u = t + (end - t) * i / 24; if (u <= T) d += `L${x(u)},${y(recall(m, u * DAY))}`; } t += m.s; }
  v.innerHTML = [1, .95, .9].map(r => `<line x1="40" x2="${W - 10}" y1="${y(r)}" y2="${y(r)}" stroke="var(--line)" ${r === .9 ? 'stroke-dasharray="5 5" style="stroke:var(--mute)"' : ''}/><text x="0" y="${y(r) + 4}">${pct(r)}</text>`).join('') + `<path d="${d}" fill="none" stroke="var(--sky)" stroke-width="3"/>${marks}` + [0, 20, 40, 60, 80].map(q => `<text x="${x(q)}" y="${H - 4}" text-anchor="${q === 80 ? 'end' : q ? 'middle' : 'start'}">day ${q}</text>`).join('');
  $('#curvetext').textContent = `Reviews fall on days ${days.join(', ')}. ${curveCase.includes('0') ? 'One miss shortens the gap, then it grows again.' : 'Each gap is a little over twice the last.'}`;
}
addEventListener('resize', curve);

/* ---------- backup ---------- */
async function keep(kind) {
  const day = new Date().toLocaleDateString('en-CA');
  const data = kind === 'csv' ? 'answered_at,word,activity,result,predicted_recall,days_since_review,seconds\n' + S.log.map(r => [new Date(r[0]).toISOString(), `"${String(r[1]).replace(/"/g, '""')}"`, ...r.slice(2).map(v => v ?? '')].join(',')).join('\n') : JSON.stringify({app: 'gre-brain-lag', v: 2, ...S});
  const name = kind === 'csv' ? `answer-log-${day}.csv` : `gre-brain-lag-${day}.json`;
  try {
    if (window.claude?.use) { const dl = await claude.use('downloads'); if (!dl) throw 0; await dl.save({filename: name, data}); }
    else { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data])); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2e3); }
    note('Saved.');
  } catch (e) { note('The file wasn’t saved. You can try again.'); }
}
const note = t => { if ($('#msg')) $('#msg').textContent = t; };
function restore(text) {
  let d; try { d = JSON.parse(text); } catch (e) {} const ok = v => typeof v === 'number' && isFinite(v); let n = 0;
  if (d?.app === 'gre-brain-lag' && d.mem) {
    for (const [w, m] of Object.entries(d.mem)) if (BY[w] && ok(m.s) && m.s > 0 && ok(m.l) && ok(m.n) && (!S.mem[w] || S.mem[w].l < m.l)) { S.mem[w] = {s: m.s, l: m.l, n: m.n}; n++; }
    const have = new Set(S.log.map(r => r[0] + r[1])); S.log = [...S.log, ...(Array.isArray(d.log) ? d.log : []).filter(r => Array.isArray(r) && ok(r[0]) && typeof r[1] === 'string' && ['card', 'tc', 'se', 'sig', 'dm'].includes(r[2]) && ok(r[3]) && r.slice(4).every(v => v === null || ok(v)) && !have.has(r[0] + r[1]))].sort((a, b) => a[0] - b[0]);
  } else if (d?.stats) { // first version: only right / wrong totals, so start from a cautious estimate
    for (const [k, v] of Object.entries(d.stats)) { const x = BYKEY[k] || (k.startsWith('r:') ? null : BY[k.slice(k.indexOf(':') + 1)]); if (!x || S.mem[x.w] || !ok(v.t) || !ok(v.r) || !ok(v.w)) continue; const net = v.r - v.w; S.mem[x.w] = {s: net <= 0 ? 1 : net === 1 ? 3 : net === 2 ? 6 : 10, l: v.t, n: v.r + v.w}; n++; }
  } else return note('That file isn’t a GRE Brain Lag backup.');
  save(); route(); note(`Restored ${plural(n, 'word')}.`);
}

/* ---------- routing and events ---------- */
function route() {
  const h = location.hash.slice(1) || 'today', isSet = SETS.some(s => s.id === h), v = isSet ? 'set' : views[h] && h !== 'set' ? h : 'today';
  $('main').innerHTML = views[v](h);
  $$('header a').forEach(a => { const on = a.hash === '#' + (isSet ? 'study' : v) && !a.matches('.brand'); on ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'); });
  if (v === 'study') drawFound(); if (v === 'case-study') { strip().catch(() => {}); curve(); }
}
addEventListener('hashchange', () => { if (F) leave(location.hash); else { if ($('#dlg').open) $('#dlg').close(); route(); } scrollTo(0, 0); $('main').focus({preventScroll: true}); });
document.addEventListener('click', e => {
  if (e.target.closest('#dlg a')) $('#dlg').close();
  const b = e.target.closest('button,[data-word]'); if (!b) return; const d = b.dataset;
  if (d.word) return openWord(d.word); if (d.say) return say(d.say); if ('close' in d) return $('#dlg').close();
  if (d.size) { S.size = +d.size; save(); route(); $('.mood')?.classList.add('swap'); $(`[data-size="${S.size}"]`).focus(); return; }
  if (d.start) { b.disabled = true; return start(d.start).finally(() => { b.disabled = false; }); }
  if (d.filter) { find.f = d.filter; $$('[data-filter]').forEach(x => x.setAttribute('aria-pressed', x === b)); return drawFound(); }
  if (d.curve) { curveCase = d.curve; $$('[data-curve]').forEach(x => x.setAttribute('aria-pressed', x === b)); return curve(); }
  if (d.save) return keep(d.save); if ('reset' in d) { S = {mem: {}, log: [], size: S.size, cleared: Date.now()}; save(); route(); return note('Your progress has been erased.'); }
  if ('exit' in d) return leave(); if ('more' in d) return leave('#progress'); if ('reveal' in d) return reveal(); if (d.grade) return gradeCard(+d.grade); if (d.opt) return choose(+d.opt); if ('next' in d) { F.i++; step(); }
});
document.addEventListener('input', e => { if (e.target.id === 'q') { find.q = e.target.value; drawFound(); } });
document.addEventListener('change', e => { if (e.target.id === 'imp' && e.target.files[0]) e.target.files[0].text().then(restore); });
document.addEventListener('keydown', e => {
  if (!F || $('#dlg').open || e.metaKey || e.ctrlKey || e.altKey) return; if (e.key === 'Escape') return leave(); const it = F.items[F.i]; if (!it || e.target.closest('button,summary') && (e.key === ' ' || e.key === 'Enter')) return;
  if (it.type === 'card' && !F.open && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); reveal(); }
  else if (it.type === 'card' && F.open && '123'.includes(e.key)) gradeCard(+e.key - 1);
  else if (it.type === 'q' && !F.answered && +e.key >= 1 && +e.key <= it.opts.length) choose(+e.key - 1);
});
(async () => {
  try {
    const fonts = document.fonts ? Promise.race([Promise.all(['500 16px', '800 16px'].map(f => document.fonts.load(f + ' "Be Vietnam Pro"'))), new Promise(r => setTimeout(r, 2500))]).catch(() => {}) : 0;
    const [w, s, c, k] = await Promise.all([get('words'), get('sets'), get('comics'), get('clusters'), ART_FILES.reduce((p, f) => p.then(() => script(`js/${f}.js`)), Promise.resolve()), fonts]);
    WORDS = w; SETS = s; CLUSTERS = k; c.forEach(x => { COMICS[x.id] = x; }); w.forEach(x => { BY[x.w] = x; BYKEY[x.k] = x; });
    k.forEach(x => x.w.forEach(y => (FAM[y] ||= []).push(x)));
    route(); connect();
  } catch (e) { console.error(e); $('main').innerHTML = '<div class="wrap loading stack"><h1>The words didn’t load</h1><p>Check your connection, then reload the page.</p></div>'; }
})();
