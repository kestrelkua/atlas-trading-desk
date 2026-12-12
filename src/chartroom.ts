/**
 * The Chart Room: the real market as one connected system, rebuilt every weekday
 * evening from the close. The tide across markets, the stocks in play and who moved
 * with them, and the classic chain reactions checked against this week's data.
 * Everything shown is measured; the questions it asks are prompts, not tips.
 */

import { xpBlock, xpIcon } from './explain';
import { addIdea, canUndo, loggedOn, undoIdea, type Dir, type Win } from './logbook';

export type Level = 'beginner' | 'intermediate' | 'advanced';

export interface Asset {
  key: string;
  name: string;
  long: string;
  kind: string;
  group?: 'cyclical' | 'sensitive' | 'defensive';
  closes: number[];
  last: number;
  d1: number | null;
  d5: number | null;
  d20: number | null;
  vol: number | null;
  relVol: number | null;
  bp1?: number;
  bp5?: number;
}

export interface MarketData {
  date: string;
  built: string;
  corrDays: number;
  broad: string[];
  cross: string[];
  sectorKeys: string[];
  industries: string[];
  assets: Record<string, Asset>;
  sectors: { key: string; breadth: number | null; cohesion: number | null; count: number; leaders: { t: string; name: string; d1: number }[]; laggards: { t: string; name: string; d1: number }[] }[];
  inPlay: InPlay[];
  chains: Chain[];
  protein: {
    nodes: string[];
    weeks: { date: string; corr: number[] }[];
    /** [leader, follower, r, r in the first half, r in the second half]: leader's move today vs follower's tomorrow. */
    lead?: [number, number, number, number, number][];
    leadDays?: number;
  };
}

interface InPlay {
  t: string;
  name: string;
  sector: string | null;
  sub: string;
  closes: number[];
  vols: number[];
  d1: number;
  d5: number;
  d20: number;
  relVol: number;
  z: number;
  zVsSector: number;
  corrSector: number | null;
  beta: number | null;
  trending: boolean;
  unusual: boolean;
  peers: { t: string; name: string; corr: number; d1: number | null }[];
  news: { title: string; link: string; at: string }[];
}

interface Chain {
  id: string;
  from: string;
  to: string;
  expect: 1 | -1;
  why: string;
  corr60: number | null;
  fromD5: number | null;
  toD5: number | null;
  fromBp?: number;
  link: 'holding' | 'reversed' | 'unclear';
  week: 'held' | 'broke' | 'quiet';
}

const LEVEL_KEY = 'atlas.level';
const base = import.meta.env.BASE_URL;

export function getLevel(): Level {
  try {
    const l = localStorage.getItem(LEVEL_KEY);
    if (l === 'beginner' || l === 'intermediate' || l === 'advanced') return l;
  } catch {}
  return 'intermediate';
}

function setLevel(l: Level) {
  try {
    localStorage.setItem(LEVEL_KEY, l);
  } catch {}
}

let dataPromise: Promise<MarketData | null> | null = null;
/** The latest evening edition, fetched once per visit. */
export function loadMarket(): Promise<MarketData | null> {
  dataPromise ??= (async () => {
    try {
      const r = await fetch(`${base}market/latest.json`, { cache: 'no-cache' });
      return r.ok ? ((await r.json()) as MarketData) : null;
    } catch {
      return null;
    }
  })();
  return dataPromise;
}

// ---------- Formatting ----------

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const dir = (x: number | null | undefined) => (x == null ? '' : x > 0 ? 'up' : x < 0 ? 'down' : '');
const signed = (x: number | null | undefined, d = 1) => (x == null ? '–' : `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(d)}%`);
const bp = (x: number | null | undefined) => (x == null ? '–' : `${x >= 0 ? '+' : '−'}${Math.abs(x)} bp`);
const num = (x: number | null | undefined, d = 2) => (x == null ? '–' : `${x < 0 ? '−' : ''}${Math.abs(x).toFixed(d)}`);
const longDate = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
const shortDate = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

