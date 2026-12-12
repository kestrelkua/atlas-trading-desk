/**
 * $YOU: everything you've practised in Atlas, drawn as a stock you can dive into.
 *
 * It's built like an index, in four levels (the same 4° to 1° as the Chart Room's protein):
 *   4°  $YOU, the whole index
 *   3°  sectors: Drills, Game of the Day, Logbook, Simulator, War Room
 *   2°  holdings: each pattern, lens, kind of call, or skill ($SQZ, $MACD, $RISK…)
 *   1°  trades: the answers themselves
 * Every level has its own price, built the same way from only its own answers.
 *
 * Every answer moves a price by weight × (your points − the baseline it had to beat):
 * - Drills: your 1, ½ or 0 against the guessing rate measured on that deck.
 * - Game of the Day: each up-or-down call against a coin flip (50%); naming the company on
 *   the first guess against one-in-four (25%).
 * - Logbook: each graded call against 50%.
 * - Simulator and War Room: each skill's score in a round against your own rating for that
 *   skill going in (a round weighs 3 in all), so rounds only lift you when you improve.
 * Guessing stays flat at 100, so the price is the edge you've built. One candle per day the
 * ticker traded; days it didn't trade are skipped, like weekends on a real chart. Within a
 * day the price walks answer by answer: that walk's highest and lowest points are the wicks.
 */
import { ColorType, CrosshairMode, createChart, LineStyle, type IChartApi, type Time } from 'lightweight-charts';
import { loadIdeas } from './logbook';
import { loadProfile } from './profile';
import { loadWarProfile } from './warlearn';
import { xpBlock, xpIcon } from './explain';

export interface Ev {
  at: number;
  /** Sector key, then holding key, e.g. ['drills', 'squeeze']. */
  path: [string, string];
  pts: number;
  base: number;
  w: number;
}

interface Node {
  key: string;
  tk: string;
  name: string;
  about?: string;
}

// Sector key → its ticker, and its holdings in order.
const SECTORS: (Node & { kids: Node[] })[] = [
  {
    key: 'drills',
    tk: 'DRL',
    name: 'Drills',
    about: 'vs guessing on the deck',
    kids: [
      { key: 'breakout', tk: 'BRKO', name: 'Breakouts' },
      { key: 'breakdown', tk: 'BRKD', name: 'Breakdowns' },
      { key: 'squeeze', tk: 'SQZ', name: 'Squeezes' },
      { key: 'gap', tk: 'GAP', name: 'Gaps' },
      { key: 'bounce', tk: 'BNCE', name: 'Bounces' },
      { key: 'pullback', tk: 'PULL', name: 'Pullbacks' },
      { key: 'uptrend', tk: 'UPTR', name: 'Uptrends' },
      { key: 'downtrend', tk: 'DNTR', name: 'Downtrends' },
      { key: 'range', tk: 'RNGE', name: 'Ranges' },
      { key: 'candles', tk: 'CNDL', name: 'Candles lens' },
      { key: 'sma', tk: 'SMA', name: 'Moving averages lens' },
      { key: 'bb', tk: 'BOLL', name: 'Bollinger lens' },
      { key: 'macd', tk: 'MACD', name: 'MACD lens' },
    ],
  },
  {
    key: 'daily',
    tk: 'GOTD',
    name: 'Game of the Day',
    about: 'vs a coin flip, and 1 in 4 for the name',
    kids: [
      { key: 'calls', tk: 'CALL', name: 'Up-or-down calls' },
      { key: 'name', tk: 'NAME', name: 'Naming the company' },
    ],
  },
  {
    key: 'logbook',
    tk: 'LOGB',
    name: 'Logbook',
    about: 'vs a coin flip',
    kids: [
      { key: 'up', tk: 'BULL', name: 'Calls up' },
      { key: 'down', tk: 'BEAR', name: 'Calls down' },
    ],
  },
  {
    key: 'sim',
    tk: 'SIM',
    name: 'Simulator',
    about: 'vs your rating going in',
    kids: [
      { key: 'trend', tk: 'TRND', name: 'Trend Reading' },
      { key: 'setup', tk: 'SETP', name: 'Setup Accuracy' },
      { key: 'timing', tk: 'TIME', name: 'Entry Timing' },
      { key: 'risk', tk: 'RISK', name: 'Risk Control' },
      { key: 'patience', tk: 'PATN', name: 'Patience' },
      { key: 'news', tk: 'NEWS', name: 'News Judgment' },
    ],
  },
  {
    key: 'war',
    tk: 'WAR',
    name: 'War Room',
    about: 'vs your rating going in',
    kids: [
      { key: 'bigpicture', tk: 'BIGP', name: 'Big Picture' },
      { key: 'rotation', tk: 'ROTN', name: 'Rotation' },
      { key: 'hedging', tk: 'HEDG', name: 'Hedging' },
      { key: 'dispatch', tk: 'DSPT', name: 'Dispatch Judgment' },
      { key: 'discipline', tk: 'DSCP', name: 'Discipline' },
    ],
  },
];
/** Each holding's ticker by sector, for links into $YOU from elsewhere. */
export const YOU_TK: Record<string, Record<string, string>> = Object.fromEntries(SECTORS.map((s) => [s.key, Object.fromEntries(s.kids.map((k) => [k.key, k.tk]))]));
const ROOT: Node = { key: '', tk: 'YOU', name: 'Everything you’ve practised' };
const LEVEL = ['4° Index', '3° Sector', '2° Holding'];
/** The radar measures each holding on its latest RADAR_N answers, and only once it has RADAR_MIN. */
const RADAR_N = 40;
const RADAR_MIN = 20;

