// The Chart Room: run once after the close, next to the Game of the Day. Pulls the
// cross-market set (bonds, dollar, commodities, fear, crypto), all 11 sectors, a few
// sub-industries and the S&P 500, then writes one file the app reads:
// public/market/latest.json. Everything in it is measured from prices and volume;
// nothing is a forecast.
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const OUT = 'public/market';
/** Correlations and volatility use the last 60 trading days (about three months). */
const CORR_DAYS = 60;
/** Weekly snapshots of the fold, going back about a year. */
const WEEKS = 52;

/** Markets outside US stocks. Order is the order of the second chain in the protein. */
const CROSS = [
  { key: 'TLT', name: 'Bonds', long: 'Long-term US Treasury bonds', kind: 'bond' },
  { key: 'HYG', name: 'Junk bonds', long: 'High-yield corporate bonds', kind: 'credit' },
  { key: 'UUP', name: 'Dollar', long: 'The US dollar against major currencies', kind: 'fx' },
  { key: 'GLD', name: 'Gold', long: 'Gold', kind: 'commodity' },
  { key: 'USO', name: 'Oil', long: 'Crude oil', kind: 'commodity' },
  { key: 'CPER', name: 'Copper', long: 'Copper', kind: 'commodity' },
  { key: '^VIX', name: 'VIX', long: 'Expected S&P 500 volatility, the "fear index"', kind: 'vol' },
  { key: 'BTC-USD', name: 'Bitcoin', long: 'Bitcoin', kind: 'crypto' },
];

/** Broad markets, for the tide strip and context. Not part of the protein. */
const BROAD = [
  { key: 'SPY', name: 'S&P 500', long: 'The 500 largest US companies', kind: 'index' },
  { key: 'QQQ', name: 'Nasdaq 100', long: 'The 100 largest Nasdaq companies, mostly tech', kind: 'index' },
  { key: 'IWM', name: 'Small caps', long: 'The Russell 2000 small companies', kind: 'index' },
  { key: '^TNX', name: '10-year yield', long: 'The 10-year US Treasury yield', kind: 'rate' },
  { key: 'IEF', name: 'Mid-term bonds', long: '7 to 10-year US Treasury bonds', kind: 'bond' },
  { key: 'EFA', name: 'Developed markets', long: 'Stocks in Europe, Japan and other developed markets', kind: 'intl' },
  { key: 'EEM', name: 'Emerging markets', long: 'Stocks in emerging economies', kind: 'intl' },
  { key: 'UNG', name: 'Natural gas', long: 'Natural gas', kind: 'commodity' },
];

/**
 * The 11 sectors, in the order they tend to lead through the economic cycle (a common
 * convention, not a law): early-cycle first, recession-proof last. `group` is
 * Morningstar's super-sector: cyclical, sensitive or defensive.
 */
const SECTORS = [
  { key: 'XLF', name: 'Financials', gics: 'Financials', group: 'cyclical' },
  { key: 'XLRE', name: 'Real estate', gics: 'Real Estate', group: 'cyclical' },
  { key: 'XLY', name: 'Discretionary', gics: 'Consumer Discretionary', group: 'cyclical' },
  { key: 'XLI', name: 'Industrials', gics: 'Industrials', group: 'sensitive' },
  { key: 'XLK', name: 'Tech', gics: 'Information Technology', group: 'sensitive' },
  { key: 'XLC', name: 'Communication', gics: 'Communication Services', group: 'sensitive' },
  { key: 'XLB', name: 'Materials', gics: 'Materials', group: 'cyclical' },
  { key: 'XLE', name: 'Energy', gics: 'Energy', group: 'sensitive' },
  { key: 'XLV', name: 'Health care', gics: 'Health Care', group: 'defensive' },
  { key: 'XLP', name: 'Staples', gics: 'Consumer Staples', group: 'defensive' },
  { key: 'XLU', name: 'Utilities', gics: 'Utilities', group: 'defensive' },
];