/** A thin-line sparkline, with a dot on the last close. */
function spark(closes: number[], w = 120, h = 32, cls = '') {
  const v = closes.filter((x) => x != null);
  if (v.length < 2) return '';
  const lo = Math.min(...v), hi = Math.max(...v), span = hi - lo || 1;
  const pts = v.map((c, i) => [(i / (v.length - 1)) * (w - 4) + 2, h - 3 - ((c - lo) / span) * (h - 6)]);
  const d = pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('');
  const [lx, ly] = pts[pts.length - 1];
  const trend = v[v.length - 1] >= v[0] ? 'up' : 'down';
  return `<svg class="cr-spark ${cls}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><path d="${d}" pathLength="1"/><circle cx="${lx.toFixed(1)}" cy="${ly.toFixed(1)}" r="2.2" class="${trend}"/></svg>`;
}

/** Price line over faint volume bars, for the in-play cards. */
function priceVol(closes: number[], vols: number[], w = 280, h = 70) {
  const v = closes.filter((x) => x != null);
  const lo = Math.min(...v), hi = Math.max(...v), span = hi - lo || 1;
  const vmax = Math.max(...vols, 1);
  const bw = (w - 4) / vols.length;
  const bars = vols.map((x, i) => {
    const bh = (x / vmax) * (h * 0.3);
    return `<rect x="${(2 + i * bw).toFixed(1)}" y="${(h - bh).toFixed(1)}" width="${Math.max(0.6, bw - 0.8).toFixed(1)}" height="${bh.toFixed(1)}" class="${i === vols.length - 1 ? 'last' : ''}"/>`;
  });
  const pts = v.map((c, i) => `${i ? 'L' : 'M'}${((i / (v.length - 1)) * (w - 4) + 2).toFixed(1)} ${(h * 0.66 - ((c - lo) / span) * (h * 0.62) + 2).toFixed(1)}`).join('');
  return `<svg class="cr-pv" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><g class="vols">${bars.join('')}</g><path d="${pts}" pathLength="1"/></svg>`;
}

// ---------- The tide ----------

/** Which markets the strip shows at each level. */
const TIDE: Record<Level, string[]> = {
  beginner: ['SPY', 'QQQ', '^TNX', 'UUP', 'USO', 'GLD', '^VIX'],
  intermediate: ['SPY', 'QQQ', 'IWM', '^TNX', 'TLT', 'HYG', 'UUP', 'GLD', 'USO', 'CPER', '^VIX', 'BTC-USD'],
  advanced: ['SPY', 'QQQ', 'IWM', 'EFA', 'EEM', '^TNX', 'IEF', 'TLT', 'HYG', 'UUP', 'GLD', 'USO', 'CPER', 'UNG', '^VIX', 'BTC-USD'],
};

/** Risk-on, risk-off or mixed, read from stocks, fear and credit, with the facts behind it. */
function moodOf(m: MarketData) {
  const a = m.assets;
  const spy = a.SPY?.d1 ?? 0, vix = a['^VIX']?.d1 ?? 0, hyg = a.HYG?.d1 ?? 0, tlt = a.TLT?.d1 ?? 0, gld = a.GLD?.d1 ?? 0;
  const on = spy > 0.3 && vix < 0 && hyg >= -0.1;
  const off = spy < -0.3 && vix > 0;
  const label = on ? 'Risk-on' : off ? 'Risk-off' : 'Mixed';
  const facts = [
    `stocks ${spy >= 0 ? 'up' : 'down'} ${Math.abs(spy).toFixed(1)}%`,
    `fear ${vix >= 0 ? 'up' : 'down'} ${Math.abs(vix).toFixed(0)}%`,
    Math.abs(hyg) < 0.15 ? 'junk bonds steady' : `junk bonds ${hyg > 0 ? 'up' : 'down'}`,
    Math.abs(tlt) >= 0.5 ? `Treasuries ${tlt > 0 ? 'up' : 'down'} ${Math.abs(tlt).toFixed(1)}%` : '',
    Math.abs(gld) >= 1 ? `gold ${gld > 0 ? 'up' : 'down'} ${Math.abs(gld).toFixed(1)}%` : '',
  ].filter(Boolean);
  return { on, off, label, facts };
}

