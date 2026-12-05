/**
 * The Drills page drawn like an analyst's screen: your session as a stock ($YOU), the cards
 * in your review boxes as an order book, and your patterns as a heatmap. Everything is
 * measured from your answers and the cards' real moves.
 *
 * $YOU's price: it opens each session at 100 and moves by 10 × (your points − what guessing
 * would earn on that card), so guessing is a flat line at 100 and anything above is edge.
 * Each candle's wick spans that card's best case (right) to its worst (missed).
 */

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const f1 = (x: number) => x.toFixed(1);
const signed = (x: number, d = 1) => `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(d)}`;
const half = (x: number) => `${Math.floor(x)}${x % 1 ? '½' : ''}`.replace(/^0½/, '½');

export interface Row {
  /** "Aflac · Nov 2023" */
  name: string;
  /** 1 up, 0 sideways, -1 down, null: no answer. */
  said: 1 | 0 | -1 | null;
  /** 1, 0.5 or 0. */
  pts: number;
  /** The real move to the exit, in %. */
  move: number;
  /** Days the card asked about. */
  days: number;
  /** Long cards: what the signal alone scored (1 or 0). */
  sig?: number;
}

export interface Session {
  kind: 'short' | 'long';
  title: string;
  rows: Row[];
  /** Guessing's expected points per card, 0..1. */
  guess: number;
  /** The best close of an earlier session, if any. */
  best?: number;
}

const UNIT = 10;
const WORD = { 1: 'up', 0: 'sideways', '-1': 'down' } as Record<string, string>;

/** The price path: opens at 100, one step per card. */
export function pricePath(s: Session) {
  const out = [100];
  for (const r of s.rows) out.push(out[out.length - 1] + UNIT * (r.pts - s.guess));
  return out;
}

/** Paper trades: up buys, down shorts, sideways or no answer stays out; each at the card's real move to the exit. */
function trades(rows: Row[]) {
  return rows.map((r) => (r.said === 1 ? r.move : r.said === -1 ? -r.move : 0));
}

function verdict(score: number, n: number, guess: number) {
  const diff = Math.round((score / n - guess) * 100);
  return diff >= 5 ? { word: 'Beat', cls: 'beat', diff } : diff <= -5 ? { word: 'Missed', cls: 'miss', diff } : { word: 'In line', cls: 'line', diff };
}

/** The whole summary: report header, the $YOU chart, the tape and the tiles. */
export function sessionHTML(s: Session) {
  const n = s.rows.length;
  const score = s.rows.reduce((a, r) => a + r.pts, 0);
  const path = pricePath(s);
  const close = path[n];
  const v = verdict(score, n, s.guess);
  const tr = trades(s.rows);
  const equity = tr.reduce((e, t) => e * (1 + t / 100), 10000);
  const bestTrade = tr.reduce((b, t, i) => (t > b.t ? { t, i } : b), { t: -Infinity, i: -1 });
  let run = 0, streak = 0;
  for (const r of s.rows) streak = Math.max(streak, (run = r.pts === 1 ? run + 1 : 0));
  const ath = s.best == null || close > s.best;
  const sig = s.kind === 'long' ? s.rows.reduce((a, r) => a + (r.sig ?? 0), 0) : null;
  const tape = s.rows.map((r) => `<span class="ds-tk ${r.move >= 0 ? 'up' : 'down'}">${esc(r.name.split(' · ')[0].toUpperCase())} ${r.move >= 0 ? '▲' : '▼'}${f1(Math.abs(r.move))}%</span>`).join('');
  return `<div class="ds" style="--n:${n}">
    <div class="ds-tape" aria-hidden="true"><div class="ds-tape-in">${tape}${tape}</div></div>
    <header class="ds-head">
      <div>
        <p class="dr-k">Session report · ${new Date().toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })} · ${esc(s.title)}</p>
        <p class="ds-score"><span class="ds-count" data-to="${score}">0</span><small> of ${n}</small></p>
        <dl class="ds-lines">
          <div><dt>Actual</dt><dd>${Math.round((score / n) * 100)}%</dd></div>
          <div><dt>Consensus <span class="muted">(guessing)</span></dt><dd>${Math.round(s.guess * 100)}%</dd></div>
          ${sig != null ? `<div><dt>Signal alone</dt><dd>${Math.round((sig / n) * 100)}%</dd></div>` : ''}
        </dl>
      </div>
      <div class="ds-stamp ${v.cls}" aria-label="${v.word} consensus by ${Math.abs(v.diff)} points"><b>${v.word}</b><span>${v.diff >= 0 ? '+' : '−'}${Math.abs(v.diff)} pts</span></div>
    </header>
    ${chartSVG(s, path)}
    <p class="ds-tip" aria-live="polite">Tap a candle to open that card.</p>
    <div class="ds-tiles">
      <div class="ds-tile"><span class="dr-k">$YOU close</span><b class="${close >= 100 ? 'up' : 'down'}">${f1(close)}</b><small>${ath ? (s.best == null ? 'first session: your high to beat' : `new high · was ${f1(s.best)}`) : `high ${f1(s.best!)}`}</small></div>
      <div class="ds-tile"><span class="dr-k">Paper P&amp;L</span><b class="${equity >= 10000 ? 'up' : 'down'}">$${Math.round(equity).toLocaleString('en-US')}</b><small>$10,000 traded on every call</small></div>
      <div class="ds-tile"><span class="dr-k">Best trade</span><b class="up">${bestTrade.t > 0 ? `${signed(bestTrade.t)}%` : '—'}</b><small>${bestTrade.t > 0 ? esc(s.rows[bestTrade.i].name.split(' · ')[0]) : 'no winning trade'}</small></div>
      <div class="ds-tile"><span class="dr-k">Streak</span><b>${streak}</b><small>right in a row</small></div>
    </div>
  </div>`;
}