/** Narrow slices the chain reactions need. */
const INDUSTRIES = [
  { key: 'JETS', name: 'Airlines', long: 'US airlines' },
  { key: 'ITB', name: 'Homebuilders', long: 'US homebuilders' },
  { key: 'KRE', name: 'Regional banks', long: 'US regional banks' },
  { key: 'SMH', name: 'Chipmakers', long: 'Semiconductor companies' },
];

/**
 * Well-known links between markets. `expect` is the textbook direction: +1 they move
 * together, -1 opposite. Each one is checked against the data every night; the app
 * says when a link held, broke, or hasn't been clear lately.
 */
const CHAINS = [
  { id: 'oil-airlines', from: 'USO', to: 'JETS', expect: -1, why: 'Fuel is one of an airline’s biggest costs.' },
  { id: 'oil-energy', from: 'USO', to: 'XLE', expect: 1, why: 'Higher oil prices lift producers’ profits.' },
  { id: 'yield-banks', from: '^TNX', to: 'KRE', expect: 1, why: 'Banks can earn more on loans when rates are higher.' },
  { id: 'yield-homes', from: '^TNX', to: 'ITB', expect: -1, why: 'Higher rates mean pricier mortgages and fewer home sales.' },
  { id: 'yield-tech', from: '^TNX', to: 'QQQ', expect: -1, why: 'Higher rates shrink what far-off future profits are worth today.' },
  { id: 'dollar-em', from: 'UUP', to: 'EEM', expect: -1, why: 'A strong dollar makes dollar debts heavier for emerging economies.' },
  { id: 'dollar-gold', from: 'UUP', to: 'GLD', expect: -1, why: 'Gold is priced in dollars, so a stronger dollar makes it dearer abroad.' },
  { id: 'copper-industry', from: 'CPER', to: 'XLI', expect: 1, why: 'Copper demand tracks building and manufacturing.' },
  { id: 'credit-small', from: 'HYG', to: 'IWM', expect: 1, why: 'Smaller companies borrow more, so they need credit markets to be calm.' },
  { id: 'fear-stocks', from: '^VIX', to: 'SPY', expect: -1, why: 'Expected volatility jumps when stocks fall.' },
  { id: 'chips-nasdaq', from: 'SMH', to: 'QQQ', expect: 1, why: 'Chipmakers are a big, fast-moving slice of the Nasdaq.' },
];

const universe = JSON.parse(await readFile('scripts/market-universe.json', 'utf8')).stocks;

// ---------- Fetch ----------

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const UA = { 'User-Agent': 'Mozilla/5.0' };