function mood(m: MarketData, level: Level) {
  const { on, off, label, facts } = moodOf(m);
  const plain =
    level === 'beginner'
      ? on
        ? ' Investors were willing to take chances.'
        : off
          ? ' Investors were looking for safety.'
          : ' Markets sent mixed signals.'
      : '';
  return `<p class="cr-mood ${on ? 'on' : off ? 'off' : 'mixed'}"><span class="cr-mood-lbl">${label}</span> ${facts.join(', ')}.${plain}</p>`;
}

function tideTile(a: Asset, level: Level, i: number) {
  const rate = a.kind === 'rate';
  const main = rate ? bp(a.bp1) : signed(a.d1);
  const week = rate ? bp(a.bp5) : signed(a.d5);
  const last = rate ? `${a.last.toFixed(2)}%` : a.last >= 1000 ? Math.round(a.last).toLocaleString('en-US') : a.last.toFixed(2);
  return `<div class="cr-tile" style="--i:${i}" title="${esc(a.long)}">
    <span class="cr-tile-name">${esc(a.name)}</span>
    <span class="cr-tile-big ${dir(rate ? a.bp1 : a.d1)}">${main}</span>
    ${spark(a.closes)}
    <span class="cr-tile-sub">${level === 'beginner' ? `week ${week}` : `${last} · 1w ${week}${level === 'advanced' ? ` · 1m ${rate ? '' : signed(a.d20)}` : ''}`}</span>
  </div>`;
}

// ---------- In play ----------

/** One line that points at what's unusual. Beginners get a plain description, intermediates a question. */
function prompt(p: InPlay, m: MarketData, level: Level) {
  if (level === 'advanced') return '';
  const sec = p.sector ? m.assets[p.sector] : null;
  const secMove = sec?.d1 ?? 0;
  const moved = `${p.d1 >= 0 ? 'rose' : 'fell'} ${Math.abs(p.d1).toFixed(1)}%`;
  // Out of line with its sector: either it moved far more, or it barely moved while the sector did.
  const outOfLine = Math.abs(p.zVsSector) >= 2;
  const against = outOfLine && Math.sign(p.d1) !== Math.sign(secMove) && Math.abs(p.d1) >= 1;
  const lagged = outOfLine && !against && Math.abs(p.d1) < Math.abs(secMove);
  const opposite = Math.sign(p.d1) !== Math.sign(secMove) && Math.abs(p.d1) > 1 && (p.corrSector ?? 0) > 0.5;
  const heavy = p.relVol >= 1.8;
  const secName = sec ? esc(sec.name.toLowerCase()) : 'its sector';
  const secMoved = `${secMove >= 0 ? 'rose' : 'fell'} ${Math.abs(secMove).toFixed(1)}%`;
  if (level === 'beginner') {
    if (against) return `${esc(p.name)} ${moved} while ${secName} ${secMoved}. Going against its whole group usually means news about the company itself.`;
    if (lagged) return `${esc(p.name)} barely moved (${signed(p.d1)}) while ${secName} ${secMoved}. When a stock ignores its whole group, something about the company is holding it in place.`;
    if (outOfLine) return `${esc(p.name)} ${moved} while ${secName} ${secMoved}. A move that much bigger than its neighbors usually means news about the company itself.`;
    if (heavy) return `${esc(p.name)} traded ${p.relVol.toFixed(1)} times its usual volume. Lots of trading means lots of people had an opinion today.`;
    return `${esc(p.name)} ${moved}, standing out a little on a quiet day.`;
  }
  if (opposite) return `It usually moves with ${sec ? esc(sec.name) : 'its sector'}, but went the other way today. What changed?`;
  if (against) return `${sec ? esc(sec.name) : 'Its sector'} ${secMoved}, but it ${moved}. Company news, or a warning for the group?`;
  if (lagged) return `${sec ? esc(sec.name) : 'Its sector'} ${secMoved} and it barely followed. What’s holding it back?`;
  if (outOfLine && heavy) return `A move ${Math.abs(p.zVsSector).toFixed(1)}× its usual swing on ${p.relVol.toFixed(1)}× volume. One-day news, or the start of a trend?`;
  if (outOfLine) return `Far bigger than its sector’s move, but on ordinary volume. Is anyone really behind it?`;
  if (heavy && Math.abs(p.d1) < 1) return `Heavy volume, small price change. Someone quietly buying, or selling?`;
  return `It stood out on a quiet day. Does the chart agree with the story?`;
}

