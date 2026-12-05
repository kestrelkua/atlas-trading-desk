/**
 * The drill deck: real 50-day stretches of S&P 500 stocks from the last five years.
 * The first 40 days are the card, the last 10 are the answer. Prices are rebased to
 * 100 so nothing gives the stock away; the name and month are shown only after you
 * answer. The app works out each card's pattern and answer from the bars themselves.
 *
 * Every non-overlapping stretch of the sampled stocks is read; the base rates (how each
 * pattern really played out) are measured over all of them, and the deck is a mix with
 * every pattern well represented, so drilling one pattern has enough cards.
 *
 * Built once and committed (node scripts/drills.mjs). Rebuild with --force to reshuffle;
 * that resets everyone's progress on cards that drop out, so do it rarely.
 */
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { answer, classify } from './drill-read.mjs';

const OUT = 'public/drills/deck.json';
const SHOW = 40;
const AHEAD = 10;
const EVERY = 5;
const DECK = 300;

if (!process.argv.includes('--force')) {
  try {
    await access(OUT);
    console.log(`${OUT} exists; pass --force to rebuild it.`);
    process.exit(0);
  } catch {}
}

const universe = JSON.parse(await readFile('scripts/market-universe.json', 'utf8')).stocks;
const picks = universe.filter((_, i) => i % EVERY === 0);

// A fixed seed, so a rebuild picks the same stretches unless the code changes.
let seed = 20261205;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const nyDate = (t) => new Date(t * 1000).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });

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

/** A stretch is usable if it has no bad prints: no day moving more than 35%. */
function clean(w) {
  for (let i = 1; i < w.length; i++) {
    if (Math.abs(w[i].c / w[i - 1].c - 1) > 0.35) return false;
    if (w[i].h < Math.max(w[i].o, w[i].c) * 0.999 || w[i].l > Math.min(w[i].o, w[i].c) * 1.001) return false;
  }
  return true;
}

const r2 = (x) => Math.round(x * 100) / 100;
const pool = [];
let next = 0;
const worker = async () => {
  while (next < picks.length) {
    const s = picks[next++];
    try {
      const bars = await fetchBars(s.t);
      const span = SHOW + AHEAD;
      // Leave out the last month, so no card's answer is still unfolding.
      const usable = bars.length - 21;
      for (let start = Math.floor(rnd() * span); start + span <= usable; start += span) {
        const w = bars.slice(start, start + span);
        if (!clean(w)) continue;
        const base = w[0].c / 100;
        const b = w.map((x) => [r2(x.o / base), r2(x.h / base), r2(x.l / base), r2(x.c / base)]);
        pool.push({ id: `${s.t}-${w[SHOW - 1].d}`, t: s.t, name: s.name, sector: s.sector, end: w[SHOW - 1].d, b, tag: classify(b.slice(0, SHOW)), ...answer(b, SHOW, AHEAD) });
      }
    } catch (e) {
      console.warn(`skipped ${s.t}: ${e.message}`);
    }
    await sleep(150);
  }
};
await Promise.all(Array.from({ length: 5 }, worker));

// How each pattern really played out, over every stretch read.
const rates = {};
for (const c of pool) {
  const r = (rates[c.tag] ??= { n: 0, up: 0, side: 0, down: 0 });
  r.n++;
  r[c.ans > 0 ? 'up' : c.ans < 0 ? 'down' : 'side']++;
}
// The deck: an even share per pattern where there are enough, the rest filled at random.
const shuffled = pool.sort(() => rnd() - 0.5);
const tags = Object.keys(rates);
const share = Math.ceil(DECK / tags.length);
const picked = new Set(tags.flatMap((t) => shuffled.filter((c) => c.tag === t).slice(0, share)));
for (const c of shuffled) if (picked.size < DECK) picked.add(c);
const cards = [...picked].slice(0, DECK).map(({ id, t, name, sector, end, b }) => ({ id, t, name, sector, end, b }));
cards.sort((a, b) => a.id.localeCompare(b.id));
await mkdir('public/drills', { recursive: true });
const out = { built: new Date().toISOString().slice(0, 10), show: SHOW, ahead: AHEAD, sample: pool.length, rates, cards };
await writeFile(OUT, JSON.stringify(out));
console.log(`${cards.length} cards from ${pool.length} stretches of ${picks.length} stocks, ${(JSON.stringify(out).length / 1024).toFixed(0)} KB`);
console.log(Object.entries(rates).map(([t, r]) => `${t} ${r.n}`).join(', '));
