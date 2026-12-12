/**
 * The Logbook: calls you make from the Chart Room, kept with what the market looked
 * like when you made them, and graded against real closes when their time is up.
 * Calls live in this browser; the prices come from the nightly market job.
 */
import { xpBlock, xpIcon } from './explain';

export type Dir = 1 | -1;
export type Win = 5 | 10 | 20;

export interface Idea {
  id: string;
  t: string;
  name: string;
  /** Sector ETF key (XLK…) and its plain name, when known. */
  sector: string | null;
  secName: string | null;
  dir: Dir;
  win: Win;
  why: string;
  /** The market date the call was made on: graded from that day's close. */
  date: string;
  at: number;
  price: number;
  ctx: {
    d1: number;
    secD1: number | null;
    zVsSector: number;
    relVol: number;
    mood: string;
    moodText: string;
    peers: { t: string; d1: number | null }[];
  };
  result?: {
    exitDate: string;
    entry: number;
    exit: number;
    /** % change from the entry close to the exit close. */
    ret: number;
    secRet: number | null;
    spyRet: number | null;
    right: boolean;
    /** Closes from a few days before the call to the exit, for the little chart. */
    path: number[];
    lead: number;
    /** Up to 40 closes up to the call and the window after it, so a wrong call can come back as a drill. */
    drill?: number[];
    drillAt?: number;
  };
  /** The graded card has been turned over on Home. */
  seen?: boolean;
}

export interface Closes {
  date: string;
  days: string[];
  c: Record<string, (number | null)[]>;
}

const KEY = 'atlas.logbook.v1';
const UNDO_MS = 10_000;
/** No record findings until there are this many graded calls: two trades say nothing. */
export const FINDINGS_AT = 6;
const base = import.meta.env.BASE_URL;

export function loadIdeas(): Idea[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

function saveIdeas(ideas: Idea[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(ideas));
  } catch {}
}

export function addIdea(i: Omit<Idea, 'id' | 'at'>): Idea {
  const idea: Idea = { ...i, id: `${i.t}-${Date.now().toString(36)}`, at: Date.now() };
  saveIdeas([...loadIdeas(), idea]);
  return idea;
}

/** Only straight after saving: a call can't be taken back once it has had time to play out. */
export function undoIdea(id: string) {
  const ideas = loadIdeas();
  const i = ideas.find((x) => x.id === id);
  if (!i || Date.now() - i.at > UNDO_MS) return false;
  saveIdeas(ideas.filter((x) => x.id !== id));
  return true;
}

export const canUndo = (i: Idea) => Date.now() - i.at < UNDO_MS;

/** The call already logged on this stock for this market date, if any. */
export function loggedOn(t: string, date: string) {
  return loadIdeas().find((i) => i.t === t && i.date === date) ?? null;
}

let closesP: Promise<Closes | null> | null = null;
export function loadCloses() {
  closesP ??= fetch(`${base}market/closes.json`, { cache: 'no-cache' })
    .then((r) => (r.ok ? (r.json() as Promise<Closes>) : null))
    .catch(() => null);
  return closesP;
}

const pct = (a: number, b: number) => (b / a - 1) * 100;

function spanRet(c: Closes, key: string | null, i0: number, i1: number) {
  const s = key ? c.c[key] : null;
  const a = s?.[i0], b = s?.[i1];
  return a && b ? pct(a, b) : null;
}

/** Trading days since the call and the move so far, for an open call. */
export function progress(i: Idea, c: Closes | null) {
  if (!c) return null;
  const k = c.days.indexOf(i.date);
  const s = c.c[i.t];
  if (k < 0 || !s) return null;
  const day = Math.min(c.days.length - 1 - k, i.win);
  const last = s[k + day];
  return { day, soFar: last ? pct(s[k] ?? i.price, last) : 0 };
}

let lastCloses: Closes | null = null;

/**
 * Grades every call whose window has closed. Returns how many were newly graded.
 * Safe to call often: the price file is fetched once per visit, and only when
 * there's an open call to look at.
 */