const W = 640, H = 250, L = 8, R = 46, T = 16, B = 22;

function chartSVG(s: Session, path: number[]) {
  const n = s.rows.length;
  const highs = path.slice(0, n).map((o) => o + UNIT * (1 - s.guess));
  const lows = path.slice(0, n).map((o) => o - UNIT * s.guess);
  const sigPath = s.kind === 'long' ? s.rows.reduce((p, r) => [...p, p[p.length - 1] + UNIT * ((r.sig ?? 0) - s.guess)], [100]) : null;
  const tr = trades(s.rows);
  const eq = tr.reduce((p, t) => [...p, p[p.length - 1] * (1 + t / 100)], [100]).map((x) => x - 100);
  const vals = [...highs, ...lows, 100, ...(s.best != null ? [s.best] : []), ...(sigPath ?? [])];
  let lo = Math.min(...vals), hi = Math.max(...vals);
  const pad = (hi - lo) * 0.08 || 5;
  lo -= pad;
  hi += pad;
  const y = (p: number) => T + ((hi - p) / (hi - lo)) * (H - T - B);
  const cw = (W - L - R) / n;
  const x = (i: number) => L + cw * i + cw / 2;
  // Paper P&L on its own axis, sharing the chart's height.
  // Its zero sits on the guessing line, so break-even means the same for both.
  const emax = Math.max(4, ...eq.map(Math.abs));
  const zero = y(100);
  const k = Math.min(zero - T, H - B - zero) / emax || 1;
  const ey = (e: number) => zero - e * k;
  // Grid: price levels every 10.
  const grid: string[] = [];
  for (let p = Math.ceil(lo / 10) * 10; p <= hi; p += 10) grid.push(`<line class="ds-grid" x1="${L}" x2="${W - R}" y1="${y(p)}" y2="${y(p)}" /><text class="ds-ax" x="${W - R + 6}" y="${y(p) + 4}">${p}</text>`);
  const candles = s.rows
    .map((r, i) => {
      const o = path[i], c = path[i + 1];
      const cls = r.pts === 1 ? 'up' : r.pts > 0 ? 'half' : 'down';
      const top = y(Math.max(o, c)), bot = y(Math.min(o, c));
      return `<g class="ds-c ${cls}" style="--i:${i}" data-ds="${i}" tabindex="0" role="button" aria-label="Card ${i + 1}: ${esc(r.name)}">
        <rect class="ds-hit" x="${L + cw * i}" y="${T}" width="${cw}" height="${H - T - B}" />
        <line x1="${x(i)}" x2="${x(i)}" y1="${y(highs[i])}" y2="${y(lows[i])}" />
        <rect class="ds-body" x="${x(i) - cw * 0.22}" y="${top}" width="${cw * 0.44}" height="${Math.max(2, bot - top)}" rx="1" />
      </g>`;
    })
    .join('');
  const line = (pts: number[], f: (v: number) => number, from = 0) => pts.map((v, i) => `${(i === 0 ? L + from : x(i - 1) + cw / 2).toFixed(1)},${f(v).toFixed(1)}`).join(' ');
  const best = s.best != null ? `<line class="ds-res" x1="${L}" x2="${W - R}" y1="${y(s.best)}" y2="${y(s.best)}" /><text class="ds-res-t" x="${L + 4}" y="${y(s.best) - 5}">your high ${f1(s.best)}</text>` : '';
  const ticks = s.rows.map((_, i) => (n <= 12 || i % 2 === 0 ? `<text class="ds-ax" x="${x(i)}" y="${H - 6}" text-anchor="middle">${i + 1}</text>` : '')).join('');
  const last = path[n];
  return `<div class="ds-chart">
    <span class="ds-corner tl"></span><span class="ds-corner tr"></span><span class="ds-corner bl"></span><span class="ds-corner br"></span>
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="$YOU across this session: ${f1(last)}, against guessing at 100">
      ${grid.join('')}
      <line class="ds-bench" x1="${L}" x2="${W - R}" y1="${y(100)}" y2="${y(100)}" />
      <text class="ds-bench-t" x="${W - R - 4}" y="${y(100) - 5}" text-anchor="end">guessing ${Math.round(s.guess * 100)}% · 100</text>
      ${best}
      ${sigPath ? `<polyline class="ds-sig" points="${line(sigPath, y)}" pathLength="1" /><text class="ds-sig-t" x="${W - R - 4}" y="${y(sigPath[n]) - 6}" text-anchor="end">signal alone</text>` : ''}
      <polyline class="ds-eq" points="${line(eq, ey)}" pathLength="1" />
      <text class="ds-eq-t" x="${W - R - 4}" y="${ey(eq[n]) + (eq[n] >= 0 ? -6 : 14)}" text-anchor="end">P&amp;L ${signed(eq[n])}%</text>
      ${candles}
      ${ticks}
      <g class="ds-last" style="--i:${n}"><line x1="${L}" x2="${W - R}" y1="${y(last)}" y2="${y(last)}" /><rect x="${W - R + 1}" y="${y(last) - 9}" width="${R - 2}" height="18" rx="3" /><text x="${W - R + R / 2}" y="${y(last) + 4}" text-anchor="middle">${f1(last)}</text></g>
      <line class="ds-cross" x1="0" x2="0" y1="${T}" y2="${H - B}" />
    </svg>
  </div>`;
}

