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
import { answer, classify, type Bar, type Tag } from '../scripts/drill-read.mjs';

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
  log: { at: number; tag: Tag; ok: boolean }[];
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
  return { id, src, bars: bars.slice(0, show + ahead), line, show, ahead, tag: classify(vis, line), ...answer(bars, show, ahead), reveal };
}

// ---------- The cards ----------

const month = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });

type Rates = Map<Tag, { n: number; up: number; side: number; down: number }>;
let deckP: Promise<{ cards: Card[]; rates: Rates; sample: number }> | null = null;
function loadDeck() {
  deckP ??= fetch(`${base}drills/deck.json`)
    .then((r) => (r.ok ? r.json() : null))
    .then((d: { show: number; ahead: number; sample: number; rates: Record<Tag, { n: number; up: number; side: number; down: number }>; cards: { id: string; name: string; end: string; b: Bar[] }[] } | null) => ({
      cards: (d?.cards ?? []).map((x) => makeCard(x.id, 'deck', x.b, d!.show, d!.ahead, `${x.name} · ${month(x.end)}`)).filter((x): x is Card => !!x),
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

function record(st: Store, c: Card, ok: boolean) {
  const p = st.cards[c.id];
  const box = p ? (ok ? Math.min(p.box + 1, LEARNED) : 0) : ok ? 2 : 0;
  st.cards[c.id] = { box, due: Date.now() + WAIT[box], n: (p?.n ?? 0) + 1, right: (p?.right ?? 0) + (ok ? 1 : 0) };
  st.log.push({ at: Date.now(), tag: c.tag, ok });
  save(st);
  return box;
}

// ---------- Drawing ----------

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const signed = (x: number) => `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(1)}%`;
const word = (a: Ans | null) => (a === 1 ? 'up' : a === -1 ? 'down' : a === 0 ? 'sideways' : '');

function chart(c: Card, reveal: boolean) {
  const W = 400, H = 150;
  const bars = reveal ? c.bars : c.bars.slice(0, c.show);
  const total = c.show + c.ahead;
  const lo = Math.min(...bars.map((b) => b[2])), hi = Math.max(...bars.map((b) => b[1]));
  const y = (v: number) => (H - 6 - ((v - lo) / (hi - lo || 1)) * (H - 12)).toFixed(1);
  const w = W / total;
  const cut = c.show * w;
  let body: string;
  if (c.line) {
    const pts = (from: number, to: number) => bars.slice(from, to).map((b, i) => `${((from + i) * w + w / 2).toFixed(1)},${y(b[3])}`).join(' ');
    body = `<polyline class="dr-line" points="${pts(0, c.show)}" />${reveal ? `<polyline class="dr-line after ${c.move >= 0 ? 'up' : 'down'}" points="${pts(c.show - 1, bars.length)}" pathLength="1" />` : ''}`;
  } else {
    body = bars
      .map((b, i) => {
        const x = i * w + w / 2;
        const up = b[3] >= b[0];
        const top = y(Math.max(b[0], b[3])), bot = y(Math.min(b[0], b[3]));
        return `<g class="dr-bar ${up ? 'up' : 'down'}${i >= c.show ? ' after' : ''}" style="--i:${i - c.show}"><line x1="${x}" x2="${x}" y1="${y(b[1])}" y2="${y(b[2])}" /><rect x="${(x - w * 0.32).toFixed(1)}" y="${top}" width="${(w * 0.64).toFixed(1)}" height="${Math.max(1, +bot - +top).toFixed(1)}" /></g>`;
      })
      .join('');
  }
  const shade = reveal ? '' : `<rect class="dr-hidden" x="${cut}" y="0" width="${W - cut}" height="${H}" /><text class="dr-q" x="${cut + (W - cut) / 2}" y="${H / 2 + 6}" text-anchor="middle">?</text>`;
  return `<svg class="dr-chart${reveal ? ' revealed' : ''}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">${body}${shade}<line class="dr-cut" x1="${cut}" x2="${cut}" y1="0" y2="${H}" /></svg>`;
}

const SRC_LABEL: Record<Src, string> = { deck: 'Real chart', daily: 'Game of the Day miss', logbook: 'Logbook miss' };

function boxes(box: number) {
  return `<span class="dr-boxes" aria-label="Box ${Math.min(box + 1, 5)} of 5">${[0, 1, 2, 3, 4].map((i) => `<i class="${box >= LEARNED || i <= box ? 'on' : ''}"></i>`).join('')}</span>`;
}

const INTRO =
  'Each card is 40 real days of a real stock, disguised. You get five seconds: will it go up, down or sideways over the next days? Then the card turns over and shows what really happened, and which stock it was. Cards you miss come back within minutes; cards you get right come back later and later until they’re learned. Your Game of the Day misses and wrong Logbook calls join the deck on their own.';
const GRADING =
  'Sideways means it moved less than about half its normal swing for that many days, judged from how much this stock was moving in the chart. That cut puts roughly a third of moves in each answer, so pure guessing scores about 33%. Running out of time counts as a miss: this trains a first read, not a long study.';

// ---------- The page ----------

export class DrillsView {
  private all: Card[] = [];
  private rates: Rates = new Map();
  private session: Card[] = [];
  private k = 0;
  private results: { c: Card; ok: boolean; said: Ans | null }[] = [];
  private answered = false;
  private raf = 0;
  private left = SECONDS;
  private last = 0;
  private tag: Tag | null = null;

  constructor(private root: HTMLElement) {
    root.addEventListener('click', (e) => this.onClick(e));
    document.addEventListener('keydown', (e) => this.onKey(e));
    document.addEventListener('visibilitychange', () => (this.last = performance.now()));
  }

  async open() {
    this.stop();
    this.session = [];
    this.root.innerHTML = '<div class="dr-inner"><p class="muted dr-loading">Shuffling the deck…</p></div>';
    const [deck, misses] = await Promise.all([loadDeck(), missCards()]);
    this.all = [...misses, ...deck.cards];
    this.rates = deck.rates;
    this.home();
  }

  pause() {
    this.stop();
    if (this.session.length && !this.answered) this.home();
  }

  private stop() {
    cancelAnimationFrame(this.raf);
  }

  private home() {
    this.stop();
    this.session = [];
    const st = load();
    const now = Date.now();
    const due = this.all.filter((c) => dueOf(c, st, now)).length;
    const misses = this.all.filter((c) => c.src !== 'deck' && !st.cards[c.id]).length;
    const learned = Object.values(st.cards).filter((p) => p.box >= LEARNED).length;
    const rotating = Object.values(st.cards).filter((p) => p.box < LEARNED).length;
    const next = Object.values(st.cards).filter((p) => p.box < LEARNED && p.due > now).map((p) => p.due).sort((a, b) => a - b)[0];
    const byTag = new Map<Tag, { n: number; ok: number }>();
    for (const l of st.log) {
      const r = byTag.get(l.tag) ?? { n: 0, ok: 0 };
      r.n++;
      if (l.ok) r.ok++;
      byTag.set(l.tag, r);
    }
    const tags = (Object.keys(TAGS) as Tag[]).filter((t) => this.all.some((c) => c.tag === t));
    const weak = tags.map((t) => ({ t, ...(byTag.get(t) ?? { n: 0, ok: 0 }) })).filter((x) => x.n >= 5).sort((a, b) => a.ok / a.n - b.ok / b.n)[0];
    this.root.innerHTML = `<div class="dr-inner">
      <header class="dr-head">
        <p class="eyebrow">Practice · Drills</p>
        <h2>Read it in five seconds ${xpIcon('drills', INTRO)}</h2>
        ${xpBlock('drills', INTRO)}
      </header>
      <div class="dr-stats">
        <div class="dr-stat"><span class="dr-k">Due now</span><span class="dr-num">${due}</span><span class="dr-sub">${misses ? `${misses} from your misses` : next && !due ? `next ${until(next)}` : 'reviews waiting'}</span></div>
        <div class="dr-stat"><span class="dr-k">In rotation</span><span class="dr-num">${rotating}</span><span class="dr-sub">cards coming back</span></div>
        <div class="dr-stat"><span class="dr-k">Learned</span><span class="dr-num">${learned}</span><span class="dr-sub">of ${this.all.length} cards</span></div>
      </div>
      <div class="dr-start">
        <button class="btn primary dr-go" data-dr="start">Start ${SESSION} cards</button>
        ${weak && weak.ok / weak.n < 0.5 ? `<button class="btn" data-dr="start" data-tag="${weak.t}">Drill ${TAGS[weak.t].plural}: your weakest</button>` : ''}
      </div>
      <section class="dr-sec">
        <h3 class="dr-h">How you read each pattern ${xpIcon('drills-grading', GRADING)}</h3>
        ${xpBlock('drills-grading', GRADING)}
        <div class="dr-tags">${tags
          .map((t) => {
            const r = byTag.get(t);
            const enough = r && r.n >= 5;
            const pct = enough ? Math.round((r.ok / r.n) * 100) : null;
            return `<button class="dr-tag${enough ? '' : ' thin'}" data-dr="start" data-tag="${t}" title="${esc(TAGS[t].about)} Tap to drill only ${TAGS[t].plural}.">
              <span class="dr-tag-name">${TAGS[t].name}</span>
              <span class="dr-tag-bar"><i style="width:${pct ?? 0}%"></i><b style="left:33%"></b></span>
              <span class="dr-tag-num">${pct != null ? `${pct}%` : r ? `${r.n}/5` : 'new'}</span>
            </button>`;
          })
          .join('')}</div>
        <p class="muted small">The tick on each bar marks 33%, what guessing would score. A pattern’s score shows after 5 answers.</p>
      </section>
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
        <span class="dr-dots">${this.session.map((_, i) => `<i class="${i < this.k ? (this.results[i].ok ? 'ok' : 'miss') : i === this.k ? 'now' : ''}"></i>`).join('')}</span>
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
    const ok = a === c.ans;
    const box = record(load(), c, ok);
    this.results.push({ c, ok, said: a });
    const moved = c.ans === 0 ? `It moved only ${signed(c.move)}: sideways.` : `It ${c.move >= 0 ? 'rose' : 'fell'} ${Math.abs(c.move).toFixed(1)}%.`;
    const q = (s: string) => this.root.querySelector<HTMLElement>(s)!;
    q('.dr-verdict').textContent = a === null ? 'Time up' : ok ? 'Right' : 'Missed';
    q('.dr-verdict').className = `dr-verdict ${ok ? 'ok' : 'miss'}`;
    q('.dr-said').innerHTML = `${a === null ? 'No answer in time.' : `You said <b>${word(a)}</b>.`} ${moved}`;
    q('.dr-when').innerHTML = `${WAIT_TEXT[box]} ${boxes(box)}`;
    this.root.querySelector(`[data-a="${a}"]`)?.classList.add('picked');
    this.root.querySelector('.dr-flip')!.classList.add('turned', ok ? 'ok' : 'miss');
    setTimeout(() => q('.dr-next')?.focus({ preventScroll: true }), 700);
  }

  private summary() {
    const n = this.results.length;
    const right = this.results.filter((r) => r.ok).length;
    const missed = new Map<Tag, number>();
    for (const r of this.results) if (!r.ok) missed.set(r.c.tag, (missed.get(r.c.tag) ?? 0) + 1);
    const top = [...missed.entries()].sort((a, b) => b[1] - a[1]);
    this.session = [];
    this.root.innerHTML = `<div class="dr-inner dr-done">
      <p class="dr-k">Session done</p>
      <p class="dr-score"><span>${right}</span> of ${n}</p>
      <p class="muted">${right / n >= 0.6 ? 'Well clear of the 33% that guessing gets.' : right / n > 0.4 ? 'Better than guessing (33%). The misses come back soon.' : 'Close to what guessing gets (33%). That’s what the reviews are for.'}</p>
      <div class="dr-strip">${this.results.map((r, i) => `<i style="--n:${i}" class="${r.ok ? 'ok' : 'miss'}" title="${esc(TAGS[r.c.tag].name)}: ${r.ok ? 'right' : 'missed'}"></i>`).join('')}</div>
      ${top.length ? `<p>Missed most: ${top.slice(0, 2).map(([t, k]) => `<b>${TAGS[t].plural}</b> (${k})`).join(', ')}. They’re back in 10 minutes.</p>` : '<p>No misses. Every card moved to a later box.</p>'}
      <div class="dr-start">
        <button class="btn primary" data-dr="start"${this.tag ? ` data-tag="${this.tag}"` : ''}>Another ${SESSION}</button>
        <button class="btn" data-dr="quit">Back to Drills</button>
      </div>
    </div>`;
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
    }
  }

  private onKey(e: KeyboardEvent) {
    if (this.root.hidden || !this.session.length || e.metaKey || e.ctrlKey || e.altKey) return;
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
