/**
 * $YOU: everything you've done in Atlas, drawn as a stock. One daily candle per day you
 * practised; days off are "market closed" gaps, never invented moves.
 *
 * Every answer moves the price by weight × (your points − the baseline it had to beat), so a
 * right drill against a 39% baseline adds 0.61 and a miss takes 0.39 (a session report moves
 * 10× faster, since it covers only one session):
 * - Drills: your 1, ½ or 0 against the guessing rate measured on that deck.
 * - Game of the Day: each up-or-down call against a coin flip (50%); naming the company on
 *   the first guess against one-in-four (25%).
 * - Logbook: each graded call against 50%.
 * - Simulator and War Room rounds (weight 3): the round's skill score against your own rating
 *   going into it, so a round only moves you when you play better than you have been.
 * So guessing is flat at 100, and the price is the edge you've built. Within a day, the price
 * walks answer by answer: that walk's highest and lowest points are the candle's wicks.
 */
import { ColorType, CrosshairMode, createChart, LineStyle, type IChartApi, type SeriesMarker, type Time } from 'lightweight-charts';
import { loadIdeas } from './logbook';
import { loadProfile } from './profile';
import { loadWarProfile } from './warlearn';
import { xpBlock, xpIcon } from './explain';

export type Src = 'drills' | 'daily' | 'logbook' | 'sim' | 'war';

export interface Ev {
  at: number;
  src: Src;
  pts: number;
  base: number;
  w: number;
}

interface Day {
  day: string;
  o: number;
  h: number;
  l: number;
  c: number;
  n: number;
  by: Partial<Record<Src, { n: number; d: number }>>;
}

const UNIT = 1;
const SRC: Record<Src, { name: string; base: string }> = {
  drills: { name: 'Drills', base: 'vs guessing on the deck' },
  daily: { name: 'Game of the Day', base: 'vs a coin flip, and 1 in 4 for the name' },
  logbook: { name: 'Logbook', base: 'vs a coin flip' },
  sim: { name: 'Simulator', base: 'vs your rating going in' },
  war: { name: 'War Room', base: 'vs your rating going in' },
};

const read = <T>(key: string, fallback: T): T => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') ?? fallback;
  } catch {
    return fallback;
  }
};
const dayOf = (t: number) => new Date(t).toLocaleDateString('en-CA');
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

/** Rounds of a game, each scored against the moving-average rating you had going into it. */
function rounds(src: 'sim' | 'war', list: { at: string; scores: Record<string, number | null> }[]): Ev[] {
  const rating: Record<string, number> = {};
  return list.flatMap((r) => {
    const ids = Object.keys(r.scores).filter((k) => r.scores[k] != null);
    if (!ids.length) return [];
    const pts = mean(ids.map((k) => r.scores[k]! / 100));
    const base = mean(ids.map((k) => (rating[k] ?? 50) / 100));
    for (const k of ids) rating[k] = rating[k] == null ? r.scores[k]! : Math.round(rating[k] * 0.6 + r.scores[k]! * 0.4);
    return [{ at: Date.parse(r.at), src, pts, base, w: 3 }];
  });
}

/** Every graded answer you've given, oldest first. */
export function ledger(): Ev[] {
  const out: Ev[] = [];
  const dr = read<{ log?: { at: number; ok: boolean; half?: boolean }[]; long?: { at: number; call: number | boolean }[]; guess?: { short: number; long: number } }>('atlas.drills.v1', {});
  const g = dr.guess ?? { short: 0.39, long: 0.37 };
  for (const l of dr.log ?? []) out.push({ at: l.at, src: 'drills', pts: l.ok ? 1 : l.half ? 0.5 : 0, base: g.short, w: 1 });
  for (const l of dr.long ?? []) out.push({ at: l.at, src: 'drills', pts: +l.call, base: g.long, w: 1 });
  const daily = read<Record<string, { calls: { right: boolean }[]; guesses: string[]; done: boolean; at: string }>>('atlas.daily.v1', {});
  for (const r of Object.values(daily)) {
    const at = Date.parse(r.at);
    if (!Number.isFinite(at)) continue;
    for (const c of r.calls) out.push({ at, src: 'daily', pts: c.right ? 1 : 0, base: 0.5, w: 1 });
    if (r.done && r.guesses.length) out.push({ at: at + 1, src: 'daily', pts: r.guesses.length === 1 ? 1 : 0, base: 0.25, w: 1 });
  }
  for (const i of loadIdeas()) if (i.result) out.push({ at: Date.parse(`${i.result.exitDate}T21:00:00Z`), src: 'logbook', pts: i.result.right ? 1 : 0, base: 0.5, w: 1 });
  out.push(...rounds('sim', loadProfile().rounds as never), ...rounds('war', loadWarProfile().rounds as never));
  return out.filter((e) => Number.isFinite(e.at)).sort((a, b) => a.at - b.at);
}

