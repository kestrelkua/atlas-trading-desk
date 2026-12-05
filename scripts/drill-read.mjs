/**
 * Reading a drill chart, shared by the deck builder (scripts/drills.mjs) and the app
 * (src/drills.ts), so the pattern names and the answer key are worked out one way.
 * Everything is measured from the bars: [open, high, low, close].
 */

const sd = (a) => {
  const m = a.reduce((s, x) => s + x, 0) / a.length;
  return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / Math.max(1, a.length - 1));
};

/** Daily swing: the standard deviation of daily log returns over the bars. */
export function swing(b) {
  const r = b.slice(1).map((x, i) => Math.log(x[3] / b[i][3]));
  return sd(r) || 0.01;
}

/** The pattern the visible bars show, checked in this order. `line`: closes only, so no gaps. */
export function classify(b, line = false) {
  const n = b.length;
  const c = b.map((x) => x[3]);
  const s = swing(b);
  const last = c[n - 1];
  if (!line)
    for (let i = n - 5; i < n; i++) {
      const g = b[i][0] / c[i - 1] - 1;
      if (Math.abs(g) > Math.max(0.03, 2.5 * s)) return 'gap';
    }
  const hi = Math.max(...b.slice(0, -1).map((x) => x[1]));
  const lo = Math.min(...b.slice(0, -1).map((x) => x[2]));
  if (last >= hi) return 'breakout';
  if (last <= lo) return 'breakdown';
  const range = (xs) => (Math.max(...xs.map((x) => x[1])) - Math.min(...xs.map((x) => x[2]))) / xs[xs.length - 1][3];
  const recent = range(b.slice(-10));
  const before = [b.slice(0, 10), b.slice(10, 20), b.slice(20, 30)].map(range);
  if (recent < 0.6 * (before.reduce((a, x) => a + x, 0) / 3)) return 'squeeze';
  const z = (from, to) => Math.log(c[to] / c[from]) / (s * Math.sqrt(to - from));
  const early = z(0, n - 9), late = z(n - 9, n - 1);
  if (early < -1 && late > 1.2) return 'bounce';
  if (early > 1 && late < -1.2) return 'pullback';
  const all = z(0, n - 1);
  if (all > 1.2) return 'uptrend';
  if (all < -1.2) return 'downtrend';
  return 'range';
}

/**
 * The sideways band, in %: ±1.5% over 10 trading days, because even a 2% move over two
 * weeks can be a good trade. Shorter and longer windows scale with the square root of
 * time (5 days ±1.1%, 20 days ±2.1%); the long-term cards set their own (±3% over 30).
 */
export const band = (ahead) => 1.5 * Math.sqrt(ahead / 10);

/** Up (1), down (-1) or sideways (0) over `ahead` days after the last shown bar. */
export function answer(b, show, ahead, cut = band(ahead)) {
  const move = (b[show - 1 + ahead][3] / b[show - 1][3] - 1) * 100;
  return { ans: move > cut ? 1 : move < -cut ? -1 : 0, move };
}

/**
 * Whether the days after the cut went one clear way, judged on every close, not just the
 * last: a card where it dropped for a week and then rallied back has no fair answer, so
 * the decks leave those out. Up: it ends at least twice the band higher, never dips more
 * than 0.6 of the band first, and keeps at least 60% of its best gain. Down mirrors it.
 * Sideways: it ends inside the band, and no close strays past 1.5 times the band on the
 * way. Returns the answer, or null if ambiguous.
 */
export function decisive(b, show, ahead, cut = band(ahead)) {
  const c0 = b[show - 1][3];
  const r = b.slice(show, show + ahead).map((x) => (x[3] / c0 - 1) * 100);
  const end = r[r.length - 1], hi = Math.max(...r), lo = Math.min(...r);
  if (end >= 2 * cut && lo >= -0.6 * cut && end >= 0.6 * hi) return 1;
  if (end <= -2 * cut && hi <= 0.6 * cut && end <= 0.6 * lo) return -1;
  if (Math.abs(end) <= cut && hi <= 1.5 * cut && lo >= -1.5 * cut) return 0;
  return null;
}

/**
 * Picks how many days a card asks about: somewhere from `min` to `max`, ending where the
 * move gave a good exit. A day counts only if the move up to it was decisive (above), it
 * closed at the move's best level so far, and the next two closes didn't beat it, so it was
 * a real swing high or low. Among those, the strongest move wins, nudged toward the middle
 * of the range. Calm cards pick the sideways day nearest the middle. Null if none fits.
 */
export function bestExit(b, show, min, max, cutFor = band) {
  const c0 = b[show - 1][3];
  const mid = (min + max) / 2;
  let best = null;
  for (let h = min; h <= max && show + h + 2 <= b.length; h++) {
    const cut = cutFor(h);
    const d = decisive(b, show, h, cut);
    if (d === null) continue;
    const r = b.slice(show, show + h).map((x) => (x[3] / c0 - 1) * 100);
    const end = r[h - 1];
    let score;
    if (d === 0) score = 1 - Math.abs(h - mid) * 0.1;
    else {
      const later = b.slice(show + h, show + h + 2).map((x) => (x[3] / c0 - 1) * 100);
      const extreme = d > 0 ? Math.max(...r, ...later) : Math.min(...r, ...later);
      if (end !== extreme) continue;
      score = Math.abs(end) / cut - Math.abs(h - mid) * 0.15;
    }
    if (!best || score > best.score) best = { ahead: h, ans: d, move: end, score };
  }
  return best;
}

/**
 * Credit for a call. Full credit is unchanged: the exact answer at the exit. Half credit:
 * the call was wrong at the exit, but on one of the ghost days after it (up to `days`), the
 * move became what you called, judged with that day's own band. You were early, not wrong:
 * staying a little longer would have paid. Returns the points and, for half credit, the
 * first ghost day that made it right.
 */
export function credit(b, show, ahead, said, cutFor = band, days = 5) {
  if (said == null) return { pts: 0 };
  if (answer(b, show, ahead, cutFor(ahead)).ans === said) return { pts: 1 };
  for (let k = 1; k <= days && show + ahead + k <= b.length; k++) {
    const r = answer(b, show, ahead + k, cutFor(ahead + k));
    if (r.ans === said) return { pts: 0.5, late: k, move: r.move };
  }
  return { pts: 0 };
}