async function fetchDaily(symbol, range) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=1d&includePrePost=false`;
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, { headers: UA });
    if (res.status === 429 && attempt < 3) {
      await sleep(2000 * (attempt + 1));
      continue;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const r = (await res.json()).chart.result?.[0];
    // Crypto days run midnight to midnight UTC and Yahoo stamps them at the start, which is the
    // evening before in New York. Dated in UTC, a close lands about 3 hours after that day's US
    // close; dated in New York it would land a whole day late and fake a lead over stocks.
    const crypto = symbol.endsWith('-USD');
    if (!r?.timestamp) throw new Error('no data');
    const q = r.indicators.quote[0];
    const bars = [];
    for (let i = 0; i < r.timestamp.length; i++) {
      const c = q.close[i];
      if (c == null) continue;
      bars.push({ d: crypto ? utcDate(r.timestamp[i]) : nyDate(r.timestamp[i]), c, v: q.volume[i] ?? 0 });
    }
    return bars;
  }
}

/** Runs fetches a few at a time, so 500-odd symbols take a couple of minutes, not ten. */
async function fetchAll(symbols, range, into) {
  let next = 0;
  const worker = async () => {
    while (next < symbols.length) {
      const s = symbols[next++];
      try {
        into[s] = await fetchDaily(s, range);
      } catch (e) {
        console.warn(`skipped ${s}: ${e.message}`);
      }
      await sleep(120);
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
}

const nyDate = (t) => new Date(t * 1000).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
const utcDate = (t) => new Date(t * 1000).toISOString().slice(0, 10);

const raw = {};
const marketKeys = [...BROAD, ...CROSS, ...SECTORS, ...INDUSTRIES].map((a) => a.key);
await fetchAll(marketKeys, '2y', raw);
await fetchAll(universe.map((s) => s.t), '6mo', raw);
console.log(`fetched ${Object.keys(raw).length} of ${marketKeys.length + universe.length}`);

// Run during market hours, today's bar is still forming: leave it out until the close.
const nowNY = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/New_York' }));
const todayNY = new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
if (nowNY.getHours() * 60 + nowNY.getMinutes() < 16 * 60 + 20) {
  for (const s of Object.keys(raw)) if (raw[s].at(-1)?.d === todayNY) raw[s].pop();
}

// ---------- Line everything up on the stock market's trading days ----------

const days = raw.SPY?.map((b) => b.d);
if (!days?.length) throw new Error('No S&P 500 data; nothing written.');
const date = days.at(-1);

// One edition per trading day. On weekends and holidays the last edition stands, so the
// nightly job doesn't commit and redeploy a file that differs only in its headlines.
try {
  const prev = JSON.parse(await readFile(`${OUT}/latest.json`, 'utf8'));
  if (prev.date === date && !process.argv.includes('--force')) {
    console.log(`${date}: already built; nothing new to write.`);
    process.exit(0);
  }
} catch {}

/**
 * Closes and volumes on the market's days. Bitcoin trades at weekends and futures
 * keep their own holidays, so each series takes its last close on or before each day.
 */
function align(sym) {
  const bars = raw[sym];
  if (!bars?.length) return null;
  const c = [], v = [];
  let j = 0, lastC = null;
  for (const d of days) {
    let vol = 0;
    while (j < bars.length && bars[j].d <= d) {
      lastC = bars[j].c;
      if (bars[j].d === d) vol = bars[j].v;
      j++;
    }
    c.push(lastC);
    v.push(vol);
  }
  return { c, v, fresh: bars.at(-1).d === date };
}
const S = {};
for (const k of Object.keys(raw)) {
  const a = align(k);
  if (a) S[k] = a;
}

// ---------- Small statistics ----------

const ret = (c) => c.map((x, i) => (i && x != null && c[i - 1] != null ? Math.log(x / c[i - 1]) : null));
const R = {};
for (const k of Object.keys(S)) R[k] = ret(S[k].c);

const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
const std = (a) => {
  const m = mean(a);
  return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1));
};
/** Pearson correlation of two return series over [from, to), skipping days either is missing. */
function corr(a, b, from, to) {
  const x = [], y = [];
  for (let i = Math.max(1, from); i < to; i++) if (a[i] != null && b[i] != null) (x.push(a[i]), y.push(b[i]));
  if (x.length < 20) return null;
  const mx = mean(x), my = mean(y);
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < x.length; i++) {
    sxy += (x[i] - mx) * (y[i] - my);
    sxx += (x[i] - mx) ** 2;
    syy += (y[i] - my) ** 2;
  }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : null;
}
const N = days.length;
const lastN = (a, n, end = N) => a.slice(Math.max(1, end - n), end).filter((x) => x != null);
const pct = (k, n) => {
  const c = S[k]?.c;
  if (!c || c[N - 1 - n] == null) return null;
  return round(((c[N - 1] / c[N - 1 - n]) - 1) * 100);
};
const round = (x, d = 2) => (x == null || !isFinite(x) ? null : +x.toFixed(d));
const spark = (k, n = 60) => S[k].c.slice(-n).map((x) => round(x, x > 1000 ? 0 : 2));

function asset(a) {
  if (!S[a.key]) return null;
  const vol20 = std(lastN(R[a.key], 20)) * Math.sqrt(252) * 100;
  const v = S[a.key].v;
  const avgV = mean(v.slice(-21, -1));
  return {
    key: a.key,
    name: a.name,
    long: a.long ?? a.gics ?? a.name,
    kind: a.kind ?? 'sector',
    ...(a.group ? { group: a.group } : {}),
    closes: spark(a.key),
    last: round(S[a.key].c[N - 1], 3),
    d1: pct(a.key, 1),
    d5: pct(a.key, 5),
    d20: pct(a.key, 20),
    vol: round(vol20, 1),
    relVol: avgV > 0 ? round(v[N - 1] / avgV) : null,
    // Yields are quoted as a change in basis points (hundredths of a percent), not a percent change.
    ...(a.kind === 'rate' ? { bp1: round((S[a.key].c[N - 1] - S[a.key].c[N - 2]) * 100, 0), bp5: round((S[a.key].c[N - 1] - S[a.key].c[N - 6]) * 100, 0) } : {}),
  };
}

// ---------- The tide ----------

const assets = {};
for (const a of [...BROAD, ...CROSS, ...SECTORS, ...INDUSTRIES]) {
  const x = asset(a);
  if (x) assets[a.key] = x;
}

// ---------- Sectors: breadth and how tightly their stocks move together ----------

const sectorOut = SECTORS.filter((s) => S[s.key]).map((s) => {
  const members = universe.filter((u) => u.sector === s.gics && S[u.t]?.fresh);
  const d1s = members.map((m) => ({ t: m.t, name: m.name, d1: pct(m.t, 1) })).filter((m) => m.d1 != null);
  // Cohesion: the average correlation between the sector's stocks and the sector itself.
  const cs = members.map((m) => corr(R[m.t], R[s.key], N - CORR_DAYS, N)).filter((x) => x != null);
  d1s.sort((a, b) => b.d1 - a.d1);
  return {
    key: s.key,
    breadth: d1s.length ? round((d1s.filter((m) => m.d1 > 0).length / d1s.length) * 100, 0) : null,
    cohesion: cs.length ? round(mean(cs)) : null,
    count: members.length,
    leaders: d1s.slice(0, 3),
    laggards: d1s.slice(-3).reverse(),
  };
});

// ---------- In play: unusual volume, or a move far bigger than usual ----------

let trending = new Set();
try {
  const t = await (await fetch('https://query1.finance.yahoo.com/v1/finance/trending/US?count=50', { headers: UA })).json();
  trending = new Set(t.finance.result[0].quotes.map((q) => q.symbol));
} catch {
  console.warn('trending list unavailable');
}

const sectorOf = Object.fromEntries(SECTORS.map((s) => [s.gics, s]));
const candidates = [];
for (const u of universe) {
  const s = S[u.t];
  if (!s?.fresh || s.c[N - 21] == null) continue;
  const r = R[u.t];
  const sd = std(lastN(r, CORR_DAYS, N - 1));
  const avgV = mean(s.v.slice(-21, -1));
  if (!sd || !avgV) continue;
  const relVol = s.v[N - 1] / avgV;
  const z = r[N - 1] / sd;
  const sec = sectorOf[u.sector];
  const secR = sec ? R[sec.key][N - 1] : 0;
  const zVsSector = (r[N - 1] - secR) / sd;
  const score = Math.max(0, Math.log(relVol)) + Math.abs(zVsSector) * 0.5 + (trending.has(u.t) ? 0.5 : 0);
  candidates.push({ u, sec, relVol, z, zVsSector, score, unusual: relVol >= 1.8 || Math.abs(zVsSector) >= 2.5 });
}
candidates.sort((a, b) => b.score - a.score);
// At most two per sector, so one busy industry doesn't fill the page. On a quiet day
// few stocks clear the bar, so the top five standouts show anyway, marked as not unusual.
const perSector = {};
const spread = candidates.filter((c) => (perSector[c.u.sector] = (perSector[c.u.sector] ?? 0) + 1) <= 2);
const picks = [...spread.filter((c) => c.unusual).slice(0, 8)];
for (const c of spread) if (picks.length < 5 && !picks.includes(c)) picks.push(c);

async function headlines(t) {
  try {
    const xml = await (await fetch(`https://feeds.finance.yahoo.com/rss/2.0/headline?s=${t}&region=US&lang=en-US`, { headers: UA })).text();
    const items = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map((m) => {
      const tag = (n) => m[1].match(new RegExp(`<${n}>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?</${n}>`))?.[1]?.trim();
      return { title: tag('title'), link: tag('link'), at: tag('pubDate') };
    });
    const unescape = (s) => s.replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, '’').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
    const cutoff = Date.parse(date) - 4 * 86400000;
    return items
      .filter((i) => i.title && i.link?.startsWith('https://') && Date.parse(i.at) >= cutoff)
      .slice(0, 2)
      .map((i) => ({ title: unescape(i.title), link: unescape(i.link), at: new Date(i.at).toISOString().slice(0, 10) }));
  } catch {
    return [];
  }
}