const read = <T>(key: string, fallback: T): T => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') ?? fallback;
  } catch {
    return fallback;
  }
};
const dayOf = (t: number) => new Date(t).toLocaleDateString('en-CA');
const scored = (sector: string) => sector === 'sim' || sector === 'war';

/** Each skill of a round, scored against the moving-average rating you had for it going in. */
function rounds(src: 'sim' | 'war', list: { at: string; scores: Record<string, number | null> }[]): Ev[] {
  const rating: Record<string, number> = {};
  return list.flatMap((r) => {
    const ids = Object.keys(r.scores).filter((k) => r.scores[k] != null);
    const at = Date.parse(r.at);
    return ids.map((k, i) => {
      const s = r.scores[k]!;
      const base = (rating[k] ?? 50) / 100;
      rating[k] = rating[k] == null ? s : Math.round(rating[k] * 0.6 + s * 0.4);
      return { at: at + i, path: [src, k] as [string, string], pts: s / 100, base, w: 3 / ids.length };
    });
  });
}

/** Every graded answer you've given, oldest first. */
export function ledger(): Ev[] {
  const out: Ev[] = [];
  const dr = read<{ log?: { at: number; tag: string; ok: boolean; half?: boolean }[]; long?: { at: number; lens: string; call: number | boolean }[]; guess?: { short: number; long: number } }>('atlas.drills.v1', {});
  const g = dr.guess ?? { short: 0.39, long: 0.37 };
  for (const l of dr.log ?? []) out.push({ at: l.at, path: ['drills', l.tag], pts: l.ok ? 1 : l.half ? 0.5 : 0, base: g.short, w: 1 });
  for (const l of dr.long ?? []) out.push({ at: l.at, path: ['drills', l.lens], pts: +l.call, base: g.long, w: 1 });
  const daily = read<Record<string, { calls: { right: boolean }[]; guesses: string[]; done: boolean; at: string }>>('atlas.daily.v1', {});
  for (const r of Object.values(daily)) {
    const at = Date.parse(r.at);
    if (!Number.isFinite(at)) continue;
    r.calls.forEach((c, i) => out.push({ at: at + i, path: ['daily', 'calls'], pts: c.right ? 1 : 0, base: 0.5, w: 1 }));
    if (r.done && r.guesses.length) out.push({ at: at + 5, path: ['daily', 'name'], pts: r.guesses.length === 1 ? 1 : 0, base: 0.25, w: 1 });
  }
  for (const i of loadIdeas()) if (i.result) out.push({ at: Date.parse(`${i.result.exitDate}T21:00:00Z`), path: ['logbook', i.dir > 0 ? 'up' : 'down'], pts: i.result.right ? 1 : 0, base: 0.5, w: 1 });
  out.push(...rounds('sim', loadProfile().rounds as never), ...rounds('war', loadWarProfile().rounds as never));
  return out.filter((e) => Number.isFinite(e.at)).sort((a, b) => a.at - b.at);
}

interface Day {
  day: string;
  o: number;
  h: number;
  l: number;
  c: number;
  n: number;
}

/** One ticker's daily candles from its own answers: only days it traded, so no gaps. */
function series(evs: Ev[]): Day[] {
  const out: Day[] = [];
  let p = 100;
  for (const e of evs) {
    const day = dayOf(e.at);
    let d = out[out.length - 1];
    if (!d || d.day !== day) out.push((d = { day, o: p, h: p, l: p, c: p, n: 0 }));
    p += e.w * (e.pts - e.base);
    d.c = p;
    d.h = Math.max(d.h, p);
    d.l = Math.min(d.l, p);
    d.n++;
  }
  return out;
}

// ---------- The view ----------

const NOTE =
  '$YOU is everything you’ve practised in Atlas, drawn as a stock. Each day you play makes one candle. Every answer moves the price by how much it beat what guessing would get: drills against the deck’s guessing rate, Game of the Day and Logbook calls against a coin flip, and Simulator and War Room skills against your own rating going in, so those only lift you when you improve. Guessing stays flat at 100, so the price is the edge you’ve built. Like an index, it’s made of sectors and holdings, each with its own price: tap a tile to dive in, down to the answers themselves.';
const PACE =
  'The dashed line is the level above’s pace: where this ticker would be if each of its answers had earned that level’s average edge. Candles above it mean this is one of your strengths there; below it, one that holds the rest back. Raw prices wouldn’t compare: a holding with 100 answers can never move as far as a sector with 2,000.';
const RADAR =
  'Your current form in every holding at once. Each spoke is one holding; the further out its point, the more you beat guessing on your latest 40 answers there (for Simulator and War Room skills, the more your score beat 50). The dashed ring is guessing: points inside it are worse than a coin flip. The faint shape is where you stood 90 days ago, so growth shows as the shape pushing out. A holding needs 20 answers before it gets a point. Tap one to dive in.';

