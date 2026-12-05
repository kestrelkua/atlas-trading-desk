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
 * Up (1), down (-1) or sideways (0): sideways if it moved less than 0.43 of a normal
 * swing for that many days, judged from the stock's own visible days. That cut leaves
 * roughly a third of moves in each answer, so guessing scores about 33%.
 */
export function answer(b, show, ahead) {
  const r = Math.log(b[show - 1 + ahead][3] / b[show - 1][3]);
  const cut = 0.43 * swing(b.slice(0, show)) * Math.sqrt(ahead);
  return { ans: r > cut ? 1 : r < -cut ? -1 : 0, move: (Math.exp(r) - 1) * 100 };
}