/** Counts the score up, flashes a breakout, and opens a card's detail on tap. */
export function wireSession(root: HTMLElement, s: Session) {
  const el = root.querySelector<HTMLElement>('.ds');
  if (!el) return;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const count = el.querySelector<HTMLElement>('.ds-count')!;
  const to = Number(count.dataset.to);
  const dur = reduce ? 0 : s.rows.length * 110 + 300;
  const t0 = performance.now();
  const tick = (t: number) => {
    const k = dur ? Math.min(1, (t - t0) / dur) : 1;
    count.textContent = half(Math.round(to * k * 2) / 2);
    if (k < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  const path = pricePath(s);
  const close = path[s.rows.length];
  if (s.best != null && close > s.best) setTimeout(() => el.classList.add('breakout'), dur);
  const tip = el.querySelector<HTMLElement>('.ds-tip')!;
  const cross = el.querySelector<SVGLineElement>('.ds-cross')!;
  const show = (g: Element) => {
    const i = Number((g as HTMLElement).dataset.ds);
    const r = s.rows[i];
    const t = r.said === 1 ? r.move : r.said === -1 ? -r.move : 0;
    const mid = g.querySelector('line')!.getAttribute('x1')!;
    cross.setAttribute('x1', mid);
    cross.setAttribute('x2', mid);
    el.classList.add('crossing');
    el.querySelectorAll('.ds-c.on').forEach((x) => x.classList.remove('on'));
    g.classList.add('on');
    tip.innerHTML = `<b>#${i + 1} · ${esc(r.name)}</b> · you said <b>${r.said == null ? 'nothing' : WORD[r.said]}</b>; it went ${signed(r.move)}% in ${r.days} days. <span class="${r.pts === 1 ? 'up' : r.pts ? 'half' : 'down'}">${r.pts === 1 ? 'Right' : r.pts ? 'Half credit' : 'Missed'}</span> · trade ${r.said === 0 || r.said == null ? 'none (stayed out)' : `${signed(t)}%`} · $YOU ${f1(path[i])} → ${f1(path[i + 1])}`;
  };
  el.addEventListener('click', (e) => {
    const g = (e.target as Element).closest('.ds-c');
    if (g) show(g);
  });
  el.addEventListener('keydown', (e) => {
    const g = (e.target as Element).closest?.('.ds-c');
    if (g && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      show(g);
    }
  });
}

// ---------- Drills home ----------

export interface Level {
  label: string;
  sub: string;
  n: number;
  kind: 'learned' | 'box' | 'due' | 'new';
}

/** Your cards as an order book: learned at the top, review boxes below, then what's due at market. */
export function orderBookHTML(levels: Level[]) {
  // Scaled to your boxes; the unseen pile would dwarf them, so it just fills its row.
  const max = Math.max(1, ...levels.filter((l) => l.kind !== 'new').map((l) => l.n));
  return `<div class="ob" role="table" aria-label="Your cards by review box">
    <div class="ob-row ob-headrow" role="row"><span role="columnheader">Level</span><span role="columnheader">Depth</span><span role="columnheader">Cards</span></div>
    ${levels
      .map(
        (l, i) => `<div class="ob-row ${l.kind}" role="row" style="--i:${i}">
          <span class="ob-l" role="cell">${l.label}<small>${l.sub}</small></span>
          <span class="ob-d" role="cell"><i style="--w:${Math.min(100, (l.n / max) * 100)}%"></i></span>
          <span class="ob-n" role="cell">${l.n}</span>
        </div>`,
      )
      .join('')}
  </div>`;
}

export interface Tile {
  tag: string;
  name: string;
  plural: string;
  about: string;
  /** Answers so far, and points. */
  n: number;
  ok: number;
}

/**
 * Your patterns as a heatmap: each tile's size grows with how often you've answered it, and
 * its color is your score against guessing (green above, red below, gold near it). Patterns
 * with fewer than 5 answers stay as wireframes.
 */
export function heatmapHTML(tiles: Tile[], guess: number) {
  const sorted = [...tiles].sort((a, b) => b.n - a.n);
  const top = Math.max(1, sorted[0]?.n ?? 1);
  // Pack rows of 8 columns like a treemap: each tile wants 2-4 columns by how often you've
  // answered it, and the last tile in a row stretches to close any gap.
  const spans = sorted.map((t) => (t.n < 5 ? 2 : t.n >= top * 0.66 ? 4 : t.n >= top * 0.33 ? 3 : 2));
  let used = 0;
  for (let i = 0; i < spans.length; i++) {
    if (used + spans[i] > 8) {
      spans[i - 1] += 8 - used;
      used = 0;
    }
    used += spans[i];
  }
  if (spans.length) spans[spans.length - 1] += 8 - used;
  return `<div class="hm">${sorted
    .map((t, i) => {
      const enough = t.n >= 5;
      const pct = enough ? t.ok / t.n : null;
      const edge = pct == null ? 0 : pct - guess;
      const span = spans[i];
      const heat = pct == null ? 'thin' : edge >= 0.05 ? 'hot' : edge <= -0.05 ? 'cold' : 'even';
      const strength = Math.min(1, Math.abs(edge) / 0.35);
      return `<button class="hm-t ${heat}" style="--s:${span};--k:${strength.toFixed(2)};--i:${i}" data-dr="start" data-tag="${t.tag}" title="${esc(t.about)} Tap to drill only ${esc(t.plural)}.">
        <span class="hm-name">${esc(t.name)}</span>
        <span class="hm-pct">${pct != null ? `${Math.round(pct * 100)}%` : t.n ? `${t.n}/5` : 'new'}</span>
        <span class="hm-sub">${pct != null ? `${signed((pct - guess) * 100, 0)} vs guessing · ${half(t.ok)} of ${t.n}` : 'answers to go'}</span>
      </button>`;
    })
    .join('')}</div>`;
}