function inPlayCard(p: InPlay, m: MarketData, level: Level) {
  const sec = p.sector ? m.assets[p.sector] : null;
  const spy = m.assets.SPY;
  const peers = level === 'beginner' ? p.peers.slice(0, 2) : p.peers.slice(0, level === 'advanced' ? 4 : 3);
  const q = prompt(p, m, level);
  const news = p.news.slice(0, level === 'advanced' ? 2 : 1);
  const stats =
    level === 'beginner'
      ? [`Volume ${p.relVol.toFixed(1)}× usual`]
      : [`Vol ${p.relVol.toFixed(1)}×`, `vs sector ${num(p.zVsSector, 1)}σ`, ...(level === 'advanced' ? [`β ${num(p.beta)}`, `ρ sector ${num(p.corrSector)}`, `1m ${signed(p.d20)}`] : [`1w ${signed(p.d5)}`])];
  return `<article class="cr-card${p.unusual ? '' : ' quiet'}" id="cr-card-${esc(p.t)}" data-tilt>
    <header class="cr-card-head">
      <span class="cr-tk">${esc(p.t)}</span>
      <span class="cr-card-name">${esc(p.name)}</span>
      <span class="cr-big ${dir(p.d1)}">${signed(p.d1)}</span>
    </header>
    <p class="cr-card-sub">${sec ? `<button class="cr-show" data-cr="show" data-k="${esc(p.sector ?? '')}" title="Show ${esc(sec.name)} in the structure">◇ ${esc(sec.name)}</button>` : ''} · ${esc(p.sub)}${p.trending ? ' · <span class="cr-flag">trending</span>' : ''}${p.unusual ? '' : ' · <span class="cr-flag muted">quiet-day standout</span>'}</p>
    ${priceVol(p.closes, p.vols)}
    <p class="cr-stats">${stats.map((s) => `<span>${s}</span>`).join('')}</p>
    <div class="cr-with">
      <span class="cr-with-lbl">Moved with</span>
      ${sec ? `<span class="cr-peer"><b>${esc(sec.name)}</b> <i class="${dir(sec.d1)}">${signed(sec.d1)}</i></span>` : ''}
      ${spy ? `<span class="cr-peer"><b>S&amp;P 500</b> <i class="${dir(spy.d1)}">${signed(spy.d1)}</i></span>` : ''}
      ${peers.map((x) => `<span class="cr-peer" title="${esc(x.name)}${level === 'advanced' ? '' : `: moves with ${esc(p.t)} more than almost any other stock`}"><b>${esc(x.t)}</b> <i class="${dir(x.d1)}">${signed(x.d1)}</i>${level === 'advanced' ? ` <u>ρ ${x.corr.toFixed(2)}</u>` : ''}</span>`).join('')}
    </div>
    ${q ? `<p class="cr-q">${q}</p>` : ''}
    ${news.map((n) => `<a class="cr-news" href="${esc(n.link)}" target="_blank" rel="noopener noreferrer">${esc(n.title)} <span>${shortDate(n.at)} ↗</span></a>`).join('')}
    <div class="cr-log">${logArea(p.t, m.date)}</div>
  </article>`;
}

// ---------- Making a call for the Logbook ----------

const CALL_NOTE =
  'Say where this stock goes next and over how long. Your call is graded against the real close that many trading days from tonight, and saved with what the market looked like today, so you can see later what you were looking at.';

