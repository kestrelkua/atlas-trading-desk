/**
 * Drills: five-second reads of real charts. Each card is 40 real days of a stock,
 * and the question is where the next ones went: up, down or sideways. The answer
 * and the pattern are measured from the bars, never written by hand. Misses come
 * back soon; right answers come back later and later (five boxes, then learned).
 *
 * Three sources: the deck (real stretches of S&P 500 stocks, scripts/drills.mjs),
 * your Game of the Day misses, and your wrong Logbook calls.
 */
import { dailyMisses } from './daily';
import { xpBlock, xpIcon } from './explain';
import { loadIdeas } from './logbook';
import { answer, classify, credit, type Bar, type Tag } from '../scripts/drill-read.mjs';
import { heatmapHTML, orderBookHTML, sessionHTML, wireSession, type Row } from './drills-summary';
import { LENSES, LongChart, SIGNAL_TEXT, type Lens, type LongCard, type LongDeck } from './drills-long';

export type { Tag };
type Ans = 1 | 0 | -1;
type Src = 'deck' | 'daily' | 'logbook';

export const TAGS: Record<Tag, { name: string; plural: string; about: string }> = {
  gap: { name: 'Gap', plural: 'gaps', about: 'In the last few days it opened far from the day before’s close.' },
  breakout: { name: 'Breakout', plural: 'breakouts', about: 'It closed at its highest point of the whole chart.' },
  breakdown: { name: 'Breakdown', plural: 'breakdowns', about: 'It closed at its lowest point of the whole chart.' },
  squeeze: { name: 'Squeeze', plural: 'squeezes', about: 'The last 10 days traded in a much tighter range than the days before.' },
  bounce: { name: 'Bounce', plural: 'bounces', about: 'A fall, then a sharp rise in the last week or so.' },
  pullback: { name: 'Pullback', plural: 'pullbacks', about: 'A climb, then a sharp dip in the last week or so.' },
  uptrend: { name: 'Uptrend', plural: 'uptrends', about: 'A steady climb across the whole chart.' },
  downtrend: { name: 'Downtrend', plural: 'downtrends', about: 'A steady fall across the whole chart.' },
  range: { name: 'Range', plural: 'ranges', about: 'No clear direction: it wandered sideways.' },
};

interface Card {
  id: string;
  src: Src;
  bars: Bar[];
  /** Closes only (Logbook calls): drawn as a line. */
  line: boolean;
  show: number;
  ahead: number;
  /** Days kept after the exit, shown faded on the reveal. */
  after: number;
  tag: Tag;
  ans: Ans;
  /** % move over the hidden days. */
  move: number;
  reveal: string;
}

interface Progress {
  box: number;
  due: number;
  n: number;
  right: number;
}
interface Store {
  cards: Record<string, Progress>;
  /** `half`: half credit, the right direction with the wrong size or timing. */
  log: { at: number; tag: Tag; ok: boolean; half?: boolean }[];
  /** Long-term answers: did you read the signal, was your call right, did the signal itself work. */
  long?: { at: number; lens: Lens; read: boolean; call: number | boolean; signal: boolean }[];
  /** Lenses whose worked examples you've been through. */
  seen?: Lens[];
  /** The guessing rates last measured on the decks, which $YOU scores drills against. */
  guess?: { short: number; long: number };
  /** Your best $YOU close so far, per kind of session. */
  best?: { short?: number; long?: number };
}

const KEY = 'atlas.drills.v1';
const SESSION = 12;
const SECONDS = 5;
/** When a card comes back from each box; box 5 is learned. */
const WAIT = [10 * 60e3, 864e5, 3 * 864e5, 7 * 864e5, 21 * 864e5, 60 * 864e5];
const WAIT_TEXT = ['in 10 minutes', 'tomorrow', 'in 3 days', 'in a week', 'in 3 weeks', 'learned'];
const LEARNED = 5;
const base = import.meta.env.BASE_URL;

// ---------- Reading a chart: everything here is measured from the bars ----------

function makeCard(id: string, src: Src, bars: Bar[], show: number, ahead: number, reveal: string, line = false): Card | null {
  if (bars.length < show + ahead || show < 20) return null;
  const vis = bars.slice(0, show);
  const after = Math.min(5, bars.length - show - ahead);
  return { id, src, bars: bars.slice(0, show + ahead + after), line, show, ahead, after, tag: classify(vis, line), ...answer(bars, show, ahead), reveal };
}

// ---------- The cards ----------

const month = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });

type Rates = Map<Tag, { n: number; up: number; side: number; down: number }>;
let deckP: Promise<{ cards: Card[]; rates: Rates; sample: number }> | null = null;
function loadDeck() {
  deckP ??= fetch(`${base}drills/deck.json`)
    .then((r) => (r.ok ? r.json() : null))
    .then((d: { show: number; ahead: number; sample: number; rates: Record<Tag, { n: number; up: number; side: number; down: number }>; cards: { id: string; name: string; end: string; a?: number; b: Bar[] }[] } | null) => ({
      cards: (d?.cards ?? []).map((x) => makeCard(x.id, 'deck', x.b, d!.show, x.a ?? d!.ahead, `${x.name} · ${month(x.end)}`)).filter((x): x is Card => !!x),
      rates: new Map(Object.entries(d?.rates ?? {})) as Rates,
      sample: d?.sample ?? 0,
    }))
    .catch(() => ({ cards: [], rates: new Map() as Rates, sample: 0 }));
  return deckP;
}