const f1 = (x: number) => x.toFixed(1);
const signed = (x: number, d = 1) => `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(d)}`;
const css = (v: string) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const nice = (day: string, opts: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', year: 'numeric' }) => new Date(`${day}T12:00:00`).toLocaleDateString('en-US', opts);
function rgba(hex: string, a: number) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.replace(/./g, '$&$&') : h, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

const PERIODS: [string, number | null][] = [['1W', 7], ['1M', 30], ['3M', 91], ['1Y', 365], ['All', null]];

class YouView {
  private chart: IChartApi | null = null;
  /** [] = $YOU, [sector], [sector, holding]. */
  private at: string[] = [];
  private period: number | null;

  constructor(
    private host: HTMLElement,
    private evs: Ev[],
    start: string[] = [],
  ) {
    this.at = start.filter((k, i) => (i === 0 ? SECTORS.some((s) => s.key === k) : true)).slice(0, 2);
    this.period = evs.length && Date.now() - evs[0].at > 120 * 864e5 ? 365 : null;
    host.onclick = (e) => this.onClick(e);
    this.render();
  }

  private node(path: string[]): Node {
    if (!path.length) return ROOT;
    const s = SECTORS.find((x) => x.key === path[0])!;
    return path.length === 1 ? s : (s.kids.find((k) => k.key === path[1]) ?? { key: path[1], tk: path[1].toUpperCase().slice(0, 4), name: path[1] });
  }

  /** Answers and candles per ticker never change while the page is open, so each is built once. */
  private memo = new Map<string, { evs: Ev[]; days: Day[] }>();
  private get(path: string[]) {
    const key = path.join('/');
    let m = this.memo.get(key);
    if (!m) {
      const evs = this.evs.filter((e) => path.every((k, i) => e.path[i] === k));
      this.memo.set(key, (m = { evs, days: series(evs) }));
    }
    return m;
  }

  private evsOf(path: string[]) {
    return this.get(path).evs;
  }


  /** Children of a node that have traded, with their return over the chosen period. */
  private kids(path: string[]) {
    const list = path.length === 0 ? SECTORS : path.length === 1 ? SECTORS.find((s) => s.key === path[0])!.kids : [];
    const since = this.period ? Date.now() - this.period * 864e5 : 0;
    return list
      .map((k) => {
        const { evs, days: d } = this.get([...path, k.key]);
        const before = [...d].reverse().find((x) => Date.parse(`${x.day}T23:59:59`) < since);
        const from = before?.c ?? 100;
        const close = d.length ? d[d.length - 1].c : 100;
        const recent = evs.filter((e) => e.at >= since);
        const avg = (f: (e: Ev) => number) => (recent.length ? recent.reduce((a, e) => a + f(e), 0) / recent.length : null);
        return { ...k, n: evs.length, close, ret: ((close - from) / from) * 100, hit: avg((e) => e.pts), base: avg((e) => e.base) };
      })
      .filter((k) => k.n > 0)
      .sort((a, b) => b.n - a.n);
  }

  render() {
    const path = this.at;
    if (!this.evs.length) {
      this.host.innerHTML = `<section class="you you-empty">
        <div class="you-quote"><span class="you-tk">$YOU</span><span class="you-px">100.0</span><span class="you-ch muted">pre-market</span></div>
        <p class="muted">Your first graded answer anywhere in Atlas opens the market: a drill, a Game of the Day call, a Logbook call, or a round.</p>
      </section>`;
      return;
    }
    const node = this.node(path);
    const { evs, days } = this.get(path);
    const last = days[days.length - 1];
    const close = last.c;
    const since = this.period ? dayOf(Date.now() - this.period * 864e5) : null;
    const start = since ? ([...days].reverse().find((d) => d.day < since)?.c ?? 100) : 100;
    const ret = { abs: close - start, pct: ((close - start) / start) * 100 };
    const ath = days.reduce((b, d) => (d.c > b.c ? d : b), days[0]);
    // Everything but the all-time high follows the period buttons, like the tiles below.
    const inP = since ? evs.filter((e) => dayOf(e.at) >= since) : evs;
    const daysP = since ? days.filter((d) => d.day >= since).length : days.length;
    const hit = inP.length ? inP.reduce((a, e) => a + e.pts, 0) / inP.length : null;
    const base = inP.length ? inP.reduce((a, e) => a + e.base, 0) / inP.length : null;
    const per = this.period ? PERIODS.find((p) => p[1] === this.period)![0] : 'all time';
    const kids = this.kids(path);
    const crumbs = [ROOT, ...path.map((_, i) => this.node(path.slice(0, i + 1)))];
    const leaf = path.length === 2;
    const ktot = kids.reduce((a, k) => a + k.n, 0) || 1;
    const skills = scored(path[0] ?? '');
    this.host.innerHTML = `<section class="you" data-depth="${path.length}">
      <nav class="you-crumbs" aria-label="Where you are in $YOU">${crumbs
        .map((c, i) => (i < crumbs.length - 1 ? `<button data-you-up="${i}">$${c.tk}</button><span aria-hidden="true">›</span>` : `<b>$${c.tk}</b>`))
        .join('')}<span class="you-level">${LEVEL[path.length]}</span></nav>
      <header class="you-head">
        <div>
          <p class="dr-k">${path.length ? node.name : `Your progress as a stock ${xpIcon('you', NOTE)}`}</p>
          <div class="you-quote">
            <span class="you-tk">$${node.tk}</span>
            <span class="you-px ${close >= 100 ? 'up' : 'down'}">${f1(close)}</span>
            <span class="you-ch ${ret.abs >= 0 ? 'up' : 'down'}">${signed(ret.abs)} (${signed(ret.pct, 2)}%) ${this.period ? PERIODS.find((p) => p[1] === this.period)![0] : 'all time'}</span>
          </div>
          <p class="you-sub">${last.day === dayOf(Date.now()) ? 'Traded today' : `Last traded ${nice(last.day, { month: 'short', day: 'numeric' })}`}${path.length ? ` · ${(this.node(path.slice(0, 1)) as Node).about}` : ''}</p>
          ${leaf ? this.practise(path) : ''}
        </div>
        <dl class="you-stats">
          <div><dt>All-time high</dt><dd>${f1(ath.c)} <small>${nice(ath.day, { month: 'short', day: 'numeric' })}</small></dd></div>
          <div><dt>${skills ? 'Avg score' : 'Hit rate'} · ${per}</dt><dd>${hit == null ? '<span class="muted">no answers</span>' : `${Math.round(hit * 100)}${skills ? '' : '%'} <small>vs ${Math.round(base! * 100)}${skills ? ' rating' : '%'}</small>`}</dd></div>
          <div><dt>Days traded · ${per}</dt><dd>${daysP}</dd></div>
          <div><dt>${leaf ? (skills ? 'Rounds' : 'Answers') : path.length ? 'Holdings' : 'Sectors'}</dt><dd>${leaf ? evs.length.toLocaleString('en-US') : `${kids.length} <small>${evs.length.toLocaleString('en-US')} answers</small>`}</dd></div>
        </dl>
      </header>
      ${path.length ? '' : xpBlock('you', NOTE)}
      <div class="you-perf">${PERIODS.map(([k, n]) => `<button class="you-per${n === this.period ? ' on' : ''}" data-you-range="${n ?? 'all'}">${k}</button>`).join('')}${path.length ? `<span class="you-vs"><i></i>$${crumbs[crumbs.length - 2].tk}’s pace ${xpIcon('you-pace', PACE)}</span>` : ''}</div>
      ${path.length ? xpBlock('you-pace', PACE) : ''}
      <div class="you-chart"><span class="ds-corner tl"></span><span class="ds-corner tr"></span><span class="ds-corner bl"></span><span class="ds-corner br"></span><div class="you-plot"></div></div>
      <p class="you-day" aria-live="polite">Tap a day to see what moved it.</p>
      ${path.length < 2 ? this.radar(path) : ''}
      ${
        leaf
          ? this.tradeLog(evs)
          : `<div class="you-map-head"><p class="dr-k">${path.length ? '2° Holdings' : '3° Sectors'} · tap one to dive in</p><p class="you-legend"><span class="up">green beat guessing</span> · <span class="down">red trailed it</span> · size is answers</p></div>
      <div class="you-map">${kids
        .map(
          (k, i) => `<button class="you-tile ${k.ret > 0.05 ? 'up' : k.ret < -0.05 ? 'down' : 'flat'}" data-you-go="${k.key}" data-g="${k.n / ktot > 0.35 ? 3 : k.n / ktot > 0.12 ? 2 : 1}" style="--k:${Math.min(1, Math.abs(k.ret) / 15).toFixed(2)};--i:${i}">
            <span class="you-tile-tk">$${k.tk}</span>
            <span class="you-tile-name">${k.name}</span>
            <span class="you-tile-px">${f1(k.close)} <b>${signed(k.ret)}%</b></span>
            <span class="you-tile-sub">${k.hit != null ? `${Math.round(k.hit * 100)}${scored(path[0] ?? k.key) ? '' : '%'} vs ${Math.round(k.base! * 100)}${scored(path[0] ?? k.key) ? '' : '%'} · ` : ''}${k.n} ${scored(path[0] ?? k.key) ? (k.n === 1 ? 'score' : 'scores') : k.n === 1 ? 'answer' : 'answers'}</span>
          </button>`,
        )
        .join('')}</div>`
      }
    </section>`;
    this.draw(days, path.length ? this.pace(evs, this.evsOf(path.slice(0, -1))) : null);
  }

  /**
   * Skill shape: one spoke per holding, the point's distance is your edge over its baseline
   * on your latest answers there (hit rate minus guessing; for Simulator and War Room skills,
   * average score minus 50). Only holdings with enough answers get a point. The faint shape
   * is the same measure as it stood 90 days ago.
   */
  private radar(path: string[]) {
    const N = RADAR_N, MIN = RADAR_MIN;
    const spokes = (path.length ? SECTORS.filter((x) => x.key === path[0]) : SECTORS).flatMap((sec) =>
      sec.kids.map((k) => {
        const evs = this.evsOf([sec.key, k.key]);
        const edge = (l: Ev[]) => l.reduce((a, e) => a + e.pts - (scored(sec.key) ? 0.5 : e.base), 0) / l.length;
        const cur = evs.slice(-N);
        const old = evs.filter((e) => e.at < Date.now() - 90 * 864e5).slice(-N);
        return { sec, k, n: evs.length, cur: cur.length >= MIN ? edge(cur) : null, old: old.length >= MIN ? edge(old) : null };
      }),
    ).filter((x) => x.n > 0);
    const ready = spokes.filter((x) => x.cur != null);
    if (ready.length < 3) {
      return `<div class="you-radar you-radar-wait"><p class="dr-k">Skill shape</p><p class="muted">The radar draws once at least 3 ${path.length ? 'holdings here' : 'holdings'} have ${MIN} answers each, so every point is measured, not guessed. ${ready.length ? `${ready.length} ${ready.length === 1 ? 'has' : 'have'} that now.` : 'None have that yet.'}${spokes.length ? ` Closest: ${spokes.filter((x) => x.cur == null).sort((a, b) => b.n - a.n).slice(0, 3).map((x) => `$${x.k.tk} ${x.n}/${MIN}`).join(', ')}.` : ''}</p></div>`;
    }
    const R = 120, LO = -0.25, HI = 0.5;
    const r = (e: number) => (R * (Math.min(HI, Math.max(LO, e)) - LO)) / (HI - LO);
    const ang = (i: number) => (i / spokes.length) * 2 * Math.PI - Math.PI / 2;
    const xy = (i: number, rad: number) => [Math.cos(ang(i)) * rad, Math.sin(ang(i)) * rad].map((v) => v.toFixed(1)).join(',');
    const poly = (key: 'cur' | 'old') => spokes.map((x, i) => (x[key] != null ? xy(i, r(x[key]!)) : null)).filter(Boolean).join(' ');
    const rings = [-0.25, 0, 0.25, 0.5].map((e) => `<circle r="${Math.max(r(e), 0.5).toFixed(1)}" class="${e === 0 ? 'g' : ''}"/>`).join('');
    const ghost = spokes.filter((x) => x.old != null && x.cur != null).length >= 3 ? poly('old') : '';
    const pct = (e: number) => `${e >= 0 ? '+' : '−'}${Math.round(Math.abs(e) * 100)}`;
    const best = [...ready].sort((a, b) => b.cur! - a.cur!);
    const grew = ready.filter((x) => x.old != null).sort((a, b) => b.cur! - b.old! - (a.cur! - a.old!));
    const chip = (x: (typeof ready)[0], v: string) => `<button class="you-rchip" data-you-path="${x.sec.key}/${x.k.key}"><b>$${x.k.tk}</b> ${x.k.name} <span class="${v.startsWith('−') ? 'down' : 'up'}">${v}</span></button>`;
    return `<div class="you-radar">
      <div class="you-radar-plot">
        <p class="dr-k">Skill shape · current form, latest ${N} answers per holding ${xpIcon('you-radar', RADAR)}</p>
        ${xpBlock('you-radar', RADAR)}
        <svg class="${path.length ? '' : 'dense'}" viewBox="-190 -170 380 340" role="img" aria-label="Radar of your edge over guessing in each holding">
          <g class="you-r-grid">${rings}${spokes.map((x, i) => `<line x2="${xy(i, R).split(',')[0]}" y2="${xy(i, R).split(',')[1]}" class="${x.cur == null ? 'thin' : ''}"/>`).join('')}</g>
          <text class="you-r-ring" x="3" y="${(-r(0) - 3).toFixed(1)}">guessing</text>
          <text class="you-r-ring" x="3" y="${(-r(0.5) - 3).toFixed(1)}">+50</text>
          ${path.length ? '' : this.arcs(spokes.map((x) => x.sec), R + 6)}
          <g class="you-r-sweep"><line y2="${-R}"/></g>
          ${ghost ? `<polygon class="you-r-ghost" points="${ghost}"/>` : ''}
          <polygon class="you-r-shape" points="${poly('cur')}"/>
          ${spokes
            .map((x, i) => {
              const [lx, ly] = xy(i, R + 16).split(',').map(Number);
              const anchor = Math.abs(lx) < 8 ? 'middle' : lx > 0 ? 'start' : 'end';
              const dot = x.cur != null ? `<circle class="you-r-dot ${x.cur >= 0 ? 'up' : 'down'}" cx="${xy(i, r(x.cur)).split(',')[0]}" cy="${xy(i, r(x.cur)).split(',')[1]}" r="3.5"/>` : '';
              const tip = x.cur != null ? `${x.k.name}: ${pct(x.cur)} points over ${scored(x.sec.key) ? 'a 50 score' : 'guessing'} on your last ${Math.min(N, x.n)}${x.old != null ? `, was ${pct(x.old)} 90 days ago` : ''}` : `${x.k.name}: ${x.n} of ${MIN} answers needed`;
              return `<g class="you-r-spoke${x.cur == null ? ' wait' : ''}" data-you-path="${x.sec.key}/${x.k.key}" style="--i:${i}"><title>${tip}</title>${dot}<text x="${lx}" y="${ly + 3}" text-anchor="${anchor}">$${x.k.tk}</text></g>`;
            })
            .join('')}
        </svg>
        <p class="you-r-pick" aria-live="polite"></p>
        <p class="you-legend"><i class="sw-shape"></i>now <i class="sw-ghost"></i>90 days ago · dashed ring is guessing · distance is points over it${spokes.some((x) => scored(x.sec.key)) ? ' (for Simulator and War Room skills, over a score of 50: how good, not how improved)' : ''} · dim spokes need ${MIN} answers</p>
      </div>
      <div class="you-radar-side">
        <p class="dr-k">Strongest</p>${best.slice(0, 2).map((x) => chip(x, `${pct(x.cur!)} pts`)).join('')}
        <p class="dr-k">Weakest</p>${best.slice(-2).reverse().map((x) => chip(x, `${pct(x.cur!)} pts`)).join('')}
        ${grew.length ? `<p class="dr-k">Grew most in 90 days</p>${grew.slice(0, 2).map((x) => chip(x, `${pct(x.cur! - x.old!)} pts`)).join('')}` : ''}
      </div>
    </div>`;
  }

  /** Arcs just outside the rim that group the spokes by sector, each labelled with its ticker. */
  private arcs(secs: Node[], rad: number) {
    const n = secs.length, step = (2 * Math.PI) / n, out: string[] = [];
    for (let i = 0; i < n; ) {
      let j = i;
      while (j + 1 < n && secs[j + 1].key === secs[i].key) j++;
      const a0 = i * step - Math.PI / 2 - step / 2 + 0.04, a1 = j * step - Math.PI / 2 + step / 2 - 0.04;
      const p = (a: number, r: number) => `${(Math.cos(a) * r).toFixed(1)},${(Math.sin(a) * r).toFixed(1)}`;
      const mid = (a0 + a1) / 2, [tx, ty] = p(mid, rad + 14).split(',').map(Number);
      const anchor = Math.abs(tx) < 10 ? 'middle' : tx > 0 ? 'start' : 'end';
      out.push(`<path class="you-r-arc" d="M${p(a0, rad)} A${rad},${rad} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${p(a1, rad)}"/><text class="you-r-sec" x="${tx}" y="${ty + 4}" text-anchor="${anchor}">$${(secs[i] as Node).tk}</text>`);
      i = j + 1;
    }
    return out.join('');
  }

  /** A way to go and practise the holding you're looking at. */
  private practise(path: string[]) {
    const [sec, key] = path;
    const name = this.node(path).name;
    const lens = ['candles', 'sma', 'bb', 'macd'].includes(key);
    const btn = (attrs: string, label: string) => `<button class="btn you-practise" ${attrs}>${label} →</button>`;
    if (sec === 'drills') return lens ? btn(`data-drill-lens="${key}"`, `Practise the ${name.replace(' lens', '')} lens`) : btn(`data-drill-tag="${key}"`, `Practise ${name.toLowerCase()}`);
    if (sec === 'daily') return btn('data-go="daily"', 'Play the Game of the Day');
    if (sec === 'logbook') return btn('data-go="logbook"', 'Open the Logbook');
    if (sec === 'sim') return btn('data-go="sim"', `Play a Simulator round for ${name}`);
    return btn('data-go="war"', `Play a War Room crisis for ${name}`);
  }

  /** The deepest level, 1°: the answers themselves, newest first. */
  private tradeLog(evs: Ev[]) {
    const rows = [...evs].reverse().slice(0, 40);
    const skills = scored(evs[0]?.path[0] ?? '');
    return `<div class="you-map-head"><p class="dr-k">1° Trades · the answers behind it${evs.length > 40 ? ` (latest 40 of ${evs.length})` : ''}</p></div>
      <div class="you-log" role="table">
        <div class="you-log-row you-log-h" role="row"><span>When</span><span>${skills ? 'Score' : 'Result'}</span><span>${skills ? 'Your rating' : 'To beat'}</span><span>Move</span></div>
        ${rows
          .map((e, i) => {
            const d = e.w * (e.pts - e.base);
            const res = skills ? String(Math.round(e.pts * 100)) : e.pts === 1 ? 'Right' : e.pts > 0 ? 'Half' : 'Missed';
            const when = new Date(e.at);
            return `<div class="you-log-row" role="row" style="--i:${i}"><span>${when.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} <small>${when.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</small></span><span class="${e.pts > e.base ? 'up' : 'down'}">${res}</span><span>${Math.round(e.base * 100)}${skills ? '' : '%'}</span><b class="${d >= 0 ? 'up' : 'down'}">${signed(d, 2)}</b></div>`;
          })
          .join('')}
      </div>`;
  }

  /**
   * The level above as a benchmark at this ticker's size: where this ticker would be on each
   * of its days if every answer had earned the parent's average edge per answer up to then.
   * Comparing raw prices would flatten any small holding next to its whole sector.
   */
  private pace(mine: Ev[], parent: Ev[]): { day: string; v: number }[] {
    const out: { day: string; v: number }[] = [];
    let pEdge = 0, pW = 0, w = 0, j = 0;
    const days = [...new Set(mine.map((e) => dayOf(e.at)))];
    for (const day of days) {
      const end = Date.parse(`${day}T23:59:59.999`);
      for (; j < parent.length && parent[j].at <= end; j++) {
        pEdge += parent[j].w * (parent[j].pts - parent[j].base);
        pW += parent[j].w;
      }
      w += mine.filter((e) => dayOf(e.at) === day).reduce((a, e) => a + e.w, 0);
      out.push({ day, v: 100 + (pW ? pEdge / pW : 0) * w });
    }
    return out;
  }

  private draw(days: Day[], parent: { day: string; v: number }[] | null) {
    this.chart?.remove();
    const plot = this.host.querySelector<HTMLElement>('.you-plot')!;
    const up = css('--up'), down = css('--down'), gold = css('--gold');
    const chart = (this.chart = createChart(plot, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: 'transparent' }, textColor: css('--ink-2'), fontFamily: "'IBM Plex Mono', ui-monospace, monospace", fontSize: 11, attributionLogo: false },
      grid: { vertLines: { visible: false }, horzLines: { color: css('--grid') } },
      rightPriceScale: { borderColor: css('--rule'), scaleMargins: { top: 0.1, bottom: 0.24 } },
      timeScale: { borderColor: css('--rule'), rightOffset: 6, fixLeftEdge: true, minBarSpacing: 3 },
      crosshair: { mode: CrosshairMode.Normal },
      handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
      handleScale: { mouseWheel: true, pinch: true },
      localization: { priceFormatter: (p: number) => p.toFixed(1) },
    }));
    if (parent) {
      const line = chart.addLineSeries({ color: rgba(css('--plum'), 0.75), lineWidth: 1, lineStyle: LineStyle.Dashed, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
      line.setData(parent.map((d) => ({ time: d.day as Time, value: d.v })));
    }
    const cs = chart.addCandlestickSeries({ upColor: up, downColor: down, borderUpColor: up, borderDownColor: down, wickUpColor: up, wickDownColor: down, priceLineColor: gold });
    cs.setData(days.map((d) => ({ time: d.day as Time, open: d.o, high: d.h, low: d.l, close: d.c })));
    cs.createPriceLine({ price: 100, color: css('--ink-3'), lineStyle: LineStyle.Dashed, lineWidth: 1, axisLabelVisible: true, title: 'guessing' });
    const ath = days.reduce((b, d) => (d.c > b.c ? d : b), days[0]);
    if (ath.c > 100) {
      cs.createPriceLine({ price: ath.c, color: gold, lineStyle: LineStyle.Dotted, lineWidth: 1, axisLabelVisible: false, title: 'high' });
      cs.setMarkers([{ time: ath.day as Time, position: 'aboveBar', color: gold, shape: 'arrowDown', text: 'ATH' }]);
    }
    const vol = chart.addHistogramSeries({ priceScaleId: 'vol', priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false });
    chart.priceScale('vol').applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    vol.setData(days.map((d) => ({ time: d.day as Time, value: d.n, color: rgba(d.c >= d.o ? up : down, 0.35) })));
    const since = this.period ? dayOf(Date.now() - this.period * 864e5) : null;
    const first = since ? days.find((d) => d.day >= since) : null;
    if (first && first !== days[0]) chart.timeScale().setVisibleRange({ from: first.day as Time, to: days[days.length - 1].day as Time });
    else chart.timeScale().fitContent();
    const byDay = new Map(days.map((d) => [d.day, d]));
    const info = this.host.querySelector<HTMLElement>('.you-day')!;
    chart.subscribeClick((p) => {
      const d = p.time ? byDay.get(p.time as string) : undefined;
      if (!d) return;
      const evs = this.evsOf(this.at).filter((e) => dayOf(e.at) === d.day);
      const depth = this.at.length;
      const parts = new Map<string, number>();
      if (depth < 2) for (const e of evs) parts.set(e.path[depth], (parts.get(e.path[depth]) ?? 0) + e.w * (e.pts - e.base));
      const label = (k: string) => `$${this.node([...this.at, k]).tk}`;
      info.innerHTML = `<b>${nice(d.day, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })}</b> · O ${f1(d.o)} H ${f1(d.h)} L ${f1(d.l)} C <b class="${d.c >= d.o ? 'up' : 'down'}">${f1(d.c)}</b> · ${d.n} answers${[...parts]
        .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
        .map(([k, v]) => ` · ${label(k)} <b class="${v >= 0 ? 'up' : 'down'}">${signed(v, 2)}</b>`)
        .join('')}`;
    });
  }

  private onClick(e: Event) {
    const t = e.target as Element;
    const go = t.closest<HTMLElement>('[data-you-go]');
    const upTo = t.closest<HTMLElement>('[data-you-up]');
    const range = t.closest<HTMLElement>('[data-you-range]');
    const jump = t.closest<HTMLElement>('[data-you-path]');
    if (jump) {
      // On touch screens a point's label is hidden, so the first tap says what it is; the second dives in.
      if (jump.matches('.you-r-spoke') && matchMedia('(hover: none)').matches && !jump.classList.contains('on')) {
        this.host.querySelectorAll('.you-r-spoke.on').forEach((x) => x.classList.remove('on'));
        jump.classList.add('on');
        const pick = this.host.querySelector<HTMLElement>('.you-r-pick');
        if (pick) pick.textContent = `${jump.querySelector('title')?.textContent ?? ''} · tap again to open`;
        return;
      }
      this.at = jump.dataset.youPath!.split('/');
      this.transition('in', jump);
    } else if (go) {
      this.at = [...this.at, go.dataset.youGo!];
      this.transition('in', go);
    } else if (upTo) {
      this.at = this.at.slice(0, Number(upTo.dataset.youUp));
      this.transition('out');
    } else if (range) {
      this.period = range.dataset.youRange === 'all' ? null : Number(range.dataset.youRange);
      this.render();
    }
  }

  /** Diving in zooms toward the tile you tapped and the next level grows out of it; going up does the reverse. */
  private transition(dir: 'in' | 'out', from?: HTMLElement) {
    const sec = this.host.querySelector<HTMLElement>('.you');
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || !sec) return this.render();
    let ox = '50%', oy = '40%';
    if (from) {
      const a = from.getBoundingClientRect(), b = sec.getBoundingClientRect();
      ox = `${a.left + a.width / 2 - b.left}px`;
      oy = `${a.top + a.height / 2 - b.top}px`;
    }
    sec.style.transformOrigin = `${ox} ${oy}`;
    sec.classList.add(dir === 'in' ? 'diving' : 'surfacing');
    setTimeout(() => {
      this.render();
      const fresh = this.host.querySelector<HTMLElement>('.you');
      if (fresh) {
        fresh.style.transformOrigin = `${ox} ${oy}`;
        fresh.classList.add(dir === 'in' ? 'arrive-in' : 'arrive-out');
      }
      const top = this.host.getBoundingClientRect().top;
      if (top < 0) window.scrollBy({ top: top - 70, behavior: 'smooth' });
    }, 230);
  }

  dispose() {
    this.chart?.remove();
    this.chart = null;
  }
}