export async function refreshLogbook(): Promise<number> {
  const ideas = loadIdeas();
  if (!ideas.some((i) => !i.result)) return 0;
  const c = await loadCloses();
  if (!c) return 0;
  lastCloses = c;
  let n = 0;
  for (const i of ideas) {
    if (i.result) continue;
    const k = c.days.indexOf(i.date);
    const s = c.c[i.t];
    if (k < 0 || !s) continue;
    const x = k + i.win;
    if (x >= c.days.length) continue;
    const entry = s[k] ?? i.price;
    const exit = s[x];
    if (!exit) continue;
    const ret = pct(entry, exit);
    const lead = Math.min(5, k);
    i.result = {
      exitDate: c.days[x],
      entry,
      exit,
      ret,
      secRet: spanRet(c, i.sector, k, x),
      spyRet: spanRet(c, 'SPY', k, x),
      right: ret * i.dir > 0,
      path: s.slice(k - lead, x + 1).map((v) => v ?? entry),
      lead,
      drill: s.slice(Math.max(0, k - 39), x + 1).map((v) => v ?? entry),
      drillAt: Math.min(39, k),
    };
    n++;
  }
  if (n) saveIdeas(ideas);
  return n;
}

export function markSeen(id?: string) {
  const ideas = loadIdeas();
  for (const i of ideas) if (i.result && (!id || i.id === id)) i.seen = true;
  saveIdeas(ideas);
}

// ---------- Words ----------

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const signed = (x: number, d = 1) => `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(d)}%`;
const cls = (x: number | null) => (x == null ? '' : x >= 0 ? 'up' : 'down');
const short = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const dirWord = (d: Dir) => (d > 0 ? '▲ Up' : '▼ Down');

/** What happened, in one sentence, from the numbers alone. */
function verdict(i: Idea) {
  const r = i.result!;
  const move = `${r.ret >= 0 ? 'rose' : 'fell'} ${Math.abs(r.ret).toFixed(1)}%`;
  const call = `You called ${i.dir > 0 ? 'up' : 'down'}.`;
  if (Math.abs(r.ret) < 0.05) return `${call} It ended where it started.`;
  return r.right ? `${call} It ${move} over ${i.win} trading days.` : `${call} It ${move} instead.`;
}

function versusSector(i: Idea) {
  const r = i.result!;
  if (r.secRet == null || !i.secName) return '';
  const gap = r.ret - r.secRet;
  const sec = `${i.secName} ${r.secRet >= 0 ? 'rose' : 'fell'} ${Math.abs(r.secRet).toFixed(1)}% over the same days`;
  if (Math.abs(gap) < 0.5) return `${sec}: the stock moved with its group.`;
  return `${sec}, so ${i.t} ${gap > 0 ? 'beat' : 'trailed'} its group by ${Math.abs(gap).toFixed(1)} points.`;
}

function pathSvg(r: NonNullable<Idea['result']>, w = 280, h = 56) {
  const p = r.path;
  const lo = Math.min(...p), hi = Math.max(...p);
  const y = (v: number) => (h - 4 - ((v - lo) / (hi - lo || 1)) * (h - 8)).toFixed(1);
  const x = (k: number) => ((k / (p.length - 1)) * w).toFixed(1);
  const pts = (a: number, b: number) => p.slice(a, b + 1).map((v, k) => `${x(a + k)},${y(v)}`).join(' ');
  const ex = x(r.lead);
  return `<svg class="lb-path" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">
    <line x1="${ex}" x2="${ex}" y1="2" y2="${h - 2}" class="lb-path-call" />
    <polyline points="${pts(0, r.lead)}" class="lb-path-before" />
    <polyline points="${pts(r.lead, p.length - 1)}" class="lb-path-after ${cls(r.ret)}" pathLength="1" />
  </svg>`;
}

function ctxGrid(i: Idea) {
  const c = i.ctx;
  return `<dl class="lb-ctx">
    <dt>Market</dt><dd>${esc(c.mood)}</dd>
    <dt>${esc(i.t)} that day</dt><dd class="${cls(c.d1)}">${signed(c.d1)}</dd>
    ${i.secName && c.secD1 != null ? `<dt>${esc(i.secName)}</dt><dd class="${cls(c.secD1)}">${signed(c.secD1)}</dd>` : ''}
    <dt>Volume</dt><dd>${c.relVol.toFixed(1)}× usual</dd>
    ${c.peers.length ? `<dt>Peers</dt><dd>${c.peers.map((p) => `${esc(p.t)} <span class="${cls(p.d1)}">${p.d1 == null ? '–' : signed(p.d1)}</span>`).join(', ')}</dd>` : ''}
    <dt>Close</dt><dd>${i.price.toFixed(2)}</dd>
  </dl>`;
}