async function missCards(): Promise<Card[]> {
  const out: Card[] = [];
  // Game of the Day: each missed call becomes the 40 days up to it, and the 10 after.
  const misses = dailyMisses();
  const games = new Map<string, Promise<{ chart: number[][]; answer: { name: string; from: string } } | null>>();
  for (const m of misses) {
    if (!games.has(m.date)) games.set(m.date, fetch(`${base}daily/${m.date}.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null));
    const g = await games.get(m.date)!;
    if (!g) continue;
    const from = Math.max(0, m.at - 39);
    const bars = g.chart.slice(from, m.at + 11).map((x) => [x[0], x[1], x[2], x[3]] as Bar);
    const c = makeCard(`daily-${m.date}-${m.k}`, 'daily', bars, m.at - from + 1, 10, `${g.answer.name} · Game of the Day, ${month(m.date)}`);
    if (c) out.push(c);
  }
  // Logbook: wrong calls, as a line of closes up to the call and its window after.
  for (const i of loadIdeas()) {
    const r = i.result;
    if (!r || r.right || !r.drill || r.drillAt == null) continue;
    const bars = r.drill.map((v) => [v, v, v, v] as Bar);
    const c = makeCard(`log-${i.id}`, 'logbook', bars, r.drillAt + 1, i.win, `${i.name} · your Logbook call, ${month(i.date)}`, true);
    if (c) out.push(c);
  }
  return out;
}

function load(): Store {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '');
    if (s && s.cards && s.log) return s;
  } catch {}
  return { cards: {}, log: [] };
}
function save(s: Store) {
  s.log = s.log.slice(-600);
  if (s.long) s.long = s.long.slice(-600);
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {}
}

function shuffle<T>(a: T[]) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Your misses not yet drilled count as due now, in box 0. */
function dueOf(c: Card, st: Store, now: number) {
  const p = st.cards[c.id];
  if (p) return p.box < LEARNED && p.due <= now;
  return c.src !== 'deck';
}

function buildSession(all: Card[], st: Store, tag: Tag | null): Card[] {
  const now = Date.now();
  const pool = tag ? all.filter((c) => c.tag === tag) : all;
  const due = pool
    .filter((c) => dueOf(c, st, now))
    .sort((a, b) => (st.cards[a.id]?.box ?? -1) - (st.cards[b.id]?.box ?? -1) || (st.cards[a.id]?.due ?? 0) - (st.cards[b.id]?.due ?? 0));
  const fresh = shuffle(pool.filter((c) => c.src === 'deck' && !st.cards[c.id]));
  // New cards take turns by pattern, so a session isn't twelve of the same thing.
  const byTag = new Map<Tag, Card[]>();
  for (const c of fresh) byTag.set(c.tag, [...(byTag.get(c.tag) ?? []), c]);
  const mixed: Card[] = [];
  while (mixed.length < SESSION && [...byTag.values()].some((v) => v.length)) for (const v of byTag.values()) if (v.length) mixed.push(v.shift()!);
  return [...due.slice(0, SESSION), ...mixed].slice(0, SESSION);
}

/** `pts`: 1 right, 0.5 half right (the card keeps its box), 0 missed (back to the start). */
function record(st: Store, c: { id: string; tag?: Tag }, pts: number) {
  const p = st.cards[c.id];
  const box = pts === 1 ? (p ? Math.min(p.box + 1, LEARNED) : 2) : pts > 0 ? (p ? p.box : 1) : 0;
  st.cards[c.id] = { box, due: Date.now() + WAIT[box], n: (p?.n ?? 0) + 1, right: (p?.right ?? 0) + pts };
  if (c.tag) st.log.push({ at: Date.now(), tag: c.tag, ok: pts === 1, ...(pts === 0.5 ? { half: true } : {}) });
  save(st);
  return box;
}

// ---------- Long term ----------

const LONG_SESSION = 8;
let longP: Promise<LongDeck | null> | null = null;
const loadLong = () => (longP ??= fetch(`${base}drills/long.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null));

/** The sideways band for a long card's window: ±3% over 30 days, scaled by the square root of time. */
const longCut = (d: LongDeck, a: number) => d.band * Math.sqrt(a / d.ahead);

/** Worked examples first (once per lens), then reviews that are due, then new cards. */
function buildLong(d: LongDeck, st: Store, lens: Lens | null): LongCard[] {
  const now = Date.now();
  const pool = d.cards.filter((c) => !lens || c.lens === lens);
  const learn = lens && !(st.seen ?? []).includes(lens) ? pool.filter((c) => c.learn) : [];
  const tests = pool.filter((c) => !c.learn);
  const due = tests.filter((c) => st.cards[c.id] && st.cards[c.id].box < LEARNED && st.cards[c.id].due <= now);
  const fresh = shuffle(tests.filter((c) => !st.cards[c.id]));
  return [...learn, ...due, ...fresh].slice(0, LONG_SESSION + learn.length);
}

// ---------- Drawing ----------

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const signed = (x: number) => `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(1)}%`;
const VERDICT: Record<number, string> = { 1: 'Right', 0.5: 'Half credit', 0: 'Missed' };
const verdictClass = (pts: number) => (pts === 1 ? 'ok' : pts > 0 ? 'half' : 'miss');
/** Why a call got half credit: it came true on a ghost day after the exit. */
const lateWhy = (said: Ans, late: number, move: number) =>
  `<span class="dr-late">Half credit: ${late} more day${late > 1 ? 's' : ''} and you’d have been right${said === 0 ? `, at ${signed(move)}` : `: ${move >= 0 ? 'up' : 'down'} ${Math.abs(move).toFixed(1)}%`}.</span>`;
/** Averages the credit of every possible answer over the deck: the guessing baseline. */
function guessRate(cards: Card[]) {
  if (!cards.length) return 33;
  let pts = 0;
  for (const c of cards) for (const a of [1, 0, -1] as Ans[]) pts += credit(c.bars, c.show, c.ahead, a, undefined, c.after).pts;
  return Math.round((pts / (cards.length * 3)) * 100);
}
/** The same baseline for the long-term deck, with its own band. */
function guessLong(d: LongDeck) {
  const tests = d.cards.filter((c) => !c.learn);
  if (!tests.length) return 33;
  let pts = 0;
  for (const c of tests) for (const a of [1, 0, -1] as Ans[]) pts += credit(c.b, d.show, c.a, a, (h) => longCut(d, h)).pts;
  return Math.round((pts / (tests.length * 3)) * 100);
}
const word = (a: Ans | null) => (a === 1 ? 'up' : a === -1 ? 'down' : a === 0 ? 'sideways' : '');

function chart(c: Card, reveal: boolean) {
  const W = 400, H = 150;
  const exitAt = c.show + c.ahead;
  const total = exitAt + (reveal ? c.after : 0);
  const bars = reveal ? c.bars.slice(0, total) : c.bars.slice(0, c.show);
  const lo = Math.min(...bars.map((b) => b[2])), hi = Math.max(...bars.map((b) => b[1]));
  const y = (v: number) => (H - 6 - ((v - lo) / (hi - lo || 1)) * (H - 12)).toFixed(1);
  const w = W / total;
  const cut = c.show * w;
  let body: string;
  if (c.line) {
    const pts = (from: number, to: number) => bars.slice(from, to).map((b, i) => `${((from + i) * w + w / 2).toFixed(1)},${y(b[3])}`).join(' ');
    body = `<polyline class="dr-line" points="${pts(0, c.show)}" />${reveal ? `<polyline class="dr-line after ${c.move >= 0 ? 'up' : 'down'}" points="${pts(c.show - 1, exitAt)}" pathLength="1" />${c.after ? `<polyline class="dr-line post" points="${pts(exitAt - 1, total)}" />` : ''}` : ''}`;
  } else {
    body = bars
      .map((b, i) => {
        const x = i * w + w / 2;
        const up = b[3] >= b[0];
        const top = y(Math.max(b[0], b[3])), bot = y(Math.min(b[0], b[3]));
        return `<g class="dr-bar ${up ? 'up' : 'down'}${i >= c.show ? ' after' : ''}${i >= exitAt ? ' post' : ''}" style="--i:${i - c.show}"><line x1="${x}" x2="${x}" y1="${y(b[1])}" y2="${y(b[2])}" /><rect x="${(x - w * 0.32).toFixed(1)}" y="${top}" width="${(w * 0.64).toFixed(1)}" height="${Math.max(1, +bot - +top).toFixed(1)}" /></g>`;
      })
      .join('');
  }
  const shade = reveal ? '' : `<rect class="dr-hidden" x="${cut}" y="0" width="${W - cut}" height="${H}" /><text class="dr-q" x="${cut + (W - cut) / 2}" y="${H / 2 + 6}" text-anchor="middle">?</text>`;
  const exit = reveal && c.after ? `<line class="dr-exit" x1="${exitAt * w}" x2="${exitAt * w}" y1="0" y2="${H}" /><text class="dr-exit-t" x="${exitAt * w + 4}" y="12">exit</text>` : '';
  return `<svg class="dr-chart${reveal ? ' revealed' : ''}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">${body}${shade}<line class="dr-cut" x1="${cut}" x2="${cut}" y1="0" y2="${H}" />${exit}</svg>`;
}

/** The ghost day that earned half credit: a gold line, drawn into the revealed chart. */
function lateMark(c: Card, k: number) {
  const W = 400, H = 150;
  const x = ((c.show + c.ahead + k - 0.5) * W) / (c.show + c.ahead + c.after);
  return `<line class="dr-late-l" x1="${x}" x2="${x}" y1="0" y2="${H}" /><text class="dr-late-t" x="${x - 4}" y="${H - 6}" text-anchor="end">+${k}d</text>`;
}

const SRC_LABEL: Record<Src, string> = { deck: 'Real chart', daily: 'Game of the Day miss', logbook: 'Logbook miss' };

function boxes(box: number) {
  return `<span class="dr-boxes" aria-label="Box ${Math.min(box + 1, 5)} of 5">${[0, 1, 2, 3, 4].map((i) => `<i class="${box >= LEARNED || i <= box ? 'on' : ''}"></i>`).join('')}</span>`;
}

/** How long each review box waits. */
const BOX_SUB = ['back in 10 min', 'back in a day', 'back in 3 days', 'back in a week', 'back in 3 weeks'];

const INTRO =
  'Two ways to practise reading real charts. Short term: 40 real days, five seconds, and you call where the next week or two went. Long term: about 180 days you can drag back through, one indicator at a time, and no clock. Every card is a real stock, disguised, and names itself after you answer. Cards you miss come back within minutes; cards you get right come back later and later until they’re learned. Your Game of the Day misses and wrong Logbook calls join the short-term deck on their own.';
const GRADING =
  'Each card asks about 7 to 14 days, ending where that move gave a good exit: its best close, with the next days not beating it. Sideways means it ended within ±1.5% (scaled a little for longer or shorter windows) and never strayed far. Cards are only cut at moments where the move went one clear way, so there’s a fair answer. Up, down and sideways each come up about a third of the time, so a pure guess gets about a third right. Half credit: if your call was wrong at the exit but came true on one of the faded ghost days after it, you were early, not wrong, and get half a point; with that, guessing scores about 39% (measured on this deck). Running out of time counts as a miss: this trains a first read.';
const LONG_NOTE =
  'Each lens shows the chart through one tool only. The card stops at a real signal from that tool, so first you read the signal (tap the day it happened, or say what it means), then you call the move, ending at that move’s exit (±3% counts as sideways). Drag the chart back to find support, resistance and earlier swings. Three scores per lens: how often you read the signal right, how often your call was right, and how often the signal alone would have been right. Beating the signal is the goal. A call that comes true on one of the ghost days after the exit gets half credit.';

/** Shows a finished session as $YOU, then remembers its close if it's a new high. */
function sessionPage(root: HTMLElement, kind: 'short' | 'long', title: string, rows: Row[], guess: number, extra: string) {
  const st = load();
  const best = st.best?.[kind];
  const s = { kind, title, rows, guess: guess / 100, best };
  root.innerHTML = `<div class="dr-inner dr-done">${sessionHTML(s)}${extra}</div>`;
  wireSession(root, s);
  const close = rows.reduce((p, r) => p + 10 * (r.pts - guess / 100), 100);
  if (best == null || close > best) {
    st.best = { ...st.best, [kind]: Math.round(close * 10) / 10 };
    save(st);
  }
}

// ---------- The page ----------

export class DrillsView {
  private all: Card[] = [];
  /** What answering at random would score on this deck, half credit included, in %. */
  private guess = 33;
  private lguess = 33;
  private rates: Rates = new Map();
  private session: Card[] = [];
  private k = 0;
  private results: { c: Card; pts: number; said: Ans | null }[] = [];
  private answered = false;
  private raf = 0;
  private left = SECONDS;
  private last = 0;
  private tag: Tag | null = null;
  private long: LongDeck | null = null;
  private lsession: LongCard[] = [];
  private lk = 0;
  private lens: Lens | null = null;
  private lchart: LongChart | null = null;
  private lstep: 'read' | 'call' | 'done' = 'read';
  private lread = false;
  private lresults: { c: LongCard; read: boolean; call: number; said: Ans | null; move: number; sig: number }[] = [];

  constructor(private root: HTMLElement) {
    root.addEventListener('click', (e) => this.onClick(e));
    document.addEventListener('keydown', (e) => this.onKey(e));
    document.addEventListener('visibilitychange', () => (this.last = performance.now()));
  }

  /** Opens Drills; `want` starts a session on one pattern or lens right away (from $YOU's Practise this). */
  async open(want?: { tag?: string; lens?: string }) {
    this.stop();
    this.session = [];
    this.root.innerHTML = '<div class="dr-inner"><p class="muted dr-loading">Shuffling the deck…</p></div>';
    const [deck, misses, long] = await Promise.all([loadDeck(), missCards(), loadLong()]);
    this.all = [...misses, ...deck.cards];
    this.rates = deck.rates;
    this.guess = guessRate(deck.cards);
    this.long = long;
    if (long) this.lguess = guessLong(long);
    // $YOU scores drills against these, so keep the latest measurement with your answers.
    const st = load();
    st.guess = { short: this.guess / 100, long: this.lguess / 100 };
    save(st);
    this.home();
    if (want?.tag && want.tag in TAGS) this.start(want.tag as Tag);
    else if (want?.lens && want.lens in LENSES) this.startLong(want.lens as Lens);
  }

  pause() {
    this.stop();
    if ((this.session.length && !this.answered) || this.lsession.length) this.home();
  }

  private stop() {
    cancelAnimationFrame(this.raf);
    this.lchart?.dispose();
    this.lchart = null;
  }

  private home() {
    this.stop();
    this.session = [];
    this.lsession = [];
    const st = load();
    const now = Date.now();
    const due = this.all.filter((c) => dueOf(c, st, now)).length;
    const misses = this.all.filter((c) => c.src !== 'deck' && !st.cards[c.id]).length;
    const learned = this.all.filter((c) => (st.cards[c.id]?.box ?? 0) >= LEARNED).length;
    const mine = this.all.map((c) => st.cards[c.id]);
    const inBox = [0, 1, 2, 3, 4].map((b) => mine.filter((p) => p && p.box === b).length);
    const fresh = mine.filter((p) => !p).length;
    const next = Object.values(st.cards).filter((p) => p.box < LEARNED && p.due > now).map((p) => p.due).sort((a, b) => a - b)[0];
    const byTag = new Map<Tag, { n: number; ok: number }>();
    for (const l of st.log) {
      const r = byTag.get(l.tag) ?? { n: 0, ok: 0 };
      r.n++;
      r.ok += l.ok ? 1 : l.half ? 0.5 : 0;
      byTag.set(l.tag, r);
    }
    const tags = (Object.keys(TAGS) as Tag[]).filter((t) => this.all.some((c) => c.tag === t));
    const weak = tags.map((t) => ({ t, ...(byTag.get(t) ?? { n: 0, ok: 0 }) })).filter((x) => x.n >= 5).sort((a, b) => a.ok / a.n - b.ok / b.n)[0];
    this.root.innerHTML = `<div class="dr-inner">
      <header class="dr-head">
        <p class="eyebrow">Practice · Drills</p>
        <h2>Drills ${xpIcon('drills', INTRO)}</h2>
        ${xpBlock('drills', INTRO)}
      </header>
      <h3 class="dr-h dr-part">Short term <span class="dr-part-sub">five seconds a card</span></h3>
      ${orderBookHTML([
        { label: 'Learned', sub: 'filled', n: learned, kind: 'learned' },
        ...[4, 3, 2, 1, 0].map((b) => ({ label: `Box ${b + 1}`, sub: BOX_SUB[b], n: inBox[b], kind: 'box' as const })),
        { label: 'Due now', sub: misses ? `${misses} from your misses` : next && !due ? `next ${until(next)}` : 'at market', n: due, kind: 'due' },
        { label: 'New', sub: `of ${this.all.length} cards`, n: fresh, kind: 'new' },
      ])}
      <div class="dr-start">
        <button class="btn primary dr-go" data-dr="start">Start ${SESSION} cards</button>
        ${weak && weak.ok / weak.n < 0.5 ? `<button class="btn" data-dr="start" data-tag="${weak.t}">Drill ${TAGS[weak.t].plural}: your weakest</button>` : ''}
      </div>
      <section class="dr-sec">
        <h3 class="dr-h">How you read each pattern ${xpIcon('drills-grading', GRADING)}</h3>
        ${xpBlock('drills-grading', GRADING)}
        ${heatmapHTML(
          tags.map((t) => ({ tag: t, name: TAGS[t].name, plural: TAGS[t].plural, about: TAGS[t].about, ...(byTag.get(t) ?? { n: 0, ok: 0 }) })),
          this.guess / 100,
        )}
        <p class="muted small">Green beats guessing (${this.guess}%, half credit included), red trails it; bigger tiles are patterns you’ve answered more. A pattern’s score shows after 5 answers. Tap one to drill it.</p>
      </section>
      ${this.longHome(st)}
      <p class="muted small dr-foot">Real daily prices from Yahoo Finance, rebased to 100 so the price doesn’t give the stock away. Nothing here is investment advice.</p>
    </div>`;
  }

  private start(tag: Tag | null) {
    this.tag = tag;
    this.session = buildSession(this.all, load(), tag);
    this.k = 0;
    this.results = [];
    if (!this.session.length) return this.home();
    this.card();
  }

  private card() {
    const c = this.session[this.k];
    this.answered = false;
    const st = load();
    const p = st.cards[c.id];
    const r = this.rates.get(c.tag);
    this.root.innerHTML = `<div class="dr-inner dr-play">
      <div class="dr-top">
        <button class="link-btn" data-dr="quit">← Drills</button>
        <span class="dr-dots">${this.session.map((_, i) => `<i class="${i < this.k ? verdictClass(this.results[i].pts) : i === this.k ? 'now' : ''}"></i>`).join('')}</span>
      </div>
      <div class="dr-flip"><div class="dr-flip-in">
        <section class="dr-face front">
          <div class="dr-row"><span class="dr-k">Card ${this.k + 1} of ${this.session.length}${this.tag ? ` · ${TAGS[this.tag].plural}` : ''}</span><span class="dr-src ${c.src}">${p ? `Review · box ${Math.min(p.box + 1, 5)}` : SRC_LABEL[c.src]}</span></div>
          <div class="dr-row dr-ask"><p>Up, down or sideways over the next ${c.ahead} days?</p>
            <svg class="dr-timer" viewBox="0 0 40 40" aria-label="Seconds left"><circle cx="20" cy="20" r="16" class="track" /><circle cx="20" cy="20" r="16" class="arc" pathLength="1" /><text x="20" y="25" text-anchor="middle">${SECONDS}</text></svg></div>
          ${chart(c, false)}
          <div class="dr-ans">
            <button data-dr="ans" data-a="1"><span>▲</span> Up</button>
            <button data-dr="ans" data-a="0"><span>→</span> Sideways</button>
            <button data-dr="ans" data-a="-1"><span>▼</span> Down</button>
          </div>
          <p class="dr-keys muted small">Keys: ↑ up · → sideways · ↓ down</p>
        </section>
        <section class="dr-face back">
          <div class="dr-row"><span class="dr-k">The real next ${c.ahead} days</span><span class="dr-verdict"></span></div>
          ${chart(c, true)}
          <p class="dr-said"></p>
          <p class="dr-pattern"><b>${TAGS[c.tag].name}.</b> ${TAGS[c.tag].about}${
            r && r.n >= 20 ? ` <span class="muted">Across ${r.n} real ${TAGS[c.tag].plural} we measured: ${Math.round((r.up / r.n) * 100)}% went up, ${Math.round((r.side / r.n) * 100)}% sideways, ${Math.round((r.down / r.n) * 100)}% down.</span>` : ''
          }</p>
          <p class="dr-reveal">This was <b>${esc(c.reveal)}</b></p>
          <div class="dr-row dr-back"><span class="dr-k">Comes back</span><span class="dr-when"></span></div>
          <button class="btn primary dr-next" data-dr="next">${this.k + 1 < this.session.length ? 'Next card' : 'See how you did'}</button>
        </section>
      </div></div>
    </div>`;
    this.left = SECONDS;
    this.last = performance.now();
    this.stop();
    const tick = (t: number) => {
      if (!document.hidden) this.left -= Math.max(0, t - this.last) / 1000;
      this.last = t;
      const arc = this.root.querySelector<SVGCircleElement>('.dr-timer .arc');
      const txt = this.root.querySelector('.dr-timer text');
      if (!arc || this.answered) return;
      arc.style.strokeDashoffset = String(1 - Math.max(0, this.left) / SECONDS);
      txt!.textContent = String(Math.max(0, Math.ceil(this.left)));
      arc.classList.toggle('late', this.left < 1.5);
      if (this.left <= 0) return this.answer(null);
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  private answer(a: Ans | null) {
    if (this.answered) return;
    this.answered = true;
    this.stop();
    const c = this.session[this.k];
    const cr = credit(c.bars, c.show, c.ahead, a, undefined, c.after);
    const pts = cr.pts;
    const box = record(load(), c, pts);
    this.results.push({ c, pts, said: a });
    const moved =
      c.ans === 0
        ? `It moved only ${signed(c.move)} in ${c.ahead} days: sideways.`
        : `It ${c.move >= 0 ? 'rose' : 'fell'} ${Math.abs(c.move).toFixed(1)}% in ${c.ahead} days${c.src === 'deck' ? `, to the ${c.move >= 0 ? 'highest' : 'lowest'} close of that move: a good place to take profit` : ''}.`;
    const q = (s: string) => this.root.querySelector<HTMLElement>(s)!;
    q('.dr-verdict').textContent = a === null ? 'Time up' : VERDICT[pts];
    q('.dr-verdict').className = `dr-verdict ${verdictClass(pts)}`;
    q('.dr-said').innerHTML = `${a === null ? 'No answer in time.' : `You said <b>${word(a)}</b>.`} ${moved}${cr.late ? ` ${lateWhy(a!, cr.late, cr.move!)}` : ''}`;
    q('.dr-when').innerHTML = `${WAIT_TEXT[box]} ${boxes(box)}`;
    this.root.querySelector(`[data-a="${a}"]`)?.classList.add('picked');
    if (cr.late) this.root.querySelector('.dr-face.back .dr-chart')?.insertAdjacentHTML('beforeend', lateMark(c, cr.late));
    this.root.querySelector('.dr-flip')!.classList.add('turned', verdictClass(pts));
    setTimeout(() => q('.dr-next')?.focus({ preventScroll: true }), 700);
  }

  private summary() {
    const right = this.results.reduce((s, r) => s + r.pts, 0);
    const missed = new Map<Tag, number>();
    for (const r of this.results) if (!r.pts) missed.set(r.c.tag, (missed.get(r.c.tag) ?? 0) + 1);
    const top = [...missed.entries()].sort((a, b) => b[1] - a[1]);
    this.session = [];
    const rows: Row[] = this.results.map((r) => ({ name: r.c.reveal, said: r.said, pts: r.pts, move: r.c.move, days: r.c.ahead }));
    sessionPage(
      this.root,
      'short',
      this.tag ? `Short term · ${TAGS[this.tag].plural}` : 'Short term',
      rows,
      this.guess,
      `${top.length ? `<p class="ds-note">Missed most: ${top.slice(0, 2).map(([t, k]) => `<b>${TAGS[t].plural}</b> (${k})`).join(', ')}. They’re back in 10 minutes.</p>` : `<p class="ds-note">${right ? 'No misses. Every card moved to a later box.' : ''}</p>`}
      <div class="dr-start">
        <button class="btn primary" data-dr="start"${this.tag ? ` data-tag="${this.tag}"` : ''}>Another ${SESSION}</button>
        <button class="btn" data-dr="quit">Back to Drills</button>
      </div>`,
    );
  }

  private longHome(st: Store) {
    const d = this.long;
    if (!d) return '';
    const pct = (k: number, n: number) => `${Math.round((k / n) * 100)}%`;
    return `<section class="dr-sec dr-long">
      <h3 class="dr-h dr-part">Long term <span class="dr-part-sub">one indicator at a time, no clock</span> ${xpIcon('drills-long', LONG_NOTE)}</h3>
      ${xpBlock('drills-long', LONG_NOTE)}
      <div class="dl-lenses">${(Object.keys(LENSES) as Lens[])
        .map((l) => {
          const log = (st.long ?? []).filter((x) => x.lens === l);
          const n = log.length;
          const first = !(st.seen ?? []).includes(l);
          return `<button class="dl-lens" data-dr="long" data-lens="${l}">
            <span class="dl-lens-name">${LENSES[l].name}</span>
            <span class="dl-lens-sub">${LENSES[l].short}</span>
            ${
              n >= 3
                ? `<span class="dl-scores"><span><b>${pct(log.filter((x) => x.read).length, n)}</b> your read</span><span><b>${pct(log.reduce((s, x) => s + +x.call, 0), n)}</b> your call</span><span><b>${pct(log.filter((x) => x.signal).length, n)}</b> signal alone</span></span>`
                : `<span class="dl-lens-go">${first ? 'Starts with 3 worked examples' : `${n}/3 answered`} →</span>`
            }
          </button>`;
        })
        .join('')}</div>
      <button class="btn" data-dr="long">Mixed: all four lenses</button>
    </section>`;
  }

  private startLong(lens: Lens | null) {
    if (!this.long) return;
    this.lens = lens;
    this.lsession = buildLong(this.long, load(), lens);
    this.lk = 0;
    this.lresults = [];
    if (!this.lsession.length) return this.home();
    this.longCard();
  }

  private longCard() {
    const d = this.long!;
    const c = this.lsession[this.lk];
    const L = LENSES[c.lens];
    const p = load().cards[c.id];
    this.stop();
    this.lstep = 'read';
    this.lread = false;
    const chip = c.learn ? 'Worked example' : p ? `Review · box ${Math.min(p.box + 1, 5)}` : 'Real chart';
    this.root.innerHTML = `<div class="dr-inner dl-play">
      <div class="dr-top">
        <button class="link-btn" data-dr="quit">← Drills</button>
        <span class="dr-dots">${this.lsession.map((x, i) => `<i class="${i < this.lk ? (x.learn ? 'learn' : verdictClass(this.lresults.find((r) => r.c === x)?.call ?? 0)) : i === this.lk ? 'now' : ''}"></i>`).join('')}</span>
      </div>
      <div class="dl-card${c.learn ? ' learn' : ''}">
        <div class="dr-row"><span class="dr-k">Long term · ${L.name} · ${this.lk + 1} of ${this.lsession.length}</span><span class="dr-src${c.learn ? ' daily' : ''}">${chip}</span></div>
        <p class="dl-q"></p>
        <div class="dl-chart"></div>
        ${xpBlock('drills-drag', 'Drag the chart sideways to look further back: earlier highs and lows are often where price turns again. Pinch or scroll to zoom.')}
        <div class="dl-act"></div>
      </div>
    </div>`;
    this.lchart = new LongChart(this.root.querySelector<HTMLElement>('.dl-chart')!, c, d.show);
    const q = this.root.querySelector<HTMLElement>('.dl-q')!;
    const act = this.root.querySelector<HTMLElement>('.dl-act')!;
    if (c.learn) {
      this.lchart.mark(c.at, 'signal', 'signal');
      q.textContent = `Here, ${SIGNAL_TEXT[c.key]}.`;
      act.innerHTML = `${(load().seen ?? []).includes(c.lens) || this.lsession.indexOf(c) > 0 ? '' : `<p class="dl-about">${L.about}</p>`}
        <button class="btn primary" data-dr="l-show">Show what happened</button>`;
      return;
    }
    if (L.tap) {
      q.textContent = L.tap;
      act.innerHTML = `<p class="muted small dl-tip">Tap the chart on that day. <button class="link-btn" data-dr="l-skip">I can’t find it</button></p>`;
      this.lchart.onTap = (i) => this.lstep === 'read' && this.longRead(Math.abs(i - c.at) <= 1, i);
    } else {
      q.textContent = L.ask;
      act.innerHTML = `<div class="dr-ans two"><button data-dr="l-read" data-a="1"><span>▲</span> Bullish</button><button data-dr="l-read" data-a="-1"><span>▼</span> Bearish</button></div>`;
    }
  }

  /** Step one: did you read the signal? Then the call. */
  private longRead(ok: boolean, tapped?: number) {
    const d = this.long!;
    const c = this.lsession[this.lk];
    this.lstep = 'call';
    this.lread = ok;
    if (tapped != null && !ok) this.lchart!.mark(tapped, 'tap', 'you');
    this.lchart!.mark(c.at, 'signal', 'signal');
    const band = longCut(d, c.a).toFixed(1);
    this.root.querySelector('.dl-q')!.textContent = `Over the next ${c.a} days: up, down or sideways (±${band}%)?`;
    this.root.querySelector('.dl-act')!.innerHTML = `<p class="dl-read ${ok ? 'ok' : 'miss'}">${ok ? 'Right: ' : 'Not quite. The gold arrow marks it: '}${SIGNAL_TEXT[c.key]}.</p>
      <div class="dr-ans"><button data-dr="l-call" data-a="1"><span>▲</span> Up</button><button data-dr="l-call" data-a="0"><span>→</span> Sideways</button><button data-dr="l-call" data-a="-1"><span>▼</span> Down</button></div>`;
  }

  /** Step two: the call, then the hidden days play out. */
  private longCall(a: Ans | null) {
    const d = this.long!;
    const c = this.lsession[this.lk];
    this.lstep = 'done';
    const out = answer(c.b, d.show, c.a, longCut(d, c.a));
    const cr = credit(c.b, d.show, c.a, a, (h) => longCut(d, h));
    const worked = out.ans === c.dir;
    const act = this.root.querySelector<HTMLElement>('.dl-act')!;
    act.querySelectorAll('button').forEach((b) => ((b as HTMLButtonElement).disabled = true));
    act.querySelector(`[data-a="${a}"]`)?.classList.add('picked');
    let box = -1;
    if (!c.learn) {
      const st = load();
      st.long = [...(st.long ?? []), { at: Date.now(), lens: c.lens, read: this.lread, call: cr.pts, signal: worked }];
      save(st);
      box = record(st, c, cr.pts);
      this.lresults.push({ c, read: this.lread, call: cr.pts, said: a, move: out.move, sig: worked ? 1 : 0 });
    }
    this.lchart!.reveal(c.a, () => {
      const r = d.rates[c.key];
      const moved = out.ans === 0 ? `It moved only ${signed(out.move)} in ${c.a} days: sideways.` : `It ${out.move >= 0 ? 'rose' : 'fell'} ${Math.abs(out.move).toFixed(1)}% in ${c.a} days, to the ${out.move >= 0 ? 'highest' : 'lowest'} close of that move.`;
      act.innerHTML = `<div class="dr-row"><span class="dr-k">The real next ${c.a} days</span>${c.learn ? '' : `<span class="dr-verdict ${verdictClass(cr.pts)}">${VERDICT[cr.pts]}</span>`}</div>
        <p class="dr-said">${c.learn ? '' : `You said <b>${word(a)}</b>. `}${moved}${cr.late ? ` ${lateWhy(a!, cr.late, cr.move!)}` : ''}</p>
        <p class="dr-pattern">The signal said <b>${c.dir > 0 ? 'up' : 'down'}</b>: ${worked ? 'this time it worked.' : 'this time it didn’t.'}${
          r ? ` <span class="muted">Across ${r.n.toLocaleString('en-US')} real cases where ${SIGNAL_TEXT[c.key].split(':')[0]}, it beat ${d.band}% its way over ${d.ahead} days ${Math.round((r.worked / r.n) * 100)}% of the time (${Math.round((r.up / r.n) * 100)}% rose, ${Math.round((r.side / r.n) * 100)}% sideways, ${Math.round((r.down / r.n) * 100)}% fell).</span>` : ''
        }</p>
        <p class="dr-reveal">This was <b>${esc(c.name)} · ${month(c.end)}</b></p>
        ${box >= 0 ? `<div class="dr-row dr-back"><span class="dr-k">Comes back</span><span class="dr-when">${WAIT_TEXT[box]} ${boxes(box)}</span></div>` : ''}
        <button class="btn primary dr-next" data-dr="l-next">${this.lk + 1 < this.lsession.length ? 'Next card' : 'See how you did'}</button>`;
      if (cr.late) this.lchart?.mark(d.show + c.a + cr.late - 1, 'late', `+${cr.late}d`);
      act.querySelector<HTMLElement>('.dr-next')?.focus({ preventScroll: true });
    });
  }

  private longNext() {
    const c = this.lsession[this.lk];
    if (c.learn && !this.lsession[this.lk + 1]?.learn) {
      const st = load();
      st.seen = [...new Set([...(st.seen ?? []), c.lens])];
      save(st);
    }
    if (++this.lk < this.lsession.length) return this.longCard();
    this.stop();
    const n = this.lresults.length;
    const call = this.lresults.reduce((s, r) => s + r.call, 0);
    const read = this.lresults.filter((r) => r.read).length;
    this.lsession = [];
    const again = `<div class="dr-start">
        <button class="btn primary" data-dr="long"${this.lens ? ` data-lens="${this.lens}"` : ''}>Another round</button>
        <button class="btn" data-dr="quit">Back to Drills</button>
      </div>`;
    if (!n) {
      this.root.innerHTML = `<div class="dr-inner dr-done"><p class="dr-k">Session done${this.lens ? ` · ${LENSES[this.lens].name}` : ''}</p><p>Worked examples done. The next session is the real test.</p>${again}</div>`;
      return;
    }
    const rows: Row[] = this.lresults.map((r) => ({ name: `${r.c.name} · ${month(r.c.end)}`, said: r.said, pts: r.call, move: r.move, days: r.c.a, sig: r.sig }));
    sessionPage(this.root, 'long', `Long term${this.lens ? ` · ${LENSES[this.lens].name}` : ''}`, rows, this.lguess, `<p class="ds-note">You read the signal right <b>${read} of ${n}</b> times. ${call > this.lresults.reduce((s, r) => s + r.sig, 0) ? 'Your calls beat the signal alone.' : 'The signal alone did as well or better: look for what it missed.'}</p>${again}`);
  }

  private onClick(e: Event) {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-dr]');
    if (!el) return;
    switch (el.dataset.dr) {
      case 'start':
        return this.start((el.dataset.tag as Tag) ?? null);
      case 'ans':
        return this.answer(+el.dataset.a! as Ans);
      case 'next':
        if (++this.k < this.session.length) return this.card();
        return this.summary();
      case 'quit':
        return this.home();
      case 'long':
        return this.startLong((el.dataset.lens as Lens) ?? null);
      case 'l-read':
        return this.longRead(+el.dataset.a! === this.lsession[this.lk].dir);
      case 'l-skip':
        return this.longRead(false);
      case 'l-call':
        return this.lstep === 'call' && this.longCall(+el.dataset.a! as Ans);
      case 'l-show':
        return this.longCall(null);
      case 'l-next':
        return this.longNext();
    }
  }

  private onKey(e: KeyboardEvent) {
    if (this.root.hidden || e.metaKey || e.ctrlKey || e.altKey) return;
    if (this.lsession.length && this.lstep === 'call') {
      const a = ({ ArrowUp: 1, ArrowRight: 0, ArrowDown: -1 } as Record<string, Ans>)[e.key];
      if (a !== undefined) {
        e.preventDefault();
        this.longCall(a);
      }
      return;
    }
    if (!this.session.length) return;
    if (!this.answered) {
      const a = ({ ArrowUp: 1, ArrowRight: 0, ArrowDown: -1 } as Record<string, Ans>)[e.key];
      if (a !== undefined) {
        e.preventDefault();
        this.answer(a);
      }
    } else if (e.key === 'Enter' || e.key === ' ') {
      if ((e.target as HTMLElement).closest?.('button')) return;
      e.preventDefault();
      this.root.querySelector<HTMLElement>('[data-dr="next"]')?.click();
    }
  }
}

function until(t: number) {
  const m = Math.round((t - Date.now()) / 60e3);
  if (m < 60) return `in ${Math.max(1, m)} min`;
  const h = Math.round(m / 60);
  if (h < 36) return `in ${h} h`;
  return `in ${Math.round(h / 24)} days`;
}