const peersPool = universe.filter((u) => S[u.t]?.fresh);
const inPlay = [];
for (const p of picks) {
  const r = R[p.u.t];
  const peers = peersPool
    .filter((o) => o.t !== p.u.t)
    .map((o) => ({ t: o.t, name: o.name, corr: corr(r, R[o.t], N - CORR_DAYS, N) }))
    .filter((o) => o.corr != null)
    .sort((a, b) => b.corr - a.corr)
    .slice(0, 4)
    .map((o) => ({ ...o, corr: round(o.corr), d1: pct(o.t, 1) }));
  const beta = (() => {
    const x = [], y = [];
    for (let i = N - CORR_DAYS; i < N; i++) if (r[i] != null && R.SPY[i] != null) (x.push(R.SPY[i]), y.push(r[i]));
    const mx = mean(x), my = mean(y);
    let sxy = 0, sxx = 0;
    for (let i = 0; i < x.length; i++) (sxy += (x[i] - mx) * (y[i] - my)), (sxx += (x[i] - mx) ** 2);
    return sxx ? sxy / sxx : null;
  })();
  inPlay.push({
    t: p.u.t,
    name: p.u.name,
    sector: p.sec?.key ?? null,
    sub: p.u.sub,
    closes: spark(p.u.t),
    vols: S[p.u.t].v.slice(-60).map((v) => Math.round(v / 1000)),
    d1: pct(p.u.t, 1),
    d5: pct(p.u.t, 5),
    d20: pct(p.u.t, 20),
    relVol: round(p.relVol, 1),
    z: round(p.z, 1),
    zVsSector: round(p.zVsSector, 1),
    corrSector: p.sec ? round(corr(r, R[p.sec.key], N - CORR_DAYS, N)) : null,
    beta: round(beta),
    trending: trending.has(p.u.t),
    unusual: p.unusual,
    peers,
    news: await headlines(p.u.t),
  });
}