/** Daily candles, with a gap entry for every day off between the first day and today. */
export function candles(evs: Ev[]): (Day | { day: string; gap: true })[] {
  if (!evs.length) return [];
  const byDay = new Map<string, Ev[]>();
  for (const e of evs) {
    const k = dayOf(e.at);
    byDay.set(k, [...(byDay.get(k) ?? []), e]);
  }
  const out: (Day | { day: string; gap: true })[] = [];
  let p = 100;
  const end = dayOf(Date.now());
  for (let d = new Date(`${dayOf(evs[0].at)}T12:00:00`); ; d.setDate(d.getDate() + 1)) {
    const k = dayOf(d.getTime());
    const list = byDay.get(k);
    if (!list) out.push({ day: k, gap: true });
    else {
      const o = p;
      let h = p, l = p;
      const by: Day['by'] = {};
      for (const e of list) {
        const dp = UNIT * e.w * (e.pts - e.base);
        p += dp;
        h = Math.max(h, p);
        l = Math.min(l, p);
        const b = (by[e.src] ??= { n: 0, d: 0 });
        b.n++;
        b.d += dp;
      }
      out.push({ day: k, o, h, l, c: p, n: list.length, by });
    }
    if (k >= end) break;
  }
  return out;
}

// ---------- The view ----------

const NOTE =
  '$YOU is everything you’ve practised in Atlas, drawn as a stock. Each day you play makes one candle; days off are market closed. Every answer moves the price by how much it beat what guessing would get: drills against the deck’s guessing rate, Game of the Day and Logbook calls against a coin flip, and Simulator and War Room rounds against your own rating going in, so those only lift you when you improve. Guessing stays flat at 100, so the price is the edge you’ve built. The wicks are the highest and lowest points your answers reached that day; the bars underneath are how many answers you gave.';