function logArea(t: string, date: string) {
  const i = loggedOn(t, date);
  if (!i) return `<button class="cr-log-btn" data-cr="log" data-t="${esc(t)}">Make a call</button>`;
  return `<p class="cr-logged"><span class="${i.dir > 0 ? 'up' : 'down'}">${i.dir > 0 ? '▲ Up' : '▼ Down'}</span> over ${i.win} days, logged.
    ${canUndo(i) ? `<button class="link-btn" data-cr="log-undo" data-id="${esc(i.id)}">Undo</button>` : ''}
    <button class="link-btn" data-go="logbook">Logbook →</button></p>`;
}

function logForm(t: string) {
  return `<form class="lb-form" data-t="${esc(t)}" data-win="10">
    ${xpBlock('logbook-call', CALL_NOTE)}
    <div class="lb-form-row"><span class="lb-k">Your call ${xpIcon('logbook-call', CALL_NOTE)}</span>
      <div class="seg" role="group" aria-label="Direction"><button type="button" data-cr="log-dir" data-v="1">▲ Up</button><button type="button" data-cr="log-dir" data-v="-1">▼ Down</button></div></div>
    <div class="lb-form-row"><span class="lb-k">Over</span>
      <div class="seg" role="group" aria-label="Trading days">${[5, 10, 20].map((w) => `<button type="button" data-cr="log-win" data-v="${w}" class="${w === 10 ? 'active' : ''}">${w} days</button>`).join('')}</div></div>
    <input name="why" maxlength="120" autocomplete="off" placeholder="One line on why" aria-label="One line on why" />
    <p class="lb-err" aria-live="polite"></p>
    <div class="lb-form-acts"><button type="submit" class="btn primary small">Save call</button><button type="button" class="btn ghost small" data-cr="log-cancel">Cancel</button></div>
  </form>`;
}

// ---------- Chain reactions ----------

const WEEK_TEXT = { held: 'Held this week', broke: 'Broke this week', quiet: 'Quiet this week' };

function chainRow(c: Chain, m: MarketData, level: Level) {
  const f = m.assets[c.from], t = m.assets[c.to];
  if (!f || !t) return '';
  const fromMove = c.from === '^TNX' ? bp(c.fromBp) : signed(c.fromD5);
  const linkNote =
    c.link === 'holding'
      ? level === 'advanced'
        ? `3-month ρ ${num(c.corr60)}`
        : 'Link holding lately'
      : c.link === 'reversed'
        ? `Reversed lately${level === 'advanced' ? ` (ρ ${num(c.corr60)})` : ''}`
        : `No clear link lately${level === 'advanced' ? ` (ρ ${num(c.corr60)})` : ''}`;
  return `<li class="cr-chain ${c.week} link-${c.link}">
    <svg class="cr-chain-line" viewBox="0 0 100 12" preserveAspectRatio="none" aria-hidden="true">
      <line x1="4" y1="6" x2="96" y2="6"/>
      <circle class="end" cx="4" cy="6" r="2.6"/><circle class="end" cx="96" cy="6" r="2.6"/>
      <circle class="pulse" cx="4" cy="6" r="2.2"/>
    </svg>
    <div class="cr-chain-text">
      <p class="cr-chain-title"><b>${esc(f.name)}</b> <span class="cr-arrow">${c.expect > 0 ? '⇉' : '⇄'}</span> <b>${esc(t.name)}</b> <span class="cr-expect">${c.expect > 0 ? 'usually together' : 'usually opposite'}</span></p>
      <p class="cr-chain-nums">${esc(f.name)} <i class="${dir(c.from === '^TNX' ? c.fromBp : c.fromD5)}">${fromMove}</i> · ${esc(t.name)} <i class="${dir(c.toD5)}">${signed(c.toD5)}</i> <span class="muted">this week</span></p>
      ${level === 'beginner' ? `<p class="cr-why">${esc(c.why)}</p>` : ''}
    </div>
    <div class="cr-verdict"><span class="cr-badge ${c.week}">${WEEK_TEXT[c.week]}</span><span class="cr-link">${linkNote}</span></div>
  </li>`;
}

// ---------- Sectors ----------

