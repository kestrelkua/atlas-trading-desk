/**
 * The drill decks, from five years of real daily prices for about 100 S&P 500 stocks.
 * Prices are rebased to 100 so nothing gives the stock away; the name and month are
 * shown only after you answer.
 *
 * Short term (deck.json): 40 days shown, the next 10 hidden. Every non-overlapping
 * stretch is read; the deck keeps stretches with a clear, prominent shape (judged from
 * the shown days only, never from what came next) and balances the answers, so neither
 * "sideways" nor "always up" is a free win. Base rates are measured over every stretch.
 *
 * Long term (long.json): about 180 days you can scroll through, then 30 hidden. Each card
 * is cut at a real textbook signal from one lens: candles, moving averages, Bollinger
 * Bands or MACD. How often each signal worked is measured over every one found. Each lens
 * also gets a few worked examples where the signal clearly played out, marked `learn`.
 *
 * Built once and committed (node scripts/drills.mjs). Rebuild with --force to reshuffle;
 * that resets everyone's progress on cards that drop out, so do it rarely.
 */
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { answer, bestExit, classify } from './drill-read.mjs';

const SHOW = 40;
/** The standard window the base rates use; each card picks its own from MIN_A to MAX_A. */
const AHEAD = 10;
const MIN_A = 7;
const MAX_A = 14;
/** Days kept after the furthest exit, so the reveal can show what came next. */
const AFTER = 5;
const EVERY = 5;
const DECK = 300;
/** Long term: days you can scroll through, days hidden, the sideways band in %. */
const LONG_SHOW = 180;
const LONG_AHEAD = 30;
const LONG_MIN = 24;
const LONG_MAX = 36;
const LONG_BAND = 3;
const longCut = (h) => LONG_BAND * Math.sqrt(h / LONG_AHEAD);
const PER_LENS = 30;
const LEARN = 3;

if (!process.argv.includes('--force')) {
  try {
    await access('public/drills/deck.json');
    console.log('The decks exist; pass --force to rebuild them.');
    process.exit(0);
  } catch {}
}

const universe = JSON.parse(await readFile('scripts/market-universe.json', 'utf8')).stocks;
const picks = universe.filter((_, i) => i % EVERY === 0);

// A fixed seed, so random choices repeat for the same data.
let seed = 20261205;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const nyDate = (t) => new Date(t * 1000).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
const r2 = (x) => Math.round(x * 100) / 100;