const f1 = (x: number) => x.toFixed(1);
const signed = (x: number, d = 1) => `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(d)}`;
const css = (v: string) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
function rgba(hex: string, a: number) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.replace(/./g, '$&$&') : h, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}
const nice = (day: string, opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', year: 'numeric' }) => new Date(`${day}T12:00:00`).toLocaleDateString('en-US', opts);

let chart: IChartApi | null = null;

/** Puts $YOU at the top of a page. Call again to redraw; it cleans up the last chart. */
export function mountYou(host: HTMLElement, evs: Ev[] = ledger()) {
  chart?.remove();
  chart = null;
  const all = candles(evs);
  const days = all.filter((d): d is Day => !('gap' in d));
  if (!days.length) {
    host.innerHTML = `<section class="you you-empty">
      <div class="you-quote"><span class="you-tk">$YOU</span><span class="you-px">100.0</span><span class="you-ch muted">pre-market</span></div>
      <p class="muted">Your first graded answer anywhere in Atlas opens the market: a drill, a Game of the Day call, a Logbook call, or a round.</p>
    </section>`;
    return;
  }
  const last = days[days.length - 1];
  const close = last.c;
  const ago = (n: number) => {
    const cut = dayOf(Date.now() - n * 864e5);
    return [...days].reverse().find((d) => d.day <= cut)?.c ?? 100;
  };
  const chg = (from: number) => ({ abs: close - from, pct: ((close - from) / from) * 100 });
  const yearAgo = dayOf(Date.now() - 365 * 864e5);
  const year = days.filter((d) => d.day > yearAgo);
  const ath = days.reduce((b, d) => (d.c > b.c ? d : b), days[0]);
  const hi52 = Math.max(...year.map((d) => d.h)), lo52 = Math.min(...year.map((d) => d.l));
  const totals: Partial<Record<Src, { n: number; d: number }>> = {};
  for (const d of days)
    for (const [s, v] of Object.entries(d.by) as [Src, { n: number; d: number }][]) {
      const t = (totals[s] ??= { n: 0, d: 0 });
      t.n += v.n;
      t.d += v.d;
    }
  const attr = (Object.entries(totals) as [Src, { n: number; d: number }][]).sort((a, b) => Math.abs(b[1].d) - Math.abs(a[1].d));
  const amax = Math.max(1, ...attr.map(([, v]) => Math.abs(v.d)));
  const today = chg(days.length > 1 && last.day === dayOf(Date.now()) ? last.o : close);
  const isToday = last.day === dayOf(Date.now());
  const periods: [string, number][] = [['1W', 7], ['1M', 30], ['3M', 91], ['1Y', 365]];
  host.innerHTML = `<section class="you">
    <header class="you-head">
      <div>
        <p class="dr-k">Your progress as a stock ${xpIcon('you', NOTE)}</p>
        <div class="you-quote">
          <span class="you-tk">$YOU</span>
          <span class="you-px ${close >= 100 ? 'up' : 'down'}">${f1(close)}</span>
          <span class="you-ch ${today.abs >= 0 ? 'up' : 'down'}">${isToday ? `${signed(today.abs)} (${signed(today.pct, 2)}%) today` : `closed · last traded ${nice(last.day, { month: 'short', day: 'numeric' })}`}</span>
        </div>
      </div>
      <dl class="you-stats">
        <div><dt>All-time high</dt><dd>${f1(ath.c)} <small>${nice(ath.day, { month: 'short', day: 'numeric' })}</small></dd></div>
        <div><dt>52-week range</dt><dd>${f1(lo52)} – ${f1(hi52)}</dd></div>
        <div><dt>Days traded</dt><dd>${days.length} <small>of ${all.length}</small></dd></div>
        <div><dt>Answers</dt><dd>${days.reduce((a, d) => a + d.n, 0).toLocaleString('en-US')}</dd></div>
      </dl>
    </header>
    ${xpBlock('you', NOTE)}
    <div class="you-perf">${periods
      .map(([k, n]) => {
        const c = chg(ago(n));
        return `<button class="you-per" data-you-range="${n}"><span>${k}</span><b class="${c.pct >= 0 ? 'up' : 'down'}">${signed(c.pct)}%</b></button>`;
      })
      .join('')}<button class="you-per on" data-you-range="all"><span>All</span><b class="${close >= 100 ? 'up' : 'down'}">${signed(close - 100)}%</b></button></div>
    <div class="you-chart"><span class="ds-corner tl"></span><span class="ds-corner tr"></span><span class="ds-corner bl"></span><span class="ds-corner br"></span><div class="you-plot"></div></div>
    <p class="you-day" aria-live="polite">Tap a day to see what moved it.</p>
    <div class="you-attr">
      <p class="dr-k">What moved $YOU</p>
      ${attr
        .map(
          ([s, v], i) => `<div class="you-attr-row" style="--i:${i}">
            <span class="you-attr-name">${SRC[s].name}<small>${v.n} ${s === 'sim' || s === 'war' ? (v.n === 1 ? 'round' : 'rounds') : v.n === 1 ? 'answer' : 'answers'} · ${SRC[s].base}</small></span>
            <span class="you-attr-bar"><i class="${v.d >= 0 ? 'up' : 'down'}" style="--w:${(Math.abs(v.d) / amax) * 50}%"></i></span>
            <b class="${v.d >= 0 ? 'up' : 'down'}">${signed(v.d)}</b>
          </div>`,
        )
        .join('')}
    </div>
  </section>`;

  const plot = host.querySelector<HTMLElement>('.you-plot')!;
  const up = css('--up'), down = css('--down'), gold = css('--gold');
  chart = createChart(plot, {
    autoSize: true,
    layout: { background: { type: ColorType.Solid, color: 'transparent' }, textColor: css('--ink-2'), fontFamily: "'IBM Plex Mono', ui-monospace, monospace", fontSize: 11, attributionLogo: false },
    grid: { vertLines: { visible: false }, horzLines: { color: css('--grid') } },
    rightPriceScale: { borderColor: css('--rule'), scaleMargins: { top: 0.1, bottom: 0.24 } },
    timeScale: { borderColor: css("--rule"), rightOffset: 6, fixLeftEdge: true, minBarSpacing: 2 },
    crosshair: { mode: CrosshairMode.Normal },
    handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
    handleScale: { mouseWheel: true, pinch: true },
    localization: { priceFormatter: (p: number) => p.toFixed(1) },
  });
  const cs = chart.addCandlestickSeries({ upColor: up, downColor: down, borderUpColor: up, borderDownColor: down, wickUpColor: up, wickDownColor: down, priceLineColor: gold });
  cs.setData(all.map((d) => ('gap' in d ? { time: d.day as Time } : { time: d.day as Time, open: d.o, high: d.h, low: d.l, close: d.c })));
  cs.createPriceLine({ price: 100, color: css('--ink-3'), lineStyle: LineStyle.Dashed, lineWidth: 1, axisLabelVisible: true, title: 'guessing' });
  if (ath.c > 100) cs.createPriceLine({ price: ath.c, color: gold, lineStyle: LineStyle.Dotted, lineWidth: 1, axisLabelVisible: false, title: 'high' });
  const marks: SeriesMarker<Time>[] = [{ time: ath.day as Time, position: 'aboveBar', color: gold, shape: 'arrowDown', text: 'ATH' }];
  cs.setMarkers(marks);
  const vol = chart.addHistogramSeries({ priceScaleId: 'vol', priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false });
  chart.priceScale('vol').applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
  vol.setData(all.map((d) => ('gap' in d ? { time: d.day as Time } : { time: d.day as Time, value: d.n, color: rgba(d.c >= d.o ? up : down, 0.35) })));
  const range = (n: number | 'all') => {
    if (!chart) return;
    if (n === 'all') return chart.timeScale().fitContent();
    chart.timeScale().setVisibleRange({ from: dayOf(Date.now() - n * 864e5) as Time, to: all[all.length - 1].day as Time });
  };
  range(all.length > 120 ? 365 : 'all');
  if (all.length > 120) host.querySelectorAll('.you-per').forEach((b) => b.classList.toggle('on', (b as HTMLElement).dataset.youRange === '365'));
  host.querySelector('.you-perf')!.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLElement>('[data-you-range]');
    if (!b) return;
    host.querySelectorAll('.you-per').forEach((x) => x.classList.toggle('on', x === b));
    range(b.dataset.youRange === 'all' ? 'all' : Number(b.dataset.youRange));
  });
  const info = host.querySelector<HTMLElement>('.you-day')!;
  const byDay = new Map(days.map((d) => [d.day, d]));
  chart.subscribeClick((p) => {
    const d = p.time ? byDay.get(p.time as string) : undefined;
    if (!p.time) return;
    if (!d) {
      info.innerHTML = `<b>${nice(p.time as string, { weekday: 'short', month: 'short', day: 'numeric' })}</b> · market closed`;
      return;
    }
    const parts = (Object.entries(d.by) as [Src, { n: number; d: number }][]).map(([s, v]) => `${SRC[s].name} <b class="${v.d >= 0 ? 'up' : 'down'}">${signed(v.d)}</b> <small>(${v.n})</small>`);
    info.innerHTML = `<b>${nice(d.day, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}</b> · O ${f1(d.o)} H ${f1(d.h)} L ${f1(d.l)} C <b class="${d.c >= d.o ? 'up' : 'down'}">${f1(d.c)}</b> · ${d.n} answers · ${parts.join(' · ')}`;
  });
}