let view: YouView | null = null;

/** Puts $YOU at the top of a page. Call again to redraw; it cleans up the last chart. */
export function mountYou(host: HTMLElement, evs: Ev[] = ledger(), start: string[] = []) {
  view?.dispose();
  view = new YouView(host, evs, start);
}

/** Stops the chart when leaving the page. */
export function unmountYou() {
  view?.dispose();
  view = null;
}

/**
 * Dev only (?demo-you): a made-up year of practice, so the chart can be tested before a
 * real year exists. Never saved: it is passed straight to mountYou.
 */
export function demoYear(): Ev[] {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const pick = <T>(xs: T[]) => xs[Math.floor(rnd() * xs.length)];
  const out: Ev[] = [];
  const start = Date.now() - 330 * 864e5;
  // Some things come easier than others, so the holdings differ.
  const knack: Record<string, number> = { breakout: 0.12, squeeze: -0.14, range: 0.05, gap: -0.06, macd: 0.1, candles: -0.08, risk: -0.12, trend: 0.08 };
  for (let d = 0; d <= 330; d++) {
    if (rnd() < 0.38) continue;
    const skill = 0.34 + 0.3 * (d / 330) + (rnd() - 0.5) * 0.25;
    const n = 2 + Math.floor(rnd() * 22);
    for (let k = 0; k < n; k++) {
      const at = start + d * 864e5 + 9 * 36e5 + k * 6e5;
      const r = rnd();
      if (r < 0.55) {
        const tag = pick(['breakout', 'breakdown', 'squeeze', 'gap', 'bounce', 'pullback', 'uptrend', 'downtrend', 'range']);
        out.push({ at, path: ['drills', tag], pts: rnd() < skill + (knack[tag] ?? 0) ? 1 : rnd() < 0.12 ? 0.5 : 0, base: 0.39, w: 1 });
      } else if (r < 0.7) {
        const lens = pick(['candles', 'sma', 'bb', 'macd']);
        out.push({ at, path: ['drills', lens], pts: rnd() < skill + (knack[lens] ?? 0) ? 1 : 0, base: 0.37, w: 1 });
      } else if (r < 0.83) {
        out.push({ at, path: ['daily', rnd() < 0.75 ? 'calls' : 'name'], pts: rnd() < skill + 0.08 ? 1 : 0, base: 0.5, w: 1 });
      } else if (r < 0.92) {
        out.push({ at, path: ['logbook', rnd() < 0.6 ? 'up' : 'down'], pts: rnd() < skill + 0.05 ? 1 : 0, base: 0.5, w: 1 });
      } else {
        const sk = pick(['trend', 'setup', 'timing', 'risk', 'patience', 'news']);
        const s = Math.min(1, Math.max(0, skill + (knack[sk] ?? 0) + (rnd() - 0.5) * 0.3));
        out.push({ at, path: ['sim', sk], pts: s, base: 0.45 + 0.1 * (d / 330), w: 0.5 });
      }
    }
  }
  return out;
}