function sectorRow(s: MarketData['sectors'][number], m: MarketData, level: Level) {
  const a = m.assets[s.key];
  if (!a) return '';
  return `<li class="cr-sector" id="cr-sector-${esc(s.key)}">
    <span class="cr-sector-name">${esc(a.name)}</span>
    <span class="cr-sector-move ${dir(a.d1)}">${signed(a.d1)}</span>
    <span class="cr-breadth" title="${s.breadth}% of its ${s.count} stocks rose"><span style="width:${s.breadth ?? 0}%"></span></span>
    <span class="cr-sector-note">${level === 'beginner' ? `${s.breadth}% of its stocks rose` : `${s.breadth}% up${level === 'advanced' ? ` · cohesion ${num(s.cohesion)}` : ''}`}</span>
    <button class="cr-show" data-cr="show" data-k="${esc(s.key)}" title="Show ${esc(a.name)} in the structure">◇<span class="cr-show-long"> In the structure</span></button>
  </li>`;
}

// ---------- The view ----------

export class ChartRoomView {
  private data: MarketData | null = null;
  private level: Level = getLevel();
  private opened = false;
  private wantGuide = false;
  /** The 3D protein, loaded on demand with three.js. */
  private protein: { dispose(): void; applyTheme(): void; pause(): void; resume(): void; openGuide(): void; show(key: string): void } | null = null;

  constructor(private root: HTMLElement) {
    root.addEventListener('click', (e) => this.onClick(e));
    root.addEventListener('submit', (e) => this.saveCall(e));
    root.addEventListener('pointermove', (e) => this.tilt(e));
    root.addEventListener('pointerleave', () => this.untilt(), true);
  }

  async open() {
    if (this.opened) {
      this.protein?.resume();
      return;
    }
    this.opened = true;
    this.root.innerHTML = '<div class="cr-inner"><p class="muted cr-loading">Opening the Chart Room…</p></div>';
    this.data = await loadMarket();
    this.render();
  }

  pause() {
    this.protein?.pause();
  }

  /** Sets the level from outside (the welcome tour asks), redrawing if the room is open. */
  useLevel(l: Level) {
    this.level = l;
    setLevel(l);
    if (this.opened && this.data) this.render();
  }

  /** Opens the structure guide: now if the 3D view is up, or as soon as it loads. */
  openGuide() {
    try {
      localStorage.removeItem('atlas.protein.guide');
    } catch {}
    if (this.protein) this.protein.openGuide();
    else this.wantGuide = true;
  }

  applyTheme() {
    this.protein?.applyTheme();
  }