// ---------- Chain reactions ----------

/** How far a market usually moves in a week, so "quiet" means quiet for that market. */
const weekMove = (k) => {
  const c = S[k].c, moves = [];
  for (let i = N - 250; i < N - 5; i += 5) if (c[i] != null && c[i + 5] != null) moves.push(Math.log(c[i + 5] / c[i]));
  return std(moves);
};
const chains = CHAINS.filter((ch) => S[ch.from] && S[ch.to]).map((ch) => {
  const c60 = corr(R[ch.from], R[ch.to], N - CORR_DAYS, N);
  const fromW = Math.log(S[ch.from].c[N - 1] / S[ch.from].c[N - 6]);
  const toW = Math.log(S[ch.to].c[N - 1] / S[ch.to].c[N - 6]);
  // The link itself: does the last three months' data agree with the textbook?
  const link = c60 == null || Math.abs(c60) < 0.2 ? 'unclear' : Math.sign(c60) === ch.expect ? 'holding' : 'reversed';
  // This week: did the follower go the expected way, given how the leader moved?
  const week = Math.abs(fromW) < 0.5 * weekMove(ch.from) ? 'quiet' : Math.sign(toW) === ch.expect * Math.sign(fromW) ? 'held' : 'broke';
  return {
    ...ch,
    corr60: round(c60),
    fromD5: pct(ch.from, 5),
    toD5: pct(ch.to, 5),
    ...(ch.from === '^TNX' ? { fromBp: round((S[ch.from].c[N - 1] - S[ch.from].c[N - 6]) * 100, 0) } : {}),
    link,
    week,
  };
});