function openCard(i: Idea) {
  const p = progress(i, lastCloses);
  const day = p?.day ?? 0;
  const yours = p ? p.soFar * i.dir : null;
  return `<article class="lb-card open">
    <header class="lb-card-top"><span class="lb-k">Open · day ${day} of ${i.win}</span><span class="lb-chip open">open</span></header>
    <div class="lb-card-head"><span class="lb-tk">${esc(i.t)}</span><span class="lb-call ${i.dir > 0 ? 'up' : 'down'}">${dirWord(i.dir)}</span>
      ${p ? `<span class="lb-so-far ${cls(yours)}" title="How far it has moved your way so far">${signed(p.soFar)} <small>so far</small></span>` : ''}</div>
    <div class="lb-bar"><i style="width:${Math.round((day / i.win) * 100)}%"></i></div>
    ${i.why ? `<p class="lb-why">“${esc(i.why)}”</p>` : ''}
    <details class="lb-then"><summary>When you made the call · ${short(i.date)}</summary>${ctxGrid(i)}</details>
  </article>`;
}

function closedCard(i: Idea) {
  const r = i.result!;
  return `<article class="lb-card closed ${r.right ? 'right' : 'wrong'}">
    <header class="lb-card-top"><span class="lb-k">${short(i.date)} → ${short(r.exitDate)} · ${i.win} days</span><span class="lb-chip ${r.right ? 'right' : 'wrong'}">${r.right ? 'Right' : 'Wrong'}</span></header>
    <div class="lb-card-head"><span class="lb-tk">${esc(i.t)}</span><span class="lb-call ${i.dir > 0 ? 'up' : 'down'}">${dirWord(i.dir)}</span><span class="lb-ret ${cls(r.ret)}">${signed(r.ret)}</span></div>
    ${pathSvg(r)}
    <p class="lb-verdict">${verdict(i)}</p>
    ${versusSector(i) ? `<p class="lb-vs">${versusSector(i)}</p>` : ''}
    ${i.why ? `<p class="lb-why">“${esc(i.why)}”</p>` : ''}
    <details class="lb-then"><summary>When you made the call</summary>${ctxGrid(i)}</details>
  </article>`;
}

// ---------- The record ----------

function rate(xs: Idea[]) {
  return { n: xs.length, right: xs.filter((i) => i.result!.right).length };
}

/** The one thing your record most clearly says, only when the split has enough on both sides. */
function finding(graded: Idea[]) {
  const lines: { gap: number; text: string }[] = [];
  const followed = rate(graded.filter((i) => Math.sign(i.ctx.d1) === i.dir));
  const faded = rate(graded.filter((i) => Math.sign(i.ctx.d1) === -i.dir));
  if (followed.n >= 3 && faded.n >= 3) {
    const a = followed.right / followed.n, b = faded.right / faded.n;
    lines.push({
      gap: Math.abs(a - b),
      text: `When you went <b>with</b> the day’s move, you were right ${followed.right} of ${followed.n}. When you went <b>against</b> it, ${faded.right} of ${faded.n}.`,
    });
  }
  const wins = ([5, 10, 20] as Win[]).map((w) => ({ w, ...rate(graded.filter((i) => i.win === w)) })).filter((x) => x.n >= 3);
  if (wins.length >= 2) {
    const best = wins.reduce((a, b) => (b.right / b.n > a.right / a.n ? b : a));
    const worst = wins.reduce((a, b) => (b.right / b.n < a.right / a.n ? b : a));
    if (best !== worst)
      lines.push({
        gap: best.right / best.n - worst.right / worst.n,
        text: `Your ${best.w}-day calls are ${best.right} for ${best.n}; your ${worst.w}-day calls, ${worst.right} for ${worst.n}.`,
      });
  }
  lines.sort((a, b) => b.gap - a.gap);
  return lines[0]?.text ?? 'No clear pattern yet: your calls do about the same however you slice them.';
}