/** Stops the chart when leaving the page. */
export function unmountYou() {
  chart?.remove();
  chart = null;
}

/**
 * Dev only (?demo-you): a made-up year of practice, so the chart can be tested before a
 * real year exists. Never saved: it is passed straight to mountYou.
 */
export function demoYear(): Ev[] {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const out: Ev[] = [];
  const start = Date.now() - 330 * 864e5;
  for (let d = 0; d <= 330; d++) {
    if (rnd() < 0.38) continue;
    const skill = 0.36 + 0.3 * (d / 330) + (rnd() - 0.5) * 0.25;
    const n = 2 + Math.floor(rnd() * 22);
    for (let k = 0; k < n; k++) {
      const src: Src = (['drills', 'drills', 'drills', 'daily', 'logbook', 'sim'] as Src[])[Math.floor(rnd() * 6)];
      const base = src === 'drills' ? 0.39 : 0.5;
      const pts = src === 'sim' ? Math.min(1, Math.max(0, skill + (rnd() - 0.5) * 0.3)) : rnd() < skill ? 1 : rnd() < 0.1 ? 0.5 : 0;
      out.push({ at: start + d * 864e5 + 9 * 36e5 + k * 6e5, src, pts, base: src === 'sim' ? 0.5 : base, w: src === 'sim' ? 3 : 1 });
    }
  }
  return out;
}