async function fetchBars(symbol) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=5y&interval=1d&includePrePost=false`;
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    if (res.status === 429 && attempt < 3) {
      await sleep(2000 * (attempt + 1));
      continue;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const r = (await res.json()).chart.result?.[0];
    if (!r?.timestamp) throw new Error('no data');
    const q = r.indicators.quote[0];
    const bars = [];
    for (let i = 0; i < r.timestamp.length; i++) {
      const o = q.open[i], h = q.high[i], l = q.low[i], c = q.close[i];
      if ([o, h, l, c].some((x) => x == null || !(x > 0))) continue;
      bars.push({ d: nyDate(r.timestamp[i]), o, h, l, c });
    }
    return bars;
  }
}

/** No bad prints: no day moving more than 35%, and highs and lows that contain the body. */
function clean(w) {
  for (let i = 1; i < w.length; i++) {
    if (Math.abs(w[i].c / w[i - 1].c - 1) > 0.35) return false;
    if (w[i].h < Math.max(w[i].o, w[i].c) * 0.999 || w[i].l > Math.min(w[i].o, w[i].c) * 1.001) return false;
  }
  return true;
}

const rebase = (w) => {
  const base = w[0].c / 100;
  return w.map((x) => [r2(x.o / base), r2(x.h / base), r2(x.l / base), r2(x.c / base)]);
};

/** How much is going on in the shown days: their full high-to-low range, as a share of price. */
function prominence(b) {
  const hi = Math.max(...b.map((x) => x[1])), lo = Math.min(...b.map((x) => x[2]));
  return (hi - lo) / b[b.length - 1][3];
}

// ---------- Indicators, the same formulas as src/indicators.ts, from the card's first bar ----------

function indicators(b) {
  const c = b.map((x) => x[3]);
  const sma = (n) => c.map((_, i) => (i < n - 1 ? null : c.slice(i - n + 1, i + 1).reduce((a, x) => a + x, 0) / n));
  const k = (n) => 2 / (n + 1);
  const e12 = [], e26 = [], sig = [];
  c.forEach((x, i) => {
    e12[i] = i ? x * k(12) + e12[i - 1] * (1 - k(12)) : x;
    e26[i] = i ? x * k(26) + e26[i - 1] * (1 - k(26)) : x;
    const m = e12[i] - e26[i];
    sig[i] = i ? m * k(9) + sig[i - 1] * (1 - k(9)) : m;
  });
  const macd = c.map((_, i) => e12[i] - e26[i]);
  const bb = c.map((_, i) => {
    if (i < 19) return null;
    const w = c.slice(i - 19, i + 1);
    const m = w.reduce((a, x) => a + x, 0) / 20;
    const sd = Math.sqrt(w.reduce((a, x) => a + (x - m) ** 2, 0) / 20);
    return { u: m + 2 * sd, m, l: m - 2 * sd, w: (4 * sd) / m };
  });
  return { c, sma25: sma(25), sma50: sma(50), macd, sig, bb };
}

/**
 * Textbook signals on bar i, from what's visible up to i. Each returns its direction
 * (1 bullish, -1 bearish) and a key for its measured success rate.
 */
const SIGNALS = {
  sma(b, x, i) {
    const s = x.sma50;
    if (s[i - 1] == null) return null;
    if (x.c[i - 1] < s[i - 1] && x.c[i] > s[i]) return { dir: 1, key: 'sma-up' };
    if (x.c[i - 1] > s[i - 1] && x.c[i] < s[i]) return { dir: -1, key: 'sma-down' };
    return null;
  },
  macd(b, x, i) {
    if (i < 40) return null;
    const h0 = x.macd[i - 1] - x.sig[i - 1], h1 = x.macd[i] - x.sig[i];
    if (h0 < 0 && h1 > 0) return { dir: 1, key: x.macd[i] < 0 ? 'macd-up-below' : 'macd-up' };
    if (h0 > 0 && h1 < 0) return { dir: -1, key: x.macd[i] > 0 ? 'macd-down-above' : 'macd-down' };
    return null;
  },
  bb(b, x, i) {
    const p = x.bb[i], q = x.bb[i - 1];
    if (!p || !q || i < 100) return null;
    // A squeeze: the bands at their narrowest fifth of the last 80 days, then a close outside them.
    const widths = x.bb.slice(i - 80, i).filter(Boolean).map((v) => v.w).sort((a, z) => a - z);
    if (q.w > widths[Math.floor(widths.length * 0.2)]) return null;
    if (x.c[i] > p.u) return { dir: 1, key: 'bb-up' };
    if (x.c[i] < p.l) return { dir: -1, key: 'bb-down' };
    return null;
  },
  candles(b, x, i) {
    if (i < 12) return null;
    const [o, h, l, c] = b[i], [po, , , pc] = b[i - 1];
    const body = Math.abs(c - o), range = h - l || 1e-9;
    const lows = Math.min(...b.slice(i - 10, i).map((y) => y[2]));
    const highs = Math.max(...b.slice(i - 10, i).map((y) => y[1]));
    const atLow = l <= lows * 1.005, atHigh = h >= highs * 0.995;
    if (atLow && pc < po && c > o && o <= pc && c >= po && body > Math.abs(pc - po)) return { dir: 1, key: 'engulf-up' };
    if (atHigh && pc > po && c < o && o >= pc && c <= po && body > Math.abs(pc - po)) return { dir: -1, key: 'engulf-down' };
    const lower = Math.min(o, c) - l, upper = h - Math.max(o, c);
    if (atLow && lower >= 2 * body && upper <= 0.3 * range && body >= 0.1 * range) return { dir: 1, key: 'hammer' };
    if (atHigh && upper >= 2 * body && lower <= 0.3 * range && body >= 0.1 * range) return { dir: -1, key: 'star' };
    return null;
  },
};
/** Moving-average and MACD cards stop a few days after the signal, so you have to find it. */
const TAP = new Set(['sma', 'macd']);

// ---------- Read every stock ----------

const pool = [];
const longPool = [];
let next = 0;
const worker = async () => {
  while (next < picks.length) {
    const s = picks[next++];
    try {
      const bars = await fetchBars(s.t);
      // Leave out the last month, so no card's answer is still unfolding.
      const usable = bars.length - 21;
      const span = SHOW + MAX_A + 2 + AFTER;
      for (let start = Math.floor(rnd() * span); start + span <= usable; start += span) {
        const w = bars.slice(start, start + span);
        if (!clean(w)) continue;
        const b = rebase(w);
        const exit = bestExit(b, SHOW, MIN_A, MAX_A);
        const std = answer(b, SHOW, AHEAD);
        pool.push({ id: `${s.t}-${w[SHOW - 1].d}`, t: s.t, name: s.name, end: w[SHOW - 1].d, b, tag: classify(b.slice(0, SHOW)), prom: prominence(b.slice(0, SHOW)), clear: !!exit, std: std.ans, a: exit?.ahead ?? AHEAD, ans: exit?.ans ?? std.ans });
      }
      // Long term: find signals on the whole history first (cheap), then confirm each one on
      // the card's own 180 days, since that's all the card's indicators are drawn from.
      const full = bars.map((x) => [x.o, x.h, x.l, x.c]);
      const fx = indicators(full);
      for (const lens of Object.keys(SIGNALS)) {
        for (let at = LONG_SHOW; at + 6 + LONG_AHEAD < usable; at++) {
          if (!SIGNALS[lens](full, fx, at)) continue;
          const lag = TAP.has(lens) ? 2 + Math.floor(rnd() * 5) : 0;
          const cut = at + lag;
          const w = bars.slice(cut - LONG_SHOW + 1, cut + LONG_MAX + 3 + AFTER);
          const b = rebase(w);
          const local = LONG_SHOW - 1 - lag;
          const sig = SIGNALS[lens](b, indicators(b.slice(0, LONG_SHOW)), local);
          if (!sig || !clean(w)) continue;
          if (w.length < LONG_SHOW + LONG_MAX + 2 + AFTER) continue;
          const std = answer(b, LONG_SHOW, LONG_AHEAD, LONG_BAND);
          const exit = bestExit(b, LONG_SHOW, LONG_MIN, LONG_MAX, longCut);
          // The measured rate uses the standard 30 days; the card uses its own exit.
          longPool.push({ id: `L-${s.t}-${bars[at].d}`, t: s.t, name: s.name, end: bars[cut].d, lens, at: local, ...sig, ans: std.ans, worked: std.ans === sig.dir, clear: !!exit, a: exit?.ahead, cardAns: exit?.ans, move: exit?.move ?? std.move, b });
          at += LONG_AHEAD; // one signal per month per lens, so cards don't overlap
        }
      }
    } catch (e) {
      console.warn(`skipped ${s.t}: ${e.message}`);
    }
    await sleep(150);
  }
};
await Promise.all(Array.from({ length: 5 }, worker));

const shuffle = (a) => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
const tally = (list, key) => {
  const rates = {};
  for (const c of list) {
    const r = (rates[c[key]] ??= { n: 0, up: 0, side: 0, down: 0, worked: 0 });
    r.n++;
    const a = c.std ?? c.ans;
    r[a > 0 ? 'up' : a < 0 ? 'down' : 'side']++;
    if (c.worked) r.worked++;
  }
  return rates;
};

// ---------- The short-term deck ----------

pool.sort((a, b) => a.id.localeCompare(b.id));
const rates = tally(pool, 'tag');
// Flat charts teach little: plain ranges get a small share, and within every pattern the
// most prominent half of the shown charts is preferred. Then each answer gets a third.
const tags = Object.keys(rates).filter((t) => t !== 'range');
const share = Math.floor((DECK - 24) / tags.length);
const picked = new Set();
const take = (list, n) => {
  const strong = list.slice().sort((a, b) => b.prom - a.prom).slice(0, Math.max(n * 2, Math.ceil(list.length / 2)));
  const out = [];
  // Calm stretches are rarely the most prominent, so sideways answers come from the whole list.
  for (const ans of [1, 0, -1]) out.push(...shuffle((ans === 0 ? list : strong).filter((c) => c.ans === ans)).slice(0, Math.ceil(n / 3)));
  for (const c of shuffle(strong)) if (out.length < n && !out.includes(c)) out.push(c);
  return out.slice(0, n);
};
// Only cards whose next days went one clear way (see decisive()); the rates still count every stretch.
const clear = pool.filter((c) => c.clear);
for (const t of tags) take(clear.filter((c) => c.tag === t), share).forEach((c) => picked.add(c));
take(clear.filter((c) => c.tag === 'range'), 24).forEach((c) => picked.add(c));
for (const c of take(clear.filter((c) => !picked.has(c) && c.tag !== 'range'), DECK - picked.size)) picked.add(c);
const cards = [...picked].map(({ id, t, name, end, a, b }) => ({ id, t, name, end, a, b })).sort((a, b) => a.id.localeCompare(b.id));

await mkdir('public/drills', { recursive: true });
const deck = { built: new Date().toISOString().slice(0, 10), show: SHOW, ahead: AHEAD, sample: pool.length, rates, cards };
await writeFile('public/drills/deck.json', JSON.stringify(deck));
const split = [1, 0, -1].map((a) => [...picked].filter((c) => c.ans === a).length);
console.log(`short: ${cards.length} cards from ${clear.length} clear-cut of ${pool.length} stretches (up ${split[0]}, sideways ${split[1]}, down ${split[2]}), ${(JSON.stringify(deck).length / 1024).toFixed(0)} KB`);
console.log('  ' + Object.entries(rates).map(([t, r]) => `${t} ${r.n}`).join(', '));

// ---------- The long-term deck ----------

longPool.sort((a, b) => a.id.localeCompare(b.id));
const longRates = tally(longPool, 'key');
const longCards = [];
for (const lens of Object.keys(SIGNALS)) {
  const all = longPool.filter((c) => c.lens === lens && c.clear);
  // Worked examples: the signal clearly played out (a move of 8% or more its way).
  const learn = shuffle(all.filter((c) => c.cardAns === c.dir && Math.abs(c.move) >= 8)).slice(0, LEARN);
  const rest = all.filter((c) => !learn.includes(c));
  // Tests keep the signal's real success rate: picked at random, not for working.
  const tests = shuffle(rest.filter((c) => prominence(c.b.slice(0, LONG_SHOW).slice(-60)) > 0.08)).slice(0, PER_LENS - LEARN);
  for (const c of [...learn.map((x) => ({ ...x, learn: true })), ...tests]) longCards.push(c);
}
const long = {
  built: deck.built,
  show: LONG_SHOW,
  ahead: LONG_AHEAD,
  band: LONG_BAND,
  rates: longRates,
  cards: longCards.map(({ id, t, name, end, lens, at, dir, key, learn, a, b }) => ({ id, t, name, end, lens, at, dir, key, a, ...(learn ? { learn: true } : {}), b })),
};
await writeFile('public/drills/long.json', JSON.stringify(long));
console.log(`long: ${longCards.length} cards from ${longPool.length} signals, ${(JSON.stringify(long).length / 1024).toFixed(0)} KB`);
console.log('  ' + Object.entries(longRates).map(([k, r]) => `${k} ${r.n} (worked ${Math.round((r.worked / r.n) * 100)}%)`).join(', '));