const INTRO =
  'Make a call on any stock in the Chart Room: up or down, over 5, 10 or 20 trading days, and one line on why. It’s saved with what the market looked like that day, then graded against the real close when its time is up. Calls can’t be edited or deleted after the first few seconds, so the record stays honest. They’re kept in this browser.';

const RECORD_NOTE = `Findings appear after ${FINDINGS_AT} graded calls, and only when there are at least 3 calls on each side of a comparison. A pattern from two trades is luck.`;

export function logbookView(): string {
  const ideas = loadIdeas();
  const open = ideas.filter((i) => !i.result).sort((a, b) => b.at - a.at);
  const graded = ideas.filter((i) => i.result).sort((a, b) => b.result!.exitDate.localeCompare(a.result!.exitDate) || b.at - a.at);
  const r = rate(graded);
  const avg = graded.length ? graded.reduce((s, i) => s + i.result!.ret * i.dir, 0) / graded.length : 0;
  const head = `<header class="lb-head">
      <p class="eyebrow">Learn · Logbook</p>
      <h2>Your calls ${xpIcon('logbook', INTRO)}</h2>
      ${xpBlock('logbook', INTRO)}
    </header>`;
  if (!ideas.length)
    return `<div class="lb-inner">${head}
      <div class="lb-empty">
        <p class="lb-empty-h">Make your first call</p>
        <p class="muted">Pick a stock that’s in play tonight and say where it goes next. You’ll find out if you were right.</p>
        <button class="btn primary" data-go="room">Open the Chart Room</button>
      </div></div>`;
  return `<div class="lb-inner">${head}
    <div class="lb-stats">
      <div class="lb-stat"><span class="lb-k">Hit rate</span><span class="lb-num">${r.n ? `${Math.round((r.right / r.n) * 100)}%` : '–'}</span><span class="lb-sub">${r.n ? `${r.right} of ${r.n} graded` : 'none graded yet'}</span></div>
      <div class="lb-stat"><span class="lb-k">Avg move your way</span><span class="lb-num ${r.n ? cls(avg) : ''}">${r.n ? signed(avg) : '–'}</span><span class="lb-sub">per graded call</span></div>
      <div class="lb-stat"><span class="lb-k">Open</span><span class="lb-num">${open.length}</span><span class="lb-sub">${open.length ? `next done in ${Math.min(...open.map((i) => i.win - (progress(i, lastCloses)?.day ?? 0)))} closes` : 'make another call'}</span></div>
    </div>
    <section class="lb-sec">
      <h3 class="lb-h">What your record says ${xpIcon('logbook-record', RECORD_NOTE)}</h3>
      ${
        r.n >= FINDINGS_AT
          ? `<p class="lb-finding">${finding(graded)}</p>${([5, 10, 20] as Win[])
              .map((w) => ({ w, ...rate(graded.filter((i) => i.win === w)) }))
              .filter((x) => x.n)
              .map((x) => `<div class="lb-row${x.n < 3 ? ' thin' : ''}"${x.n < 3 ? ' title="Too few calls to mean anything yet"' : ''}><span>${x.w} days</span><span class="lb-bar"><i style="width:${Math.round((x.right / x.n) * 100)}%"></i></span><span class="lb-mono">${x.right}/${x.n}</span></div>`)
              .join('')}`
          : `${xpBlock('logbook-record', RECORD_NOTE)}<p class="lb-finding muted">${FINDINGS_AT - r.n} more graded call${FINDINGS_AT - r.n === 1 ? '' : 's'} before your record says anything.</p>`
      }
    </section>
    ${open.length ? `<section class="lb-sec"><h3 class="lb-h">Open</h3><div class="lb-cards">${open.map(openCard).join('')}</div></section>` : ''}
    ${graded.length ? `<section class="lb-sec"><h3 class="lb-h">Graded</h3><div class="lb-cards">${graded.map(closedCard).join('')}</div></section>` : ''}
    <p class="muted small lb-foot">Graded on closing prices from Yahoo Finance. A call made on a day is measured from that day’s close. Nothing here is investment advice.</p>
  </div>`;
}

