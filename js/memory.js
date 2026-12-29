/* Memory model. Each word has a "stability" s: the number of days until predicted recall falls to 90%.
   recall(t) = 0.9 ^ (days since last review / s). A word is due when that point is reached.
   The multipliers below are starting assumptions; the answer log exists so they can be checked and refitted. */
const DAY = 864e5, MASTERED = 21;
const recall = (m, now = Date.now()) => Math.pow(.9, Math.max(0, now - m.l) / DAY / m.s);
const dueAt = m => m.l + m.s * DAY;
// g: 0 = forgot, 1 = still learning, 2 = got it
function grade(m, g, now = Date.now()) {
  if (!m) return {s: [.4, 1, 3][g], l: now, n: 1, first: now};
  // answering again straight away proves little, so growth scales with how much of the interval has passed
  const waited = Math.min(1, Math.max(0, now - m.l) / DAY / (m.s * .8));
  const s = g === 2 ? Math.max(m.s * (1 + 1.3 * waited), .4) : g === 1 ? Math.max(1, m.s * .8) : Math.max(.4, m.s * .3);
  return {...m, s: Math.min(365, s), l: now, n: m.n + 1};
}
const endOfToday = () => { const d = new Date(); d.setHours(23, 59, 59, 999); return +d; };
const isDue = m => !!m && dueAt(m) <= endOfToday();
function whenText(m) {
  const at = dueAt(m); if (at <= endOfToday()) return 'later today';
  const d = Math.ceil((at - endOfToday()) / DAY); return d === 1 ? 'tomorrow' : d < 45 ? `in ${d} days` : `in ${Math.round(d / 30)} months`;
}