  private render() {
    const m = this.data;
    if (!m) {
      this.root.innerHTML = `<div class="cr-inner"><header class="cr-head"><p class="eyebrow">Chart Room</p><h2>Not built yet</h2><p class="muted">The first edition appears after the next market close.</p></header></div>`;
      return;
    }
    const L = this.level;
    const levels: [Level, string][] = [
      ['beginner', 'Beginner'],
      ['intermediate', 'Intermediate'],
      ['advanced', 'Advanced'],
    ];
    const unusual = m.inPlay.filter((p) => p.unusual).length;
    const shown = L === 'beginner' ? m.inPlay.slice(0, 3) : L === 'intermediate' ? m.inPlay.slice(0, 5) : m.inPlay;
    const chains = L === 'beginner' ? m.chains.filter((c) => c.week !== 'quiet').concat(m.chains.filter((c) => c.week === 'quiet')).slice(0, 4) : m.chains;
    const sectors = [...m.sectors].sort((a, b) => (m.assets[b.key]?.d1 ?? 0) - (m.assets[a.key]?.d1 ?? 0));
    const stale = (Date.now() - Date.parse(`${m.date}T21:00:00Z`)) / 86400000 > 4;
    this.protein?.dispose();
    this.protein = null;
    this.root.innerHTML = `
      <div class="cr-inner">
        <header class="cr-head">
          <div>
            <p class="eyebrow">Chart Room · evening edition</p>
            <h2>${longDate(m.date)}</h2>
            <p class="muted">${stale ? 'The latest edition. A new one is built after each weekday close.' : 'Built from the close. A new edition after each weekday close.'}</p>
          </div>
          <div class="seg cr-level" role="group" aria-label="Level">${levels.map(([k, n]) => `<button data-cr="level" data-l="${k}" class="${k === L ? 'active' : ''}" aria-pressed="${k === L}">${n}</button>`).join('')}</div>
        </header>

        <section class="cr-sec cr-tide">
          <h3 class="cr-h">The tide</h3>
          ${mood(m, L)}
          <div class="cr-tiles">${TIDE[L].map((k) => m.assets[k]).filter(Boolean).map((a, i) => tideTile(a, L, i)).join('')}</div>
        </section>

        <section class="cr-sec cr-structure">
          <div class="cr-h-row">
            <h3 class="cr-h">The structure</h3>
            <p class="muted small">${L === 'beginner' ? 'Sectors that move together sit close. Drag to turn it, tap a shape to open it.' : `How sectors and other markets moved together over the last ${m.corrDays} trading days. Drag to turn it, click a shape to open its profile.`}</p>
          </div>
          <div class="cr-protein" aria-label="3D map of how sectors and markets move together"><p class="muted cr-protein-wait">Loading the 3D view…</p></div>
        </section>

        <section class="cr-sec">
          <div class="cr-h-row">
            <h3 class="cr-h">In play</h3>
            <p class="muted small">${
              unusual >= shown.length
                ? 'Stocks with unusual volume, or a move far out of line with their sector.'
                : unusual
                  ? `A quiet day. ${unusual === 1 ? 'One stock' : `${unusual} stocks`} clearly stood out; the rest, marked with dashed edges, are the next biggest standouts.`
                  : 'A quiet day: nothing stood far out, so these are the biggest standouts.'
            }</p>
          </div>
          <div class="cr-cards">${shown.map((p) => inPlayCard(p, m, L)).join('')}</div>
        </section>

        <section class="cr-sec">
          <div class="cr-h-row">
            <h3 class="cr-h">Chain reactions</h3>
            <p class="muted small">${L === 'beginner' ? 'Markets that usually push each other around, and whether they did this week.' : 'Textbook links between markets, checked against this week and the last three months.'}</p>
          </div>
          <ul class="cr-chains">${chains.map((c) => chainRow(c, m, L)).join('')}</ul>
        </section>

        ${
          L === 'beginner'
            ? ''
            : `<section class="cr-sec">
          <h3 class="cr-h">Sectors today</h3>
          <ul class="cr-sectors">${sectors.map((s) => sectorRow(s, m, L)).join('')}</ul>
        </section>`
        }

        <p class="muted small cr-foot">Prices from Yahoo Finance at the ${shortDate(m.date)} close. Correlation shows what moved together, not what caused what. Nothing here is investment advice.</p>
      </div>`;
    this.loadProtein();
  }

  private async loadProtein() {
    const el = this.root.querySelector<HTMLElement>('.cr-protein');
    if (!el || !this.data) return;
    try {
      const { Protein } = await import('./protein');
      if (!el.isConnected) return;
      el.innerHTML = '';
      this.protein = new Protein(el, this.data, this.level);
      if (this.wantGuide) {
        this.wantGuide = false;
        setTimeout(() => el.scrollIntoView({ behavior: 'smooth', block: 'center' }), 300);
      }
    } catch (e) {
      console.warn(e);
      el.innerHTML = '<p class="muted cr-protein-wait">The 3D view couldn’t start on this device.</p>';
    }
  }