/** Re-renders with progress once the price file is in. */
export async function openLogbook(root: HTMLElement) {
  root.innerHTML = logbookView();
  const before = lastCloses;
  await refreshLogbook();
  if (!lastCloses && loadIdeas().length) lastCloses = await loadCloses();
  if (lastCloses !== before && root.isConnected && !root.hidden) root.innerHTML = logbookView();
}

// ---------- Home: a graded call waits face down until you turn it over ----------

export function homeFlip(): string {
  const fresh = loadIdeas().filter((i) => i.result && !i.seen);
  if (!fresh.length) return '';
  const i = fresh.sort((a, b) => b.result!.exitDate.localeCompare(a.result!.exitDate))[0];
  const r = i.result!;
  const more = fresh.length - 1;
  return `<div class="lb-flip" data-lb-flip="${esc(i.id)}">
    <button class="lb-flip-in" aria-label="Turn over your ${esc(i.t)} call">
      <span class="lb-face back"><span class="lb-k">Your call is in</span><span class="lb-tk">${esc(i.t)} ${i.dir > 0 ? '▲' : '▼'}</span><span class="lb-sub">${i.win} days since ${short(i.date)} · tap to turn it over</span></span>
      <span class="lb-face front ${r.right ? 'right' : 'wrong'}">
        <span class="lb-card-top"><span class="lb-k">${esc(i.t)} · ${i.win} days</span><span class="lb-chip ${r.right ? 'right' : 'wrong'}">${r.right ? 'Right' : 'Wrong'}</span></span>
        <span class="lb-ret ${cls(r.ret)}">${signed(r.ret)}</span>
        ${pathSvg(r, 280, 44)}
        <span class="lb-verdict">${verdict(i)}</span>
      </span>
    </button>
    <p class="lb-flip-after"><button class="link-btn" data-go="logbook">See it in your logbook${more ? ` (+${more} more graded)` : ''}</button></p>
  </div>`;
}

/** Turning the card over is what marks it seen, so it never vanishes before you look. */
export function wireHomeFlip(root: HTMLElement) {
  root.addEventListener('click', (e) => {
    const f = (e.target as HTMLElement).closest<HTMLElement>('[data-lb-flip]');
    if (!f || !(e.target as HTMLElement).closest('.lb-flip-in') || f.classList.contains('turned')) return;
    f.classList.add('turned');
    markSeen(f.dataset.lbFlip);
  });
}

/**
 * Dev only (?demo-logbook): backdated sample calls on real stocks, graded against the
 * real closes, so the whole Logbook can be tried without waiting days. Never in the build.
 */
export async function seedDemo() {
  const c = await loadCloses();
  if (!c) return;
  const n = c.days.length;
  const mk = (t: string, sector: string, secName: string, ago: number, win: Win, dir: Dir, d1: number): Idea => ({
    id: `${t}-demo${ago}`,
    t,
    name: t,
    sector,
    secName,
    dir,
    win,
    why: `Demo call on ${t}`,
    date: c.days[n - 1 - ago],
    at: Date.now() - ago * 864e5,
    price: c.c[t]?.[n - 1 - ago] ?? 0,
    ctx: { d1, secD1: -0.4, zVsSector: 2.1, relVol: 1.6, mood: 'Mixed', moodText: '', peers: [{ t: 'SPY', d1: 0.2 }] },
  });
  saveIdeas([
    mk('AAPL', 'XLK', 'Tech', 30, 10, 1, 1.2),
    mk('NVDA', 'XLK', 'Tech', 28, 20, -1, 2.1),
    mk('XOM', 'XLE', 'Energy', 25, 5, 1, -0.8),
    mk('JPM', 'XLF', 'Financials', 22, 10, -1, 1.5),
    mk('F', 'XLY', 'Discretionary', 18, 5, 1, 2.2),
    mk('PFE', 'XLV', 'Health care', 16, 10, 1, -1.1),
    mk('TSLA', 'XLY', 'Discretionary', 14, 5, -1, 3.0),
    mk('MSFT', 'XLK', 'Tech', 3, 10, 1, 0.9),
  ]);
}