// ---------- The protein: weekly correlation snapshots of sectors and other markets ----------

const nodes = [...SECTORS, ...CROSS].filter((a) => S[a.key]).map((a) => a.key);
const weeks = [];
for (let w = 0; w < WEEKS; w++) {
  const end = N - w * 5;
  if (end - CORR_DAYS < 1) break;
  const m = [];
  for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) m.push(round(corr(R[nodes[i]], R[nodes[j]], end - CORR_DAYS, end)) ?? 0);
  weeks.unshift({ date: days[end - 1], corr: m });
}

// ---------- Lead and lag: does one market's move today line up with another's tomorrow? ----------
// Over the last LEAD_DAYS trading days, A leads B when A's return on a day correlates with B's
// return the next day. A lead only counts when it is clear of noise (|r| >= LEAD_MIN, about 3.2
// standard errors over 250 days, so across all 342 pairs chance alone would pass fewer than one), points the same way in both halves of the window, and is
// clearly stronger than B leading A. Most pairs have no lead, and the protein says so.
const LEAD_DAYS = 250, LEAD_MIN = 0.2, LEAD_GAP = 0.08;
const next = (a) => a.map((_, i) => a[i + 1] ?? null);
const lead = [];
{
  const L0 = Math.max(1, N - LEAD_DAYS), mid = N - Math.floor(LEAD_DAYS / 2);
  for (let i = 0; i < nodes.length; i++)
    for (let j = 0; j < nodes.length; j++) {
      if (i === j) continue;
      const a = R[nodes[i]], b = next(R[nodes[j]]), back = next(R[nodes[i]]);
      const c = corr(a, b, L0, N - 1), rev = corr(R[nodes[j]], back, L0, N - 1);
      const h1 = corr(a, b, L0, mid), h2 = corr(a, b, mid, N - 1);
      if (c == null || rev == null || h1 == null || h2 == null) continue;
      if (Math.abs(c) < LEAD_MIN || Math.sign(h1) !== Math.sign(c) || Math.sign(h2) !== Math.sign(c) || Math.abs(c) - Math.abs(rev) < LEAD_GAP) continue;
      lead.push([i, j, round(c), round(h1), round(h2)]);
    }
}

// ---------- Write ----------

const out = {
  date,
  built: new Date().toISOString(),
  corrDays: CORR_DAYS,
  broad: BROAD.map((a) => a.key).filter((k) => assets[k]),
  cross: CROSS.map((a) => a.key).filter((k) => assets[k]),
  sectorKeys: SECTORS.map((a) => a.key).filter((k) => assets[k]),
  industries: INDUSTRIES.map((a) => a.key).filter((k) => assets[k]),
  assets,
  sectors: sectorOut,
  inPlay,
  chains,
  protein: { nodes, weeks, lead, leadDays: LEAD_DAYS },
};
await mkdir(OUT, { recursive: true });
await writeFile(`${OUT}/latest.json`, JSON.stringify(out));

// The Logbook grades calls in the browser against real closes: every stock, every sector
// and the S&P 500 over the last CLOSE_DAYS trading days, long enough to grade a 20-day
// call for someone who comes back a couple of months later.
const CLOSE_DAYS = 80;
const from = Math.max(0, N - CLOSE_DAYS);
const closes = { date, days: days.slice(from), c: {} };
for (const k of ['SPY', ...SECTORS.map((a) => a.key), ...universe.map((u) => u.t)]) {
  if (S[k]) closes.c[k] = S[k].c.slice(from).map((x) => round(x));
}
await writeFile(`${OUT}/closes.json`, JSON.stringify(closes));
const kb = (JSON.stringify(out).length / 1024).toFixed(0);
console.log(`${date}: ${inPlay.length} in play (${inPlay.map((p) => p.t).join(', ')}), ${chains.length} chains, ${weeks.length} weekly folds, ${kb} KB`);