  private onClick(e: Event) {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-cr]');
    if (!el) return;
    const card = el.closest<HTMLElement>('.cr-card');
    const form = el.closest<HTMLFormElement>('.lb-form');
    switch (el.dataset.cr) {
      case 'log': {
        const area = el.closest<HTMLElement>('.cr-log')!;
        area.innerHTML = logForm(el.dataset.t!);
        card?.classList.add('logging');
        this.reset(card!);
        area.querySelector<HTMLElement>('[data-cr="log-dir"]')?.focus();
        return;
      }
      case 'log-cancel':
        card?.classList.remove('logging');
        el.closest<HTMLElement>('.cr-log')!.innerHTML = logArea(form!.dataset.t!, this.data!.date);
        return;
      case 'log-dir':
      case 'log-win':
        el.parentElement!.querySelectorAll('button').forEach((b) => b.classList.toggle('active', b === el));
        form!.dataset[el.dataset.cr === 'log-dir' ? 'dir' : 'win'] = el.dataset.v;
        form!.querySelector('.lb-err')!.textContent = '';
        return;
      case 'log-undo': {
        const area = el.closest<HTMLElement>('.cr-log')!;
        undoIdea(el.dataset.id!);
        area.innerHTML = logArea(card!.id.replace('cr-card-', ''), this.data!.date);
        return;
      }
    }
    if (el.dataset.cr === 'show') return this.protein?.show(el.dataset.k!);
    if (el.dataset.cr === 'level') {
      const l = el.dataset.l as Level;
      if (l === this.level) return;
      this.level = l;
      setLevel(l);
      const y = window.scrollY;
      this.render();
      window.scrollTo(0, y);
    }
  }

  private saveCall(e: Event) {
    const form = (e.target as HTMLElement).closest<HTMLFormElement>('.lb-form');
    if (!form || !this.data) return;
    e.preventDefault();
    const err = form.querySelector('.lb-err')!;
    const why = (form.elements.namedItem('why') as HTMLInputElement).value.trim();
    if (!form.dataset.dir) return void (err.textContent = 'Pick up or down first.');
    if (!why) return void (err.textContent = 'Write one line on why. It’s what you’ll learn from later.');
    const m = this.data;
    const p = m.inPlay.find((x) => x.t === form.dataset.t);
    if (!p) return;
    const sec = p.sector ? m.assets[p.sector] : null;
    const md = moodOf(m);
    addIdea({
      t: p.t,
      name: p.name,
      sector: p.sector,
      secName: sec?.name ?? null,
      dir: +form.dataset.dir as Dir,
      win: +(form.dataset.win ?? 10) as Win,
      why,
      date: m.date,
      price: p.closes[p.closes.length - 1],
      ctx: {
        d1: p.d1,
        secD1: sec?.d1 ?? null,
        zVsSector: p.zVsSector,
        relVol: p.relVol,
        mood: md.label,
        moodText: md.facts.join(', '),
        peers: p.peers.slice(0, 3).map((x) => ({ t: x.t, d1: x.d1 })),
      },
    });
    const card = form.closest<HTMLElement>('.cr-card')!;
    card.classList.remove('logging');
    card.classList.add('logged');
    const area = form.closest<HTMLElement>('.cr-log')!;
    area.innerHTML = logArea(p.t, m.date);
    // The Undo only lasts a few seconds; after that the call stands.
    setTimeout(() => area.isConnected && (area.innerHTML = logArea(p.t, m.date)), 10_500);
  }

  /** A slight 3D tilt toward the cursor on in-play cards (mouse only). */
  private tilt(e: PointerEvent) {
    if (e.pointerType !== 'mouse' || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let card = (e.target as HTMLElement).closest<HTMLElement>('[data-tilt]');
    if (card?.classList.contains('logging')) card = null;
    this.root.querySelectorAll<HTMLElement>('[data-tilt].tilting').forEach((c) => c !== card && this.reset(c));
    if (!card) return;
    const r = card.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5;
    const y = (e.clientY - r.top) / r.height - 0.5;
    card.classList.add('tilting');
    card.style.transform = `perspective(800px) rotateX(${(-y * 4).toFixed(2)}deg) rotateY(${(x * 5).toFixed(2)}deg)`;
    card.style.setProperty('--gx', `${((x + 0.5) * 100).toFixed(0)}%`);
    card.style.setProperty('--gy', `${((y + 0.5) * 100).toFixed(0)}%`);
  }

  private untilt() {
    this.root.querySelectorAll<HTMLElement>('[data-tilt].tilting').forEach((c) => this.reset(c));
  }

  private reset(c: HTMLElement) {
    c.classList.remove('tilting');
    c.style.transform = '';
  }
}
