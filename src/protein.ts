/**
 * The market as a protein, drawn in line work with three.js.
 *
 * Primary structure: the 11 sectors as one chain, in economic-cycle order.
 * Secondary: each sector's stocks coil around it; a tight coil means they move as one.
 * Tertiary: the fold. Sectors that moved together sit close, opposites push apart,
 *   worked out from real correlations over the last 60 trading days.
 * Quaternary: bonds, credit, the dollar, commodities, fear and crypto as a second chain
 *   docking onto the first wherever they're linked.
 *
 * Pulses are today's real moves: a market that moved far more than usual flares, and
 * the pulse travels along links whose partner moved the way the link predicts.
 *
 * You can switch between the four structure levels, click any shape to open its
 * profile, and follow a short guide that lights up each part as it explains it.
 */
import * as THREE from 'three';
import type { Level, MarketData } from './chartroom';
import { GUIDE_DONE_KEY } from './path';
import { loadCloses, type Closes } from './logbook';

/** One stock of an unfolded sector: how closely it moved with its sector fund, and where it sits. */
interface Member {
  t: string;
  name: string;
  sub: string;
  c: number;
  d1: number | null;
  dir: THREE.Vector3;
  r: number;
  at: THREE.Vector3;
}

/** Pearson correlation of two return series, skipping days either is missing. */
function pearson(a: (number | null)[], b: (number | null)[]) {
  const x: number[] = [], y: number[] = [];
  for (let k = 0; k < a.length; k++) if (a[k] != null && b[k] != null) (x.push(a[k]!), y.push(b[k]!));
  if (x.length < 20) return null;
  const mx = x.reduce((s, v) => s + v, 0) / x.length, my = y.reduce((s, v) => s + v, 0) / y.length;
  let sxy = 0, sxx = 0, syy = 0;
  for (let k = 0; k < x.length; k++) {
    sxy += (x[k] - mx) * (y[k] - my);
    sxx += (x[k] - mx) ** 2;
    syy += (y[k] - my) ** 2;
  }
  return sxx && syy ? sxy / Math.sqrt(sxx * syy) : null;
}

/** Daily returns from closes; the last `n` of them. */
function returns(c: (number | null)[] | undefined, n: number) {
  if (!c) return [];
  const r: (number | null)[] = [];
  for (let k = 1; k < c.length; k++) r.push(c[k] != null && c[k - 1] ? c[k]! / c[k - 1]! - 1 : null);
  return r.slice(-n);
}

const css = (v: string) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const isDark = () => document.documentElement.dataset.theme === 'dark' || (document.documentElement.dataset.theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const signed = (x: number | null | undefined, d = 1) => (x == null ? '–' : `${x >= 0 ? '+' : '−'}${Math.abs(x).toFixed(d)}%`);
const rho = (c: number) => `${c < 0 ? '−' : ''}${Math.abs(c).toFixed(2)}`;
const dir = (x: number | null | undefined) => (x == null ? '' : x > 0 ? 'up' : x < 0 ? 'down' : '');

export type Mode = 'primary' | 'secondary' | 'tertiary' | 'quaternary';
const MODES: [Mode, string, string][] = [
  ['primary', 'Primary', '1°'],
  ['secondary', 'Secondary', '2°'],
  ['tertiary', 'Tertiary', '3°'],
  ['quaternary', 'Quaternary', '4°'],
];
const GUIDE_KEY = 'atlas.protein.guide';
const LEAD_PTS = 28;
/** How far the camera sits at each level, as a share of the base distance. */
const ZOOM: Record<Mode, number> = { primary: 1.12, secondary: 0.74, tertiary: 0.92, quaternary: 1.06 };
const MODE_CAP: Record<Mode, string> = {
  primary: '1° Primary · the 11 sectors as one chain, in economic-cycle order',
  secondary: '2° Secondary · each sector’s stocks coil around it: tight when they move as one',
  tertiary: '3° Tertiary · the chain folded by 60-day correlation: close means together',
  quaternary: '4° Quaternary · bonds, the dollar, commodities, fear and crypto dock on',
};

/** Sub-industries the chain reactions use, and the sector each belongs to. */
const INDUSTRY_SECTOR: Record<string, string> = { JETS: 'XLI', ITB: 'XLY', KRE: 'XLF', SMH: 'XLK', QQQ: 'XLK' };

interface Palette {
  cyclical: number;
  sensitive: number;
  defensive: number;
  cross: number;
  together: number;
  opposite: number;
  spine: number;
  pulse: number;
  faint: THREE.Color;
}

function palette(): Palette {
  const hex = (v: string, fallback: string) => new THREE.Color(css(v) || fallback).getHex();
  const dark = isDark();
  return {
    cyclical: hex('--gold', '#d4a957'),
    sensitive: dark ? 0x5fc4c0 : 0x2a7f7b,
    defensive: dark ? 0xc29bd0 : hex('--plum', '#7a4a6a'),
    cross: dark ? 0x9aa6c8 : 0x4f5a7a,
    together: hex('--accent', '#84a8d4'),
    opposite: hex('--down', '#d56a50'),
    spine: hex('--ink-3', '#8c8270'),
    pulse: dark ? 0xffffff : 0x2a251f,
    // What a dimmed dot fades toward: black adds no light in dark mode; the card color hides it in light.
    faint: dark ? new THREE.Color(0x000000) : new THREE.Color(css('--card') || '#f8f3e7'),
  };
}

/** Index of pair (i, j), i < j, in an upper-triangle list. */
const pairIndex = (i: number, j: number, n: number): number => (i < j ? i * n - (i * (i + 1)) / 2 + (j - i - 1) : pairIndex(j, i, n));
const pairKey = (i: number, j: number) => (i < j ? `${i}-${j}` : `${j}-${i}`);

/**
 * A 3D layout where distance follows correlation. Each week starts from the previous
 * week's shape, so the fold changes smoothly instead of flipping around.
 */
export function foldAll(m: MarketData): THREE.Vector3[][] {
  const n = m.protein.nodes.length;
  const ns = m.protein.nodes.filter((k) => m.sectorKeys.includes(k)).length;
  let P: THREE.Vector3[] = [];
  for (let i = 0; i < n; i++) {
    const a = i * 2.1;
    P.push(new THREE.Vector3(Math.cos(a) * 4, (i < ns ? i - 5 : i - ns - 3) * 0.8, Math.sin(a) * 4 + (i < ns ? 0 : 3)));
  }
  const out: THREE.Vector3[][] = [];
  const F = P.map(() => new THREE.Vector3());
  const d = new THREE.Vector3();
  m.protein.weeks.forEach((w, wi) => {
    const iters = wi === 0 ? 900 : 160;
    for (let it = 0; it < iters; it++) {
      F.forEach((f) => f.set(0, 0, 0));
      for (let i = 0; i < n; i++)
        for (let j = i + 1; j < n; j++) {
          const c = w.corr[pairIndex(i, j, n)];
          d.subVectors(P[j], P[i]);
          const L = d.length() || 0.01;
          let rest = c > 0 ? 1.3 + (1 - c) * 5 : 5 + -c * 1.5;
          let k = 0.02 * (0.2 + Math.abs(c));
          // The chains themselves: neighbours on the backbone stay linked.
          if (j === i + 1 && (j < ns || i >= ns)) {
            rest = 1.5;
            k = 0.12;
          }
          d.multiplyScalar(((L - rest) * k) / L);
          F[i].add(d);
          F[j].sub(d);
        }
      P.forEach((p, i) => p.add(F[i].clampLength(0, 0.3)));
    }
    const c = new THREE.Vector3();
    P.forEach((p) => c.add(p));
    c.divideScalar(n);
    P = P.map((p) => p.clone().sub(c));
    out.push(P.map((p) => p.clone()));
  });
  // One scale for every week, so a tighter fold really looks tighter. It's set by the
  // main cluster, not the outliers (fear usually sits far from everything), and anything
  // far out is pulled gently in so it stays on screen.
  const radii = out.flatMap((ps) => ps.map((p) => p.length())).sort((a, b) => a - b);
  const s = 5.4 / (radii[Math.floor(radii.length * 0.8)] || 1);
  out.forEach((ps) =>
    ps.forEach((p) => {
      p.multiplyScalar(s);
      const L = p.length();
      if (L > 5.4) p.setLength(5.4 + (L - 5.4) * 0.25);
    }),
  );
  return out;
}

function circle(r: number, n = 64) {
  const p: number[] = [];
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2;
    p.push(Math.cos(a) * r, Math.sin(a) * r, 0);
  }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
}

const dotTexture = (() => {
  let t: THREE.CanvasTexture | null = null;
  return () => {
    if (t) return t;
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    g.fillStyle = '#fff';
    g.beginPath();
    g.arc(32, 32, 26, 0, Math.PI * 2);
    g.fill();
    return (t = new THREE.CanvasTexture(c));
  };
})();

interface Pulse {
  line: THREE.Line;
  head: THREE.Points;
  a: number;
  b: number;
  s: number;
}

/** Parts of the protein the guide lights up; everything else dims. */
interface Spotlight {
  nodes: number[];
  bonds?: [number, number][];
  spine?: boolean;
  cross?: boolean;
  atoms?: number[];
}

interface GuideStep {
  title: string;
  text: string;
  mode: Mode;
  spot: Spotlight;
  flare?: number;
}

const TRAIL = 14;
const H_DESK = 520;
const H_PHONE = 400;
const PANEL_W = 316;
const GUIDE_W = 340;

export class Protein {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private root = new THREE.Group();
  private folds: THREE.Vector3[][];
  private line: THREE.Vector3[];
  private cur: THREE.Vector3[];
  private n: number;
  private ns: number;
  private keys: string[];
  private week: number;
  /** Where a transition starts: the shape on screen when it began. */
  private start: THREE.Vector3[];
  private prevWeek: number;
  private t = 1;
  private pal = palette();
  private mode: Mode = 'quaternary';

  private nodes: THREE.Object3D[] = [];
  private nodeMats: { mat: THREE.LineBasicMaterial; base: number }[][] = [];
  private vis: number[];
  private rings: THREE.LineLoop[] = [];
  private flare: number[];
  private bonds: { line: THREE.Line; i: number; j: number; a: number }[] = [];
  private spine!: THREE.Line;
  private spineX!: THREE.Line;
  private spineVis = 1;
  private spineXVis = 1;
  private atoms!: { points: THREE.Points; owner: number[]; phase: number[]; radius: number[]; full: THREE.Color[]; vis: number[] };
  private ambient: { line: THREE.Line; head: THREE.Points; o: number; last: number }[] = [];
  private pulses: Pulse[] = [];
  private labels: HTMLElement[] = [];
  private tip: HTMLElement;
  private wrap: HTMLElement;
  private panel: HTMLElement;
  private guide: HTMLElement;
  private slider: HTMLInputElement;
  private weekLbl: HTMLElement;

  private raf = 0;
  private last = 0;
  private running = false;
  private visible = true;
  private time = 0;
  private drag: { x: number; y: number } | null = null;
  private moved = 0;
  private ry = 0.4;
  private rx = -0.18;
  private vy = 0.002;
  private hover = -1;
  private focus = -1;
  private spot: Spotlight | null = null;
  private step = -1;
  private steps: GuideStep[] = [];
  private playing = 0;
  private nextRipple = 3.5;
  private queued: { i: number; at: number }[] = [];
  private zBase = 18;
  private camPos = new THREE.Vector3(0, 0, 18);
  private camLook = new THREE.Vector3();
  private offset = 0;
  /** How far each node has turned, and how fast: faster for markets that swing more. */
  private turn: number[] = [];
  private spin: number[] = [];
  /** Each label's size, measured once, and the leader lines drawn when one is pushed aside. */
  private lsize: { w: number; h: number }[] = [];
  private leaders!: SVGSVGElement;
  /** Each label's chosen offset from its natural spot, and the offset it is drawn at (easing toward it). */
  private lpick: number[] = [];
  private ldraw: number[] = [];
  private capTimer = 0;
  /** The sector unfolded into its stocks, if any; `u` grows from 0 to 1 as it opens. */
  private unf: { i: number; list: Member[]; pts: THREE.Points; spokes: THREE.LineSegments; u: number; els: HTMLElement[]; shown: Member[]; html: string } | null = null;
  private unfToken = 0;
  private stockTip: Member | null = null;
  /** Leads: one market's move today lining up with another's tomorrow, drawn as a comet along an arc. */
  private leads: { a: number; b: number; c: number; h1: number; h2: number; line: THREE.Line; head: THREE.Points; vis: number; o: number }[] = [];
  private observer: IntersectionObserver;
  private onResize = () => this.resize();
  /** The loop stops while the tab is hidden; this picks it back up when you return. */
  private onVisible = () => {
    if (!document.hidden && this.running) this.resume();
  };
  private onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && this.focus >= 0) this.select(-1);
  };

  constructor(
    private host: HTMLElement,
    private m: MarketData,
    private level: Level,
  ) {
    this.keys = m.protein.nodes;
    this.n = this.keys.length;
    this.ns = this.keys.filter((k) => m.sectorKeys.includes(k)).length;
    this.flare = new Array(this.n).fill(0);
    this.vis = new Array(this.n).fill(1);
    this.folds = foldAll(m);
    // Spin speed from real volatility, on a log scale: junk bonds (3%) barely turn, the VIX (200%+) whirls.
    this.spin = this.keys.map((k) => {
      const v = m.assets[k]?.vol;
      if (!v) return 0.35;
      return 0.12 + Math.min(1, Math.max(0, Math.log(v / 4) / Math.log(25))) * 0.95;
    });
    this.turn = this.keys.map((_, i) => i * 0.7);
    this.week = this.prevWeek = this.folds.length - 1;
    this.line = this.lineLayout();
    this.cur = this.folds[this.week].map((p) => p.clone());
    this.start = this.cur.map((p) => p.clone());

    host.innerHTML = `
      <div class="pr-guide"></div>
      <div class="pr-stage"><svg class="pr-leaders" aria-hidden="true"></svg><p class="pr-cap" aria-live="polite"></p><div class="pr-tip" hidden></div></div>
      <aside class="pr-panel" hidden></aside>
      <div class="pr-controls">
        <div class="seg pr-modes" role="group" aria-label="Structure level">${MODES.map(([k, n, s]) => `<button data-mode="${k}" class="${k === this.mode ? 'active' : ''}" title="${n} structure"><span class="long">${n}</span><span class="short">${s}</span></button>`).join('')}</div>
        <button class="btn ghost small pr-play" aria-label="Replay the last year">▶ Replay the year</button>
        <input class="pr-week" type="range" min="0" max="${this.folds.length - 1}" step="1" value="${this.week}" aria-label="Week" />
        <span class="pr-week-lbl"></span>
      </div>
      <div class="pr-legend">
        <span class="pr-k cyc">◇ Cyclical</span><span class="pr-k sen">◇ Sensitive</span><span class="pr-k def">◇ Defensive</span><span class="pr-k crs">○ Other markets</span>
        <span class="pr-k tog">— together</span><span class="pr-k opp">— opposite</span><span class="pr-k spn">↻ faster spin = bigger swings</span>${m.protein.lead?.length ? '<span class="pr-k led">⇢ leads by a day</span>' : ''}
      </div>`;
    this.wrap = host.querySelector('.pr-stage')!;
    this.tip = host.querySelector('.pr-tip')!;
    this.leaders = host.querySelector('.pr-leaders')!;
    this.panel = host.querySelector('.pr-panel')!;
    this.guide = host.querySelector('.pr-guide')!;
    this.slider = host.querySelector('.pr-week')!;
    this.weekLbl = host.querySelector('.pr-week-lbl')!;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    this.wrap.prepend(this.renderer.domElement);
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
    this.scene.add(this.root);

    this.build();
    this.resize();
    this.camera.position.copy(this.camPos);
    this.setWeekLabel();
    this.bind();
    this.steps = this.guideSteps();
    let seen = false;
    try {
      seen = localStorage.getItem(GUIDE_KEY) === 'seen';
    } catch {}
    this.renderGuide(!seen);
    this.observer = new IntersectionObserver(([e]) => {
      this.visible = e.isIntersecting;
      if (this.visible && this.running) this.resume();
    });
    this.observer.observe(this.wrap);
    addEventListener('resize', this.onResize);
    addEventListener('keydown', this.onKey);
    document.addEventListener('visibilitychange', this.onVisible);
    if (seen) this.todaysFlares();
    this.resume();
  }

  // ---------- Data helpers ----------

  private name(i: number) {
    return this.m.assets[this.keys[i]]?.name ?? this.keys[i];
  }

  private corrNow(i: number, j: number, week = this.week) {
    return this.m.protein.weeks[week].corr[pairIndex(i, j, this.n)];
  }

  private sectorInfo(i: number) {
    return this.m.sectors.find((s) => s.key === this.keys[i]);
  }

  /** How many of its usual days today's move was, for each node. */
  private surprise(i: number) {
    const a = this.m.assets[this.keys[i]];
    if (!a?.d1 || !a.vol) return 0;
    return Math.abs(a.d1) / (a.vol / Math.sqrt(252));
  }

  /** The unfolded chain: sectors on one gently waving thread, in cycle order. */
  private lineLayout() {
    const fold = this.folds[this.folds.length - 1];
    return fold.map((p, i) =>
      i < this.ns ? new THREE.Vector3(-6.4 + (12.8 * i) / (this.ns - 1), Math.sin(i * 0.9) * 0.55, Math.cos(i * 0.9) * 0.55) : p.clone().multiplyScalar(1.6),
    );
  }

  // ---------- Building the scene ----------

  private colorOf(i: number) {
    if (i >= this.ns) return this.pal.cross;
    const g = this.m.assets[this.keys[i]]?.group;
    return g === 'cyclical' ? this.pal.cyclical : g === 'defensive' ? this.pal.defensive : this.pal.sensitive;
  }

  private blending() {
    return isDark() ? THREE.AdditiveBlending : THREE.NormalBlending;
  }

  private mat(color: number, opacity: number) {
    return new THREE.LineBasicMaterial({ color, transparent: true, opacity, blending: this.blending(), depthWrite: false });
  }

  private build() {
    const shapes = {
      sensitive: new THREE.IcosahedronGeometry(0.42, 0),
      cyclical: new THREE.OctahedronGeometry(0.46, 0),
      defensive: new THREE.TetrahedronGeometry(0.52, 0),
    };
    for (let i = 0; i < this.n; i++) {
      let o: THREE.Object3D;
      const mats: { mat: THREE.LineBasicMaterial; base: number }[] = [];
      if (i < this.ns) {
        const g = this.m.assets[this.keys[i]]?.group ?? 'sensitive';
        const mat = this.mat(this.colorOf(i), 0.95);
        o = new THREE.LineSegments(new THREE.EdgesGeometry(shapes[g]), mat);
        mats.push({ mat, base: 0.95 });
      } else {
        o = new THREE.Group();
        [0, 1, 2].forEach((k) => {
          const mat = this.mat(this.colorOf(i), 0.8);
          const r = new THREE.LineLoop(circle(0.34), mat);
          r.rotation.set(k * 1.05, k * 0.6, 0);
          o.add(r);
          mats.push({ mat, base: 0.8 });
        });
      }
      this.root.add(o);
      this.nodes.push(o);
      this.nodeMats.push(mats);
      const ring = new THREE.LineLoop(circle(1), this.mat(this.colorOf(i), 0));
      this.scene.add(ring);
      this.rings.push(ring);
      const lbl = document.createElement('div');
      lbl.className = 'pr-lbl';
      lbl.textContent = this.name(i);
      this.wrap.appendChild(lbl);
      this.labels.push(lbl);
    }

    // Every pair that isn't already joined by the backbone can carry a link.
    for (let i = 0; i < this.n; i++)
      for (let j = i + 1; j < this.n; j++) {
        if (j === i + 1 && (j < this.ns || i >= this.ns)) continue;
        const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(new Array(6).fill(0), 3));
        const line = new THREE.Line(g, this.mat(this.pal.together, 0));
        this.root.add(line);
        this.bonds.push({ line, i, j, a: 0 });
      }

    const spineGeo = (n: number) => new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    this.spine = new THREE.Line(spineGeo(220), this.mat(this.pal.spine, 0.6));
    this.spineX = new THREE.Line(spineGeo(90), this.mat(this.pal.cross, 0.5));
    this.root.add(this.spine, this.spineX);

    // Secondary structure: a coil of points per sector, one per few stocks, as tight as the sector is cohesive.
    const owner: number[] = [], phase: number[] = [], radius: number[] = [], full: THREE.Color[] = [];
    this.m.sectors.forEach((s) => {
      const i = this.keys.indexOf(s.key);
      if (i < 0) return;
      const count = Math.max(4, Math.min(14, Math.round(s.count / 6)));
      const r = 0.42 + (1 - (s.cohesion ?? 0.5)) * 1.3;
      for (let k = 0; k < count; k++) {
        owner.push(i);
        phase.push(k / count);
        radius.push(r);
        full.push(new THREE.Color(this.colorOf(i)));
      }
    });
    const ag = new THREE.BufferGeometry()
      .setAttribute('position', new THREE.BufferAttribute(new Float32Array(owner.length * 3), 3))
      .setAttribute('color', new THREE.BufferAttribute(new Float32Array(owner.length * 3), 3));
    const points = new THREE.Points(
      ag,
      new THREE.PointsMaterial({ size: 0.17, map: dotTexture(), vertexColors: true, transparent: true, opacity: 0.9, alphaTest: 0.1, depthWrite: false, blending: this.blending() }),
    );
    this.root.add(points);
    this.atoms = { points, owner, phase, radius, full, vis: owner.map(() => 1) };

    if (!reduced()) this.ambient = [0, 0.5].map((o) => ({ ...this.makePulse(this.pal.pulse), o, last: -1 }));

    for (const [a, b, c, h1, h2] of this.m.protein.lead ?? []) {
      if (a >= this.n || b >= this.n) continue;
      const color = c >= 0 ? this.pal.together : this.pal.opposite;
      const line = new THREE.Line(
        new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(LEAD_PTS * 3), 3)),
        new THREE.LineDashedMaterial({ color, dashSize: 0.18, gapSize: 0.12, transparent: true, opacity: 0, blending: this.blending(), depthWrite: false }),
      );
      const head = new THREE.Points(
        new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3)),
        new THREE.PointsMaterial({ size: 0.26, map: dotTexture(), color, transparent: true, opacity: 0, alphaTest: 0.1, depthWrite: false, blending: this.blending() }),
      );
      this.root.add(line, head);
      this.leads.push({ a, b, c, h1, h2, line, head, vis: 0, o: this.leads.length * 0.37 });
    }
  }

  private makePulse(color: number) {
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAIL * 3), 3));
    const line = new THREE.Line(g, this.mat(color, 0.9));
    const head = new THREE.Points(
      new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3)),
      new THREE.PointsMaterial({ size: 0.3, map: dotTexture(), color, transparent: true, alphaTest: 0.1, depthWrite: false, blending: this.blending() }),
    );
    this.root.add(line, head);
    return { line, head };
  }

  // ---------- Today's moves ----------

  /** On opening, today's three biggest surprises flare one after another. */
  private todaysFlares() {
    [...Array(this.n).keys()]
      .filter((i) => this.surprise(i) >= 1.5)
      .sort((a, b) => this.surprise(b) - this.surprise(a))
      .slice(0, 3)
      .forEach((i, k) => this.queued.push({ i, at: this.time + 0.5 + k * 0.9 }));
  }

  /**
   * Sends a pulse from one of today's standout movers along a strong link to a partner
   * that moved the way the link predicts (together: same direction; opposite: the other).
   */
  private ripple(from?: number) {
    const last = this.m.protein.weeks.length - 1;
    const movers = from != null ? [from] : [...Array(this.n).keys()].filter((i) => this.surprise(i) >= 1).sort((a, b) => this.surprise(b) - this.surprise(a)).slice(0, 4);
    const paths: [number, number][] = [];
    for (const a of movers) {
      if (!this.shown(a)) continue;
      const da = this.m.assets[this.keys[a]]?.d1;
      if (!da) continue;
      for (let b = 0; b < this.n; b++) {
        if (b === a || !this.shown(b)) continue;
        const c = this.corrNow(a, b, last);
        const db = this.m.assets[this.keys[b]]?.d1;
        if (Math.abs(c) < 0.5 || !db) continue;
        if (Math.sign(db) === Math.sign(c) * Math.sign(da)) paths.push([a, b]);
      }
    }
    if (!paths.length) return;
    const [a, b] = paths[Math.floor(Math.random() * paths.length)];
    this.flare[a] = Math.max(this.flare[a], 0.8);
    this.pulses.push({ ...this.makePulse(this.colorOf(a)), a, b, s: 0 });
  }

  // ---------- Structure levels, spotlight and focus ----------

  /** Whether a node belongs to the current structure level at all. */
  private shown(i: number) {
    return i < this.ns || this.mode === 'quaternary';
  }

  setMode(mode: Mode) {
    if (mode === this.mode) return;
    const wasLine = this.mode === 'primary';
    this.mode = mode;
    this.host.querySelectorAll<HTMLElement>('[data-mode]').forEach((b) => b.classList.toggle('active', b.dataset.mode === mode));
    if (this.focus >= 0 && !this.shown(this.focus)) this.select(-1);
    if (wasLine || mode === 'primary') this.retarget();
    // The camera flies to each level's distance; a small turn makes the move read as a fly-through.
    if (!reduced() && this.focus < 0) this.vy += mode === 'primary' ? 0 : 0.035;
    this.caption(MODE_CAP[mode]);
  }

  /** A one-line caption over the stage for a moment: what this level shows. */
  private caption(text: string) {
    const cap = this.host.querySelector<HTMLElement>('.pr-cap')!;
    cap.textContent = text;
    cap.classList.remove('on');
    void cap.offsetWidth;
    cap.classList.add('on');
    clearTimeout(this.capTimer);
    this.capTimer = window.setTimeout(() => cap.classList.remove('on'), 3200);
  }

  /** From elsewhere on the page: turn to a node by its key and open its profile. */
  show(key: string) {
    const i = this.keys.indexOf(key);
    if (i < 0) return;
    if (!this.shown(i)) this.setMode('quaternary');
    this.wrap.scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'center' });
    setTimeout(() => {
      this.select(i);
      this.flare[i] = 1;
    }, reduced() ? 0 : 420);
  }

  /** Starts a smooth move from wherever the shape is now to where it should be. */
  private retarget() {
    this.start = this.cur.map((p) => p.clone());
    this.t = 0;
  }

  private target() {
    return this.mode === 'primary' ? this.line : this.folds[this.week];
  }

  /** How visible each node should be right now, given the level, the guide and the focus. */
  private nodeTarget(i: number) {
    if (!this.shown(i)) return 0;
    if (this.spot) return this.spot.nodes.includes(i) || (this.spot.cross && i >= this.ns) ? 1 : 0.14;
    if (this.focus >= 0) return i === this.focus || Math.abs(this.corrNow(i, this.focus)) >= 0.5 ? 1 : 0.2;
    return 1;
  }

  private bondTarget(b: { i: number; j: number }, c: number) {
    if (this.mode === 'primary' || this.mode === 'secondary') return 0;
    if (!this.shown(b.i) || !this.shown(b.j)) return 0;
    const strong = Math.abs(c) < 0.45 ? 0 : Math.min(0.85, 0.12 + (Math.abs(c) - 0.45) * 1.5);
    if (this.spot) return this.spot.bonds?.some(([x, y]) => pairKey(x, y) === pairKey(b.i, b.j)) ? Math.max(strong, 0.75) : strong * 0.06;
    if (this.focus >= 0) {
      if (b.i !== this.focus && b.j !== this.focus) return strong * 0.05;
      return Math.abs(c) < 0.3 ? 0 : Math.min(0.9, 0.2 + (Math.abs(c) - 0.3) * 1.4);
    }
    if (this.hover >= 0) return b.i === this.hover || b.j === this.hover ? strong : strong * 0.15;
    return strong;
  }

  /** Leads show on the fold (3° and 4°); with a node open, only its own leads stay lit. */
  private leadTarget(L: { a: number; b: number }) {
    if (this.mode === 'primary' || this.mode === 'secondary' || !this.shown(L.a) || !this.shown(L.b)) return 0;
    if (this.spot) return this.spot.nodes.includes(L.a) && this.spot.nodes.includes(L.b) ? 0.9 : 0.04;
    if (this.focus >= 0) return L.a === this.focus || L.b === this.focus ? 1 : 0.05;
    if (this.hover >= 0) return L.a === this.hover || L.b === this.hover ? 1 : 0.25;
    return 0.6;
  }

  private atomTarget(owner: number) {
    if (this.mode === 'primary' || this.unf?.i === owner) return 0;
    if (this.spot) return this.spot.atoms?.includes(owner) ? 1 : 0.12;
    if (this.focus >= 0) return owner === this.focus ? 1 : 0.2;
    return 1;
  }

  /** Opens a node's profile and turns the view toward it; -1 closes it. */
  select(i: number) {
    if (i >= 0 && !this.shown(i)) return;
    if (this.step >= 0 && i >= 0) this.closeGuide(false);
    this.focus = i;
    if (this.unf && this.unf.i !== i) this.fold();
    this.stockTip = null;
    if (i >= 0 && i < this.ns && !this.unf) void this.unfold(i);
    if (i < 0) {
      this.panel.hidden = true;
      this.host.classList.remove('panel-open');
      return;
    }
    this.panel.innerHTML = this.profile(i);
    this.panel.hidden = false;
    this.panel.scrollTop = 0;
    this.host.classList.add('panel-open');
    this.flare[i] = Math.max(this.flare[i], 0.7);
    if (matchMedia('(max-width: 760px)').matches) this.panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  // ---------- The profile ----------

  private profile(i: number) {
    const a = this.m.assets[this.keys[i]];
    const adv = this.level === 'advanced';
    const beg = this.level === 'beginner';
    const isSector = i < this.ns;
    const s = this.sectorInfo(i);
    const kind = isSector
      ? `${(a.group ?? 'sensitive').replace(/^./, (c) => c.toUpperCase())} sector`
      : ({ bond: 'Bonds', credit: 'Credit', fx: 'Currency', commodity: 'Commodity', vol: 'Volatility', crypto: 'Crypto' } as Record<string, string>)[a.kind] ?? 'Market';
    const glyph = !isSector ? '○' : a.group === 'cyclical' ? '◆' : a.group === 'defensive' ? '▲' : '⬢';

    // Its links to every other node this week, strongest together first.
    const links = [...Array(this.n).keys()]
      .filter((j) => j !== i && this.shown(j))
      .map((j) => ({ j, c: this.corrNow(i, j) }))
      .sort((p, q) => q.c - p.c);
    const bars = links
      .map(
        (l) => `<button class="pr-bar" data-node="${l.j}">
          <span class="pr-bar-name">${esc(this.name(l.j))}</span>
          <span class="pr-bar-track"><span class="pr-bar-fill ${l.c >= 0 ? 'pos' : 'neg'}" style="${l.c >= 0 ? 'left:50%' : `left:${(50 + l.c * 50).toFixed(1)}%`};width:${(Math.abs(l.c) * 50).toFixed(1)}%"></span></span>
          <span class="pr-bar-val">${rho(l.c)}</span>
        </button>`,
      )
      .join('');

    // Over the year: how in step it was with the sectors, and the link that changed most.
    const W = this.m.protein.weeks;
    const peers = [...Array(this.ns).keys()].filter((j) => j !== i);
    const sync = W.map((_, wi) => peers.reduce((t, j) => t + this.corrNow(i, j, wi), 0) / peers.length);
    const lo = Math.min(...sync), hi = Math.max(...sync), span = hi - lo || 1;
    const pts = sync.map((v, k) => `${k ? 'L' : 'M'}${((k / (sync.length - 1)) * 196 + 2).toFixed(1)} ${(34 - ((v - lo) / span) * 30).toFixed(1)}`).join('');
    const changed = [...Array(this.n).keys()]
      .filter((j) => j !== i && this.shown(j))
      .map((j) => ({ j, from: this.corrNow(i, j, 0), to: this.corrNow(i, j, W.length - 1) }))
      .sort((p, q) => Math.abs(q.to - q.from) - Math.abs(p.to - p.from))[0];

    // Docking: sectors' strongest tie to the other markets, or the other way round.
    const dock = [...Array(this.n).keys()]
      .filter((j) => (isSector ? j >= this.ns : j < this.ns))
      .map((j) => ({ j, c: this.corrNow(i, j) }))
      .sort((p, q) => Math.abs(q.c) - Math.abs(p.c))
      .slice(0, 2);

    // Today's relevance: in-play stocks from this sector and chain reactions that touch it.
    const inPlay = this.m.inPlay.filter((p) => p.sector === this.keys[i]);
    const chains = this.m.chains.filter((c) => [c.from, c.to].some((k) => k === this.keys[i] || INDUSTRY_SECTOR[k] === this.keys[i]));
    const verdict = { held: 'held', broke: 'broke', quiet: 'was quiet' };

    const pos = isSector
      ? `Number ${i + 1} of ${this.ns} on the chain${i > 0 ? `, after ${esc(this.name(i - 1))}` : ''}${i < this.ns - 1 ? `${i > 0 ? ' and' : ','} before ${esc(this.name(i + 1))}` : ''}. ${
          i < 3
            ? 'An early-cycle sector: it tends to lead when the economy turns up.'
            : i < 6
              ? 'A mid-cycle sector: it tends to do well while growth is steady.'
              : i < 8
                ? 'A late-cycle sector: it tends to do well when the economy runs hot and prices rise.'
                : 'A defensive sector: people pile in when they expect a slowdown.'
        }`
      : 'Part of the second chain: the markets outside US stocks that push them around.';
    const cohesionWord = s?.cohesion == null ? '' : s.cohesion >= 0.65 ? 'move tightly as one block' : s.cohesion >= 0.5 ? 'mostly move together' : 'often go their own ways';

    return `
      <header class="pr-p-head">
        <span class="pr-p-glyph" style="color:#${new THREE.Color(this.colorOf(i)).getHexString()}">${glyph}</span>
        <div><h4>${esc(a.name)}</h4><p>${kind} · ${esc(a.long)}</p></div>
        <button class="pr-p-close" data-pr="close" aria-label="Close">×</button>
      </header>
      <div class="pr-p-today">
        <span><i>1d</i><b class="${dir(a.d1)}">${signed(a.d1)}</b></span>
        <span><i>1w</i><b class="${dir(a.d5)}">${signed(a.d5)}</b></span>
        <span><i>1m</i><b class="${dir(a.d20)}">${signed(a.d20)}</b></span>
        <span title="Yearly volatility: how much it usually swings. It sets how fast the shape spins."><i>vol ↻</i><b>${a.vol == null ? '–' : `${a.vol.toFixed(0)}%`}</b></span>
      </div>
      ${this.surprise(i) >= 1.5 ? `<p class="pr-p-note">Today’s move was about ${this.surprise(i).toFixed(1)}× its usual daily swing.</p>` : ''}

      <section><h5><span>1°</span> Primary · its place</h5><p>${pos}</p>${isSector && !beg ? `<button class="pr-p-link" data-scroll="cr-sector-${esc(this.keys[i])}">Its row in Sectors today ↓</button>` : ''}</section>

      ${
        isSector && s
          ? `<section><h5><span>2°</span> Secondary · its stocks</h5>
        <p>${s.count} stocks. They ${cohesionWord}${adv ? ` (cohesion ${s.cohesion?.toFixed(2)})` : ''}, and ${s.breadth}% of them rose today.</p>
        <p class="pr-p-tks"><em>Led</em>${s.leaders.map((x) => `<span><b>${x.t}</b> <i class="${dir(x.d1)}">${signed(x.d1)}</i></span>`).join('')}</p>
        <p class="pr-p-tks"><em>Lagged</em>${s.laggards.map((x) => `<span><b>${x.t}</b> <i class="${dir(x.d1)}">${signed(x.d1)}</i></span>`).join('')}</p>
        <div class="pr-unf">${this.unf?.i === i ? this.unf.html : i === this.focus ? '<p class="muted">Unfolding its stocks…</p>' : ''}</div></section>`
          : ''
      }

      <section><h5><span>3°</span> Tertiary · its links</h5>
        ${beg ? '<p>Bars to the right moved with it over the last 60 trading days, bars to the left moved against it. Tap one to jump there.</p>' : ''}
        <div class="pr-bars">${bars}</div>
        <div class="pr-year">
          <svg viewBox="0 0 200 36" preserveAspectRatio="none" aria-hidden="true"><path d="${pts}"/></svg>
          <p>${isSector ? 'How in step it was with the other sectors' : 'Its average link to the sectors'} over the year: ${Math.abs(sync[sync.length - 1] - sync[0]) < 0.05 ? 'about the same as a year ago' : sync[sync.length - 1] > sync[0] ? 'more than a year ago' : 'less than a year ago'} (${rho(sync[0])} → ${rho(sync[sync.length - 1])}).${changed ? ` Biggest change: its link with ${esc(this.name(changed.j))}, ${rho(changed.from)} → ${rho(changed.to)}.` : ''}</p>
        </div>
      </section>

      ${this.leadSection(i)}

      ${
        this.mode === 'quaternary' || !isSector
          ? `<section><h5><span>4°</span> Quaternary · docking</h5><p>${
              isSector
                ? `Its strongest ties to the other markets: ${dock.map((d) => `${esc(this.name(d.j))} (${d.c >= 0 ? 'together' : 'opposite'}, ${rho(d.c)})`).join(' and ')}.`
                : `It docks most onto ${dock.map((d) => `${esc(this.name(d.j))} (${d.c >= 0 ? 'together' : 'opposite'}, ${rho(d.c)})`).join(' and ')}.`
            }</p></section>`
          : ''
      }

      ${
        inPlay.length || chains.length
          ? `<section><h5>Today</h5>
        ${inPlay.map((p) => `<button class="pr-p-link" data-scroll="cr-card-${p.t}"><b>${p.t}</b> ${esc(p.name)} <i class="${dir(p.d1)}">${signed(p.d1)}</i> · in play ↓</button>`).join('')}
        ${chains.map((c) => `<p class="pr-p-chain">${esc(this.m.assets[c.from]?.name ?? c.from)} → ${esc(this.m.assets[c.to]?.name ?? c.to)}: the link ${verdict[c.week]} this week.</p>`).join('')}
      </section>`
          : ''
      }`;
  }

  /** Which way a lead goes, in words, with how much of the next day it explains. */
  private leadSection(i: number) {
    const all = this.m.protein.lead;
    if (!all) return '';
    const days = this.m.protein.leadDays ?? 250;
    const adv = this.level === 'advanced', beg = this.level === 'beginner';
    const mine = all.filter(([a, b]) => (a === i || b === i) && this.shown(a) && this.shown(b));
    const line = ([a, b, c, h1, h2]: number[]) => {
      const same = c >= 0;
      const text =
        a === i
          ? `When ${esc(this.name(a))} rose, <b>${esc(this.name(b))}</b> tended to ${same ? 'rise' : 'fall'} the next trading day${same ? ', and fall after it fell' : ', and rise after it fell'}.`
          : `It tended to follow <b>${esc(this.name(a))}</b> by a day: after ${esc(this.name(a))} rose, it ${same ? 'rose' : 'fell'} more often than not.`;
      const nums = beg ? '' : ` <span class="pr-lead-n">r ${rho(c)}${adv ? ` (${rho(h1)}, then ${rho(h2)} in each half)` : ''} · explains about ${Math.max(1, Math.round(c * c * 100))}% of the next day</span>`;
      return `<button class="pr-lead" data-node="${a === i ? b : a}"><span class="pr-lead-dir ${same ? 'pos' : 'neg'}">${a === i ? '→' : '←'}</span><span>${text}${nums}</span></button>`;
    };
    return `<section><h5><span>→</span> Leads and lags</h5>${
      mine.length
        ? `${mine.map(line).join('')}<p class="pr-p-note">Measured over the last ${days} trading days, and only kept because it held in both halves of that time and was clearly stronger than the other way round. A lean, not a signal: most of the next day is news nobody knew yet.</p>`
        : `<p>No reliable lead or lag. Over the last ${days} trading days its moves didn’t line up with any other market’s next day, and none lined up with its. That’s normal: most markets take in news the same day.</p>`
    }</section>`;
  }

  // ---------- The guide ----------

  private guideSteps(): GuideStep[] {
    const N = this.ns;
    const sectors = [...Array(N).keys()];
    const pairs: { i: number; j: number; c: number }[] = [];
    for (let i = 0; i < N; i++) for (let j = i + 1; j < N; j++) pairs.push({ i, j, c: this.corrNow(i, j) });
    pairs.sort((a, b) => b.c - a.c);
    const close = pairs[0], far = pairs[pairs.length - 1];
    const all: { i: number; j: number; c: number }[] = [];
    for (let i = 0; i < this.n; i++) for (let j = i + 1; j < this.n; j++) if (!(j === i + 1 && (j < N || i >= N))) all.push({ i, j, c: this.corrNow(i, j) });
    const pos = [...all].sort((a, b) => b.c - a.c).find((p) => p.i !== close.i || p.j !== close.j) ?? all[0];
    const neg = [...all].sort((a, b) => a.c - b.c)[0];
    const coh = this.m.sectors.filter((s) => s.cohesion != null && this.keys.includes(s.key)).sort((a, b) => b.cohesion! - a.cohesion!);
    const tight = this.keys.indexOf(coh[0].key), loose = this.keys.indexOf(coh[coh.length - 1].key);
    const cross = [...Array(this.n - N).keys()].map((k) => k + N);
    const dock = cross.flatMap((x) => sectors.map((s) => ({ x, s, c: this.corrNow(x, s) }))).sort((a, b) => Math.abs(b.c) - Math.abs(a.c))[0];
    const top = [...Array(this.n).keys()].sort((a, b) => this.surprise(b) - this.surprise(a))[0];
    const nm = (i: number) => `<b>${esc(this.name(i))}</b>`;
    const topMove = this.m.assets[this.keys[top]]?.d1;
    const lead = [...(this.m.protein.lead ?? [])].sort((a, b) => Math.abs(b[2]) - Math.abs(a[2]))[0];
    return [
      {
        title: 'Each shape is a sector',
        text: `The 11 shapes are the stock market’s sectors. The shape tells you its family: the 20-sided ones are <em>sensitive</em> (they swing with the economy and technology), the 8-sided ones <em>cyclical</em>, the pyramids <em>defensive</em> (people buy them when worried).`,
        mode: 'quaternary',
        spot: { nodes: sectors },
      },
      {
        title: 'Primary: the sequence',
        text: `Unfolded, the sectors sit on one thread in the order they tend to lead through an economic cycle: ${nm(0)} on the left leads early in a recovery, ${nm(N - 1)} on the right holds up best in a slowdown. That order is a convention; everything after this step is measured.`,
        mode: 'primary',
        spot: { nodes: sectors, spine: true },
      },
      {
        title: 'Secondary: the stocks',
        text: `The dots circling each shape are its stocks. A tight coil means they move as one block, like ${nm(tight)}. A loose coil means they go their own ways, like ${nm(loose)}. Open a sector and it unfolds into its real stocks, each placed by how closely it moves with the sector.`,
        mode: 'secondary',
        spot: { nodes: [tight, loose], atoms: [tight, loose], spine: true },
      },
      {
        title: 'Tertiary: distance means moving together',
        text: `Now it folds. The only thing distance shows is how closely two sectors moved over the last ${this.m.corrDays} trading days. ${nm(close.i)} and ${nm(close.j)} moved almost in lockstep (ρ ${rho(close.c)}), so they sit close. ${nm(far.i)} and ${nm(far.j)} barely moved together (ρ ${rho(far.c)}), so they sit apart. ρ runs from 1 (always together) to −1 (always opposite).`,
        mode: 'tertiary',
        spot: { nodes: [close.i, close.j, far.i, far.j], bonds: [[close.i, close.j]] },
      },
      {
        title: 'Lines are the strong links',
        text: `A line only appears when a link is strong. <span class="tog">Blue</span>: ${nm(pos.i)} and ${nm(pos.j)} usually move together (ρ ${rho(pos.c)}). <span class="opp">Orange</span>: ${nm(neg.i)} and ${nm(neg.j)} usually move opposite (ρ ${rho(neg.c)}).`,
        mode: 'quaternary',
        spot: { nodes: [pos.i, pos.j, neg.i, neg.j], bonds: [[pos.i, pos.j], [neg.i, neg.j]] },
      },
      {
        title: 'Quaternary: the other markets dock on',
        text: `The rings are a second chain: bonds, credit, the dollar, gold, oil, copper, fear and Bitcoin. Where they dock onto the sectors is intermarket analysis. The tightest dock right now: ${nm(dock.x)} and ${nm(dock.s)} (${dock.c >= 0 ? 'together' : 'opposite'}, ρ ${rho(dock.c)}).`,
        mode: 'quaternary',
        spot: { nodes: [...cross, dock.s], cross: true, bonds: [[dock.x, dock.s]] },
      },
      ...(lead
        ? [
            {
              title: 'Arrows: who moves first',
              text: `Almost every link is same-day: markets take in news together. A few lean a day ahead, drawn as a dashed arc with a dot running the way the lead goes. The clearest: after ${nm(lead[0])} rose, ${nm(lead[1])} tended to ${lead[2] >= 0 ? 'rise' : 'fall'} the next day (r ${rho(lead[2])}, about ${Math.max(1, Math.round(lead[2] * lead[2] * 100))}% of that next day). Only leads that held through both halves of the last ${this.m.protein.leadDays ?? 250} trading days are drawn.`,
              mode: 'quaternary' as Mode,
              spot: { nodes: [lead[0], lead[1]] },
            },
          ]
        : []),
      {
        title: 'Flashes are today’s surprises',
        text: `A shape flashes when it moved far more than usual: ${nm(top)} moved ${signed(topMove)} today, about ${this.surprise(top).toFixed(1)}× its usual daily swing. Pulses then travel to partners that moved the way their link predicts. Tap any shape to open its profile.`,
        mode: 'quaternary',
        spot: { nodes: [top] },
        flare: top,
      },
    ];
  }

  private guideButton() {
    return `<button class="pr-g-open" data-pr="guide-open"><span class="pr-g-q">?</span> How to read this</button>`;
  }

  private renderGuide(open: boolean) {
    if (!open) {
      this.guide.className = 'pr-guide';
      this.guide.innerHTML = this.guideButton();
      return;
    }
    const k = Math.max(0, this.step);
    const s = this.steps[k];
    this.guide.className = 'pr-guide open';
    this.guide.innerHTML = `<div class="pr-g-head"><span class="pr-g-lbl">How to read this · ${k + 1} of ${this.steps.length}</span><button class="pr-g-x" data-pr="guide-close" aria-label="Fold the guide">Fold ▴</button></div>
        <h4>${s.title}</h4>
        <p>${s.text}</p>
        <div class="pr-g-nav">
          <span class="pr-g-dots">${this.steps.map((_, n) => `<button data-pr="guide-go" data-step="${n}" class="${n === k ? 'on' : ''}" aria-label="Step ${n + 1}"></button>`).join('')}</span>
          ${k > 0 ? '<button class="btn ghost small" data-pr="guide-back">Back</button>' : ''}
          <button class="btn small primary" data-pr="${k === this.steps.length - 1 ? 'guide-done' : 'guide-next'}">${k === this.steps.length - 1 ? 'Got it' : 'Next'}</button>
        </div>`;
    this.goStep(k);
  }

  private goStep(k: number) {
    this.step = k;
    const s = this.steps[k];
    if (this.focus >= 0) this.select(-1);
    this.setMode(s.mode);
    this.spot = s.spot;
    if (s.flare != null) {
      this.flare[s.flare] = 1;
      setTimeout(() => this.ripple(s.flare), 700);
    }
  }

  /** Opens the guide at its first step (the welcome path's last step lands here). */
  openGuide() {
    this.step = 0;
    this.renderGuide(true);
    this.host.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  private closeGuide(rerender = true, finished = false) {
    if (finished)
      try {
        localStorage.setItem(GUIDE_DONE_KEY, '1');
      } catch {}
    this.step = -1;
    this.spot = null;
    this.setMode('quaternary');
    try {
      localStorage.setItem(GUIDE_KEY, 'seen');
    } catch {}
    if (rerender) this.renderGuide(false);
    else {
      this.guide.className = 'pr-guide';
      this.guide.innerHTML = this.guideButton();
    }
  }

  // ---------- Interaction ----------

  private bind() {
    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', (e) => {
      this.drag = { x: e.clientX, y: e.clientY };
      this.moved = 0;
      el.setPointerCapture(e.pointerId);
      this.wrap.classList.add('grabbing');
    });
    el.addEventListener('pointermove', (e) => {
      const r = el.getBoundingClientRect();
      if (this.drag) {
        const dx = e.clientX - this.drag.x, dy = e.clientY - this.drag.y;
        this.moved += Math.abs(dx) + Math.abs(dy);
        this.vy = dx * 0.004;
        this.ry += this.vy;
        this.rx = Math.max(-1.2, Math.min(1.2, this.rx + dy * 0.004));
        this.drag = { x: e.clientX, y: e.clientY };
      }
      if (e.pointerType === 'mouse') {
        const i = this.pick(e.clientX - r.left, e.clientY - r.top);
        this.setHover(i);
        if (i < 0) this.showStock(this.pickStock(e.clientX - r.left, e.clientY - r.top));
      }
    });
    const end = () => {
      this.drag = null;
      this.wrap.classList.remove('grabbing');
    };
    el.addEventListener('pointerup', (e) => {
      // A click or tap without a drag opens a profile, or closes it on empty space.
      if (this.moved < 6) {
        const r = el.getBoundingClientRect();
        const i = this.pick(e.clientX - r.left, e.clientY - r.top);
        this.setHover(-1);
        // A tap on one of the unfolded stocks names it instead of closing the sector.
        const st = i < 0 ? this.pickStock(e.clientX - r.left, e.clientY - r.top) : null;
        if (st) this.showStock(st, true);
        else this.select(i === this.focus ? -1 : i);
      }
      end();
    });
    el.addEventListener('pointercancel', end);
    el.addEventListener('pointerleave', () => {
      if (!this.drag) this.setHover(-1);
    });
    this.slider.addEventListener('input', () => {
      this.stopPlay();
      this.goWeek(+this.slider.value);
    });
    this.host.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      const mode = t.closest<HTMLElement>('[data-mode]');
      if (mode) {
        if (this.step >= 0) this.closeGuide();
        return this.setMode(mode.dataset.mode as Mode);
      }
      if (t.closest('.pr-play')) return this.playing ? this.stopPlay() : this.startPlay();
      const node = t.closest<HTMLElement>('[data-node]');
      if (node) return this.select(+node.dataset.node!);
      const scroll = t.closest<HTMLElement>('[data-scroll]');
      if (scroll) {
        const card = document.getElementById(scroll.dataset.scroll!);
        card?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        card?.classList.add('flash');
        setTimeout(() => card?.classList.remove('flash'), 1600);
        return;
      }
      const act = t.closest<HTMLElement>('[data-pr]')?.dataset.pr;
      if (act === 'close') this.select(-1);
      else if (act === 'guide-open') this.renderGuide(true);
      else if (act === 'guide-close') this.closeGuide();
      else if (act === 'guide-done') this.closeGuide(true, true);
      else if (act === 'guide-next') {
        this.step++;
        this.renderGuide(true);
      } else if (act === 'guide-back') {
        this.step--;
        this.renderGuide(true);
      } else if (act === 'guide-go') {
        this.step = +t.closest<HTMLElement>('[data-step]')!.dataset.step!;
        this.renderGuide(true);
      }
    });
    // Hovering a link bar in the profile lights that node in the 3D view.
    this.panel.addEventListener('pointerover', (e) => {
      const node = (e.target as HTMLElement).closest<HTMLElement>('[data-node]');
      this.setHover(node ? +node.dataset.node! : -1);
    });
    this.panel.addEventListener('pointerleave', () => this.setHover(-1));
  }

  private screen(i: number) {
    const v = this.nodes[i].getWorldPosition(new THREE.Vector3()).project(this.camera);
    const w = this.wrap.clientWidth, h = this.wrap.clientHeight;
    return { x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h, z: v.z };
  }

  private pick(x: number, y: number) {
    let best = -1, bd = 24;
    for (let i = 0; i < this.n; i++) {
      if (this.vis[i] < 0.3) continue;
      const s = this.screen(i);
      const d = Math.hypot(s.x - x, s.y - y);
      if (d < bd) (bd = d), (best = i);
    }
    return best;
  }

  private setHover(i: number) {
    if (i === this.hover) return;
    this.hover = i;
    if (i >= 0) this.stockTip = null;
    this.wrap.classList.toggle('pointing', i >= 0);
    if (i < 0 || i === this.focus) {
      this.tip.hidden = true;
      return;
    }
    const a = this.m.assets[this.keys[i]];
    const links = [...Array(this.n).keys()]
      .filter((j) => j !== i && this.shown(j))
      .map((j) => ({ j, c: this.corrNow(i, j) }))
      .sort((p, q) => q.c - p.c);
    const adv = this.level === 'advanced';
    const together = links.slice(0, 3);
    const opposite = links.filter((l) => l.c < -0.2).slice(-2).reverse();
    const move = a.kind === 'rate' && a.bp1 != null ? `${a.bp1 >= 0 ? '+' : '−'}${Math.abs(a.bp1)} bp` : signed(a.d1);
    this.tip.innerHTML = `<b>${esc(a.name)}</b> <span class="${dir(a.d1)}">${move}</span>${this.week === this.folds.length - 1 ? ' today' : ''}
      <span class="pr-tip-row">Moves with: ${together.map((l) => `${esc(this.name(l.j))}${adv ? ` ${rho(l.c)}` : ''}`).join(', ')}</span>
      ${opposite.length ? `<span class="pr-tip-row">Opposite: ${opposite.map((l) => `${esc(this.name(l.j))}${adv ? ` ${rho(l.c)}` : ''}`).join(', ')}</span>` : ''}
      <span class="pr-tip-row pr-tip-hint">Click for its profile</span>`;
    this.tip.hidden = false;
  }

  private goWeek(w: number) {
    if (w === this.week) return;
    this.prevWeek = this.week;
    this.week = w;
    if (this.mode !== 'primary') this.retarget();
    this.slider.value = String(w);
    this.setWeekLabel();
    if (this.focus >= 0) {
      const top = this.panel.scrollTop;
      this.panel.innerHTML = this.profile(this.focus);
      this.panel.scrollTop = top;
    }
  }

  private setWeekLabel() {
    const d = this.m.protein.weeks[this.week].date;
    const label = new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    this.weekLbl.textContent = this.week === this.folds.length - 1 ? `Now · ${label}` : `Week of ${label}`;
  }

  private startPlay() {
    if (this.step >= 0) this.closeGuide();
    if (this.mode === 'primary') this.setMode('quaternary');
    if (this.week === this.folds.length - 1) this.goWeek(0);
    this.host.querySelector('.pr-play')!.textContent = '❚❚ Pause';
    this.playing = window.setInterval(() => {
      if (this.week >= this.folds.length - 1) return this.stopPlay();
      this.goWeek(this.week + 1);
    }, 420);
  }

  private stopPlay() {
    if (!this.playing) return;
    clearInterval(this.playing);
    this.playing = 0;
    this.host.querySelector('.pr-play')!.textContent = '▶ Replay the year';
  }

  // ---------- Each frame ----------

  private frame = () => {
    this.raf = 0;
    if (!this.running || !this.visible || document.hidden) return;
    // Real elapsed time, so the motion runs at the same speed on a slow phone as on a fast laptop.
    const now = performance.now();
    const dt = this.last ? Math.min(0.05, (now - this.last) / 1000) : 0.016;
    this.last = now;
    this.time += dt;
    const ease = (x: number) => 1 - (1 - x) ** 3;
    // Eases a value toward its target; k is the share covered per 60th of a second.
    const near = (from: number, to: number, k = 0.12) => from + (to - from) * (1 - (1 - k) ** (dt * 60));
    if (this.t < 1) this.t = Math.min(1, this.t + dt / (this.playing ? 0.38 : 0.9));
    const e = ease(this.t);
    const to = this.target();
    for (let i = 0; i < this.n; i++) this.cur[i].lerpVectors(this.start[i], to[i], e);
    const P = this.cur;
    const still = reduced();

    const spine = new THREE.CatmullRomCurve3(P.slice(0, this.ns));
    const crossCurve = new THREE.CatmullRomCurve3(P.slice(this.ns));
    const writeCurve = (line: THREE.Line, curve: THREE.CatmullRomCurve3) => {
      const pos = line.geometry.attributes.position as THREE.BufferAttribute;
      curve.getPoints(pos.count - 1).forEach((p, k) => pos.setXYZ(k, p.x, p.y, p.z));
      pos.needsUpdate = true;
    };
    writeCurve(this.spine, spine);
    writeCurve(this.spineX, crossCurve);
    this.spineVis = near(this.spineVis, this.spot ? (this.spot.spine ? 1 : 0.15) : this.focus >= 0 ? 0.35 : 1);
    this.spineXVis = near(this.spineXVis, this.mode !== 'quaternary' ? 0 : this.spot ? (this.spot.cross ? 1 : 0.1) : this.focus >= 0 ? 0.3 : 1);
    (this.spine.material as THREE.LineBasicMaterial).opacity = (this.mode === 'primary' ? 0.95 : 0.6) * this.spineVis;
    (this.spineX.material as THREE.LineBasicMaterial).opacity = 0.5 * this.spineXVis;
    this.spineX.visible = this.spineXVis > 0.02;

    this.nodes.forEach((o, i) => {
      this.vis[i] = near(this.vis[i], this.nodeTarget(i));
      o.visible = this.vis[i] > 0.02;
      this.nodeMats[i].forEach(({ mat, base }) => (mat.opacity = base * this.vis[i]));
      o.position.copy(P[i]);
      if (!still) {
        this.turn[i] += dt * this.spin[i];
        o.rotation.y = this.turn[i];
        o.rotation.x = this.turn[i] * 0.55;
      }
      o.scale.setScalar(1 + this.flare[i] * 0.8 + (i === this.hover || i === this.focus ? 0.4 : 0));
    });

    const A = this.atoms;
    const ap = A.points.geometry.attributes.position as THREE.BufferAttribute;
    const ac = A.points.geometry.attributes.color as THREE.BufferAttribute;
    const pm = A.points.material as THREE.PointsMaterial;
    pm.size = near(pm.size, this.mode === 'secondary' ? 0.26 : 0.17);
    const col = new THREE.Color();
    for (let k = 0; k < A.owner.length; k++) {
      const o = A.owner[k];
      const c = P[o], a = A.phase[k] * Math.PI * 2 + (still ? 0 : this.time * 0.45), r = A.radius[k] * (this.mode === 'secondary' ? 1.35 : 1);
      ap.setXYZ(k, c.x + Math.cos(a) * r, c.y + (A.phase[k] - 0.5) * 0.7, c.z + Math.sin(a) * r);
      A.vis[k] = near(A.vis[k], this.atomTarget(o));
      col.copy(this.pal.faint).lerp(A.full[k], A.vis[k]);
      ac.setXYZ(k, col.r, col.g, col.b);
    }
    ap.needsUpdate = true;
    ac.needsUpdate = true;
    if (this.unf) this.drawUnfold(P, dt, still);

    const cA = this.m.protein.weeks[this.prevWeek].corr;
    const cB = this.m.protein.weeks[this.week].corr;
    for (const b of this.bonds) {
      const k = pairIndex(b.i, b.j, this.n);
      const c = cA[k] + (cB[k] - cA[k]) * e;
      const pos = b.line.geometry.attributes.position as THREE.BufferAttribute;
      pos.setXYZ(0, P[b.i].x, P[b.i].y, P[b.i].z);
      pos.setXYZ(1, P[b.j].x, P[b.j].y, P[b.j].z);
      pos.needsUpdate = true;
      const lm = b.line.material as THREE.LineBasicMaterial;
      lm.color.setHex(c >= 0 ? this.pal.together : this.pal.opposite);
      const want = this.bondTarget(b, c);
      b.a = near(b.a, want + (want > 0 ? Math.max(this.flare[b.i], this.flare[b.j]) * 0.15 : 0));
      lm.opacity = b.a;
      b.line.visible = b.a > 0.01;
    }

    // Leads: a dashed arc from leader to follower, with a comet running the way the lead goes.
    for (const L of this.leads) {
      const A = P[L.a], B = P[L.b];
      const mid = A.clone().add(B).multiplyScalar(0.5);
      const side = new THREE.Vector3().subVectors(B, A).cross(new THREE.Vector3(0, 1, 0));
      if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
      mid.add(side.normalize().multiplyScalar(A.distanceTo(B) * 0.22));
      const curve = new THREE.QuadraticBezierCurve3(A, mid, B);
      const pos = L.line.geometry.attributes.position as THREE.BufferAttribute;
      curve.getPoints(LEAD_PTS - 1).forEach((q, k) => pos.setXYZ(k, q.x, q.y, q.z));
      pos.needsUpdate = true;
      L.line.computeLineDistances();
      L.vis = near(L.vis, this.leadTarget(L));
      const u = still ? 0.5 : (this.time * 0.32 + L.o) % 1;
      const h = curve.getPoint(u);
      (L.head.geometry.attributes.position as THREE.BufferAttribute).setXYZ(0, h.x, h.y, h.z);
      L.head.geometry.attributes.position.needsUpdate = true;
      (L.line.material as THREE.LineDashedMaterial).opacity = 0.75 * L.vis;
      // The comet fades in at the leader and out at the follower, so its direction reads at a glance.
      (L.head.material as THREE.PointsMaterial).opacity = L.vis * Math.sin(Math.PI * u);
      L.line.visible = L.head.visible = L.vis > 0.02;
    }

    // The heartbeat along the backbone: it lights each sector as it passes.
    for (const p of this.ambient) {
      const u = (this.time * 0.06 + p.o) % 1;
      const pos = p.line.geometry.attributes.position as THREE.BufferAttribute;
      for (let k = 0; k < TRAIL; k++) {
        const q = spine.getPoint(Math.max(0, u - k * 0.008));
        pos.setXYZ(k, q.x, q.y, q.z);
      }
      pos.needsUpdate = true;
      const h = spine.getPoint(u);
      (p.head.geometry.attributes.position as THREE.BufferAttribute).setXYZ(0, h.x, h.y, h.z);
      p.head.geometry.attributes.position.needsUpdate = true;
      (p.line.material as THREE.LineBasicMaterial).opacity = 0.9 * this.spineVis;
      (p.head.material as THREE.PointsMaterial).opacity = this.spineVis;
      const seg = Math.round(u * (this.ns - 1));
      if (Math.abs(u * (this.ns - 1) - seg) < 0.05 && seg !== p.last) {
        p.last = seg;
        if (this.vis[seg] > 0.5) this.flare[seg] = Math.max(this.flare[seg], 0.35);
      }
    }

    for (let q = this.queued.length - 1; q >= 0; q--)
      if (this.time >= this.queued[q].at) {
        this.flare[this.queued[q].i] = 1;
        this.queued.splice(q, 1);
      }

    // Today's ripples, one every few seconds, on the latest fold, when nothing else has the stage.
    if (!still && !this.spot && this.focus < 0 && this.mode !== 'primary' && this.week === this.folds.length - 1 && (this.nextRipple -= dt) <= 0) {
      this.nextRipple = 2.6 + Math.random() * 1.6;
      this.ripple();
    }
    for (let n = this.pulses.length - 1; n >= 0; n--) {
      const J = this.pulses[n];
      J.s += dt;
      const u = Math.min(1, J.s / 1.1);
      const pos = J.line.geometry.attributes.position as THREE.BufferAttribute;
      const q = new THREE.Vector3();
      for (let k = 0; k < TRAIL; k++) {
        q.lerpVectors(P[J.a], P[J.b], Math.max(0, u - k * 0.025));
        pos.setXYZ(k, q.x, q.y, q.z);
      }
      pos.needsUpdate = true;
      q.lerpVectors(P[J.a], P[J.b], u);
      (J.head.geometry.attributes.position as THREE.BufferAttribute).setXYZ(0, q.x, q.y, q.z);
      J.head.geometry.attributes.position.needsUpdate = true;
      if (u >= 1) {
        this.flare[J.b] = 1;
        this.root.remove(J.line, J.head);
        J.line.geometry.dispose();
        J.head.geometry.dispose();
        this.pulses.splice(n, 1);
      }
    }

    const wp = new THREE.Vector3();
    this.rings.forEach((r, i) => {
      this.nodes[i].getWorldPosition(wp);
      r.position.copy(wp);
      r.lookAt(this.camera.position);
      r.scale.setScalar(0.5 + (1 - this.flare[i]) * 0.9);
      (r.material as THREE.LineBasicMaterial).opacity = this.flare[i] ** 1.5 * 0.85 * this.vis[i];
      this.flare[i] *= 0.968 ** (dt * 60);
    });

    // Turning: free spin normally; the unfolded chain settles face-on; a focused node stops the spin.
    if (!this.drag) {
      this.vy *= 0.96 ** (dt * 60);
      if (this.mode === 'primary') {
        const face = Math.round(this.ry / (Math.PI * 2)) * Math.PI * 2;
        this.ry = near(this.ry, face, 0.05);
        this.rx = near(this.rx, -0.12, 0.05);
      } else this.ry += (this.vy + (still || this.focus >= 0 || this.spot ? 0 : 0.0016)) * dt * 60;
    }
    this.root.rotation.set(this.rx, this.ry, 0);

    const w = this.wrap.clientWidth, h = this.wrap.clientHeight;
    // The camera leans in toward a focused node, and the view shifts clear of the profile panel.
    const look = new THREE.Vector3();
    // The unfolded chain is wide, so a narrow screen steps back to fit all of it.
    const want = new THREE.Vector3(0, 0, this.zBase * ZOOM[this.mode] * (this.mode === 'primary' && w < 560 ? 1.3 : 1));
    if (this.focus >= 0) {
      this.nodes[this.focus].getWorldPosition(look);
      want.set(look.x * 0.8, look.y * 0.8, look.z + this.zBase * (this.unf ? 0.95 : 0.75));
    }
    const glide = 1 - 0.94 ** (dt * 60);
    this.camPos.lerp(want, glide);
    this.camLook.lerp(look, glide);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
    // Positive: the profile panel covers the right, so shift left. Negative: the guide covers the left.
    const side = w <= 760 ? 0 : this.focus >= 0 ? PANEL_W : this.step >= 0 ? -GUIDE_W : 0;
    this.offset = near(this.offset, side, 0.1);
    if (this.offset > 0.5) this.camera.setViewOffset(w + this.offset, h, this.offset, 0, w, h);
    else if (this.offset < -0.5) this.camera.setViewOffset(w - this.offset, h, 0, 0, w, h);
    else this.camera.clearViewOffset();
    this.renderer.render(this.scene, this.camera);

    this.placeLabels(wp, dt);
    if (this.stockTip && !this.tip.hidden) {
      const v = this.root.localToWorld(this.stockTip.at.clone()).project(this.camera);
      const sx = ((v.x + 1) / 2) * w, sy = ((1 - v.y) / 2) * h;
      this.tip.style.transform = `translate(${Math.min(w - 250, Math.max(8, sx + 14)).toFixed(0)}px, ${(sy + 12).toFixed(0)}px)`;
    } else if (this.hover >= 0 && !this.tip.hidden) {
      const s = this.screen(this.hover);
      this.tip.style.transform = `translate(${Math.min(w - 250, Math.max(8, s.x + 16)).toFixed(0)}px, ${(s.y + 14).toFixed(0)}px)`;
    }
    this.raf = requestAnimationFrame(this.frame);
  };

  /**
   * Unfolds a sector into its real stocks. Each sits at a distance set by how closely it
   * moved with the sector fund over the same 60 trading days as the fold: near means in
   * step, far means it goes its own way. Stocks of one sub-industry sit side by side.
   */
  private async unfold(i: number) {
    const tok = ++this.unfToken;
    const [uni, c] = await Promise.all([import('../scripts/market-universe.json'), loadCloses() as Promise<Closes | null>]);
    if (tok !== this.unfToken || this.focus !== i || !c) {
      if (tok === this.unfToken && this.focus === i) this.setUnfoldNote('<p class="muted">Its stocks’ prices aren’t available right now.</p>');
      return;
    }
    const key = this.keys[i];
    const gics = this.m.assets[key]?.long;
    const D = this.m.corrDays;
    const fund = returns(c.c[key], D);
    const list: Member[] = [];
    for (const s of (uni.default ?? uni).stocks as { t: string; name: string; sector: string; sub: string }[]) {
      if (s.sector !== gics) continue;
      const cl = c.c[s.t];
      const r = pearson(returns(cl, D), fund);
      if (r == null || !cl) continue;
      const a = cl[cl.length - 2], b = cl[cl.length - 1];
      list.push({ t: s.t, name: s.name, sub: s.sub, c: r, d1: a && b ? (b / a - 1) * 100 : null, dir: new THREE.Vector3(), r: 0, at: new THREE.Vector3() });
    }
    if (list.length < 3) return this.setUnfoldNote('<p class="muted">Not enough of its stocks have 60 days of prices to unfold it.</p>');
    // A spiral over the sphere: neighbours on the spiral are neighbours in space, so a sub-industry stays together.
    list.sort((p, q) => p.sub.localeCompare(q.sub) || q.c - p.c);
    const n = list.length;
    list.forEach((mb, k) => {
      const y = 1 - (2 * (k + 0.5)) / n;
      const phi = Math.acos(y), th = Math.sqrt(n * Math.PI) * phi;
      mb.dir.set(Math.sin(phi) * Math.cos(th), y, Math.sin(phi) * Math.sin(th));
      mb.r = 0.8 + (1 - Math.max(-0.2, Math.min(1, mb.c))) * 2.3;
    });
    const col = new THREE.Color(this.colorOf(i));
    const cols = new Float32Array(n * 3), lcols = new Float32Array(n * 6);
    list.forEach((mb, k) => {
      const f = new THREE.Color().copy(this.pal.faint).lerp(col, 0.35 + 0.65 * Math.max(0, mb.c));
      cols.set([f.r, f.g, f.b], k * 3);
      lcols.set([col.r, col.g, col.b, f.r * 0.2, f.g * 0.2, f.b * 0.2], k * 6);
    });
    const pts = new THREE.Points(
      new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)).setAttribute('color', new THREE.BufferAttribute(cols, 3)),
      new THREE.PointsMaterial({ size: 0.2, map: dotTexture(), vertexColors: true, transparent: true, opacity: 0, alphaTest: 0.1, depthWrite: false, blending: this.blending() }),
    );
    const spokes = new THREE.LineSegments(
      new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 6), 3)).setAttribute('color', new THREE.BufferAttribute(lcols, 3)),
      new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, blending: this.blending(), depthWrite: false }),
    );
    this.root.add(spokes, pts);
    // Labels for the stocks most and least in step with the sector.
    const byC = [...list].sort((p, q) => q.c - p.c);
    const shown = [...byC.slice(0, 4), ...byC.slice(-3)].filter((mb, k, all) => all.indexOf(mb) === k);
    const els = shown.map((mb) => {
      const el = document.createElement('div');
      el.className = 'pr-lbl pr-stk';
      el.textContent = `${mb.t} ${mb.c.toFixed(2)}`;
      this.wrap.appendChild(el);
      return el;
    });
    // Sub-industries with at least three stocks: the tightest and the loosest, by average link.
    const subs = [...new Set(list.map((mb) => mb.sub))]
      .map((sub) => ({ sub, ms: list.filter((mb) => mb.sub === sub) }))
      .filter((g) => g.ms.length >= 3)
      .map((g) => ({ sub: g.sub, n: g.ms.length, avg: g.ms.reduce((s, mb) => s + mb.c, 0) / g.ms.length }))
      .sort((p, q) => q.avg - p.avg);
    const tk = (mb: Member) => `<span><b>${mb.t}</b> <i>${rho(mb.c)}</i></span>`;
    const html = `<p>Unfolded into its <b>${n}</b> stocks, each placed by how closely it moved with ${esc(this.name(i))} over the last ${D} trading days: near the shape means in step, far means it goes its own way. Stocks of one industry sit side by side. Point at one to name it.</p>
      <p class="pr-p-tks"><em>Most in step</em>${byC.slice(0, 3).map(tk).join('')}</p>
      <p class="pr-p-tks"><em>Own way</em>${byC.slice(-3).reverse().map(tk).join('')}</p>
      ${subs.length >= 2 ? `<p class="pr-p-note">Tightest group: ${esc(subs[0].sub)} (${subs[0].n} stocks, average ${rho(subs[0].avg)}). Loosest: ${esc(subs[subs.length - 1].sub)} (${subs[subs.length - 1].n}, ${rho(subs[subs.length - 1].avg)}).</p>` : ''}`;
    this.unf = { i, list, pts, spokes, u: 0, els, shown, html };
    this.lsize.length = this.lpick.length = this.ldraw.length = this.n;
    this.setUnfoldNote(html);
  }

  private setUnfoldNote(html: string) {
    const el = this.panel.querySelector<HTMLElement>('.pr-unf');
    if (el) el.innerHTML = html;
  }

  /** Folds the open sector back up. */
  private fold() {
    this.unfToken++;
    const u = this.unf;
    if (!u) return;
    this.root.remove(u.pts, u.spokes);
    u.pts.geometry.dispose();
    u.spokes.geometry.dispose();
    (u.pts.material as THREE.Material).dispose();
    (u.spokes.material as THREE.Material).dispose();
    u.els.forEach((el) => el.remove());
    this.unf = null;
    this.stockTip = null;
    this.lsize.length = this.lpick.length = this.ldraw.length = this.n;
  }

  private drawUnfold(P: THREE.Vector3[], dt: number, still: boolean) {
    const u = this.unf!;
    u.u = still ? 1 : Math.min(1, u.u + dt / 1.1);
    const e = 1 - (1 - u.u) ** 3;
    const c = P[u.i];
    const pp = u.pts.geometry.attributes.position as THREE.BufferAttribute;
    const sp = u.spokes.geometry.attributes.position as THREE.BufferAttribute;
    u.list.forEach((mb, k) => {
      mb.at.copy(mb.dir).multiplyScalar(mb.r * e).add(c);
      pp.setXYZ(k, mb.at.x, mb.at.y, mb.at.z);
      sp.setXYZ(k * 2, c.x, c.y, c.z);
      sp.setXYZ(k * 2 + 1, mb.at.x, mb.at.y, mb.at.z);
    });
    pp.needsUpdate = sp.needsUpdate = true;
    (u.pts.material as THREE.PointsMaterial).opacity = Math.min(1, e * 1.4);
    (u.spokes.material as THREE.LineBasicMaterial).opacity = 0.55 * e;
  }

  /** The unfolded stock nearest the pointer, within a few pixels. */
  private pickStock(x: number, y: number) {
    if (!this.unf || this.unf.u < 0.5) return null;
    const w = this.wrap.clientWidth, h = this.wrap.clientHeight;
    let best: Member | null = null, bd = 12;
    for (const mb of this.unf.list) {
      const v = this.root.localToWorld(mb.at.clone()).project(this.camera);
      const d = Math.hypot(((v.x + 1) / 2) * w - x, ((1 - v.y) / 2) * h - y);
      if (d < bd) (bd = d), (best = mb);
    }
    return best;
  }

  private showStock(mb: Member | null, pinned = false) {
    if (!mb) {
      if (this.stockTip && !pinned) {
        this.stockTip = null;
        if (this.hover < 0) this.tip.hidden = true;
      }
      return;
    }
    this.stockTip = mb;
    const inPlay = this.m.inPlay.some((p) => p.t === mb.t);
    this.tip.innerHTML = `<b>${esc(mb.t)}</b> ${esc(mb.name)} <span class="${dir(mb.d1)}">${signed(mb.d1)}</span>${this.week === this.folds.length - 1 ? ' today' : ''}
      <span class="pr-tip-row">${esc(mb.sub)}</span>
      <span class="pr-tip-row">Moved with ${esc(this.name(this.unf!.i))}: ${rho(mb.c)} over ${this.m.corrDays} days, ${mb.c >= 0.75 ? 'almost as one' : mb.c >= 0.5 ? 'mostly in step' : mb.c >= 0.25 ? 'loosely' : 'its own way'}</span>
      ${inPlay ? `<span class="pr-tip-row pr-tip-hint">In play today: its card is below</span>` : ''}`;
    this.tip.hidden = false;
    this.wrap.classList.add('pointing');
  }

  /**
   * Labels sit just above their shape; when two would overlap, the less important one steps
   * up or down to the nearest free spot, and a thin leader line runs back to its shape.
   * Lit and front-facing labels claim their spot first.
   */
  private placeLabels(wp: THREE.Vector3, dt: number) {
    const centre = this.camera.position.distanceTo(this.camLook);
    const items: { i: number; x: number; y: number; w: number; h: number; pri: number; ly: number; op: number; below: boolean }[] = [];
    for (let i = 0; i < this.n; i++) {
      const l = this.labels[i];
      if (!this.lsize[i]?.w) this.lsize[i] = { w: l.offsetWidth, h: l.offsetHeight };
      const s = this.screen(i);
      const back = this.camera.position.distanceTo(this.nodes[i].getWorldPosition(wp)) > centre + 2.5;
      const lit = i === this.hover || i === this.focus || (this.spot?.nodes.includes(i) ?? false) || (this.hover < 0 && !this.spot && this.focus < 0 && this.flare[i] > 0.4);
      l.classList.toggle('lit', lit);
      const op = this.vis[i] < 0.05 ? 0 : back ? Math.min(0.4, this.vis[i]) : Math.max(0.3, this.vis[i]);
      // On the unfolded chain, every other label sits below so neighbours don't collide.
      const below = this.mode === 'primary' && i < this.ns && i % 2 === 1;
      const { w, h } = this.lsize[i];
      // Flares pulse the shape, but its label stays put; only hover and focus (which grow it for good) move it.
      const gap = 15 * (i === this.hover || i === this.focus ? 1.4 : 1);
      items.push({ i, x: s.x, y: s.y, w, h, pri: (lit ? 4 : 0) + (back ? 0 : 2) + (i < this.ns ? 1 : 0) + op, ly: below ? s.y + gap : s.y - gap - h, op, below });
    }
    // The shapes themselves are obstacles too, so a label never sits on another shape.
    // The unfolded sector's most and least in-step stocks get labels too, below the shapes in priority.
    const els = [...this.labels, ...(this.unf?.els ?? [])];
    this.unf?.shown.forEach((mb, k) => {
      const i = this.n + k;
      const l = els[i];
      if (!this.lsize[i]?.w) this.lsize[i] = { w: l.offsetWidth, h: l.offsetHeight };
      const v = this.root.localToWorld(mb.at.clone()).project(this.camera);
      const w = this.wrap.clientWidth, h = this.wrap.clientHeight;
      const x = ((v.x + 1) / 2) * w, y = ((1 - v.y) / 2) * h;
      const op = this.unf!.u > 0.6 ? Math.min(1, (this.unf!.u - 0.6) * 2.5) : 0;
      items.push({ i, x, y, w: this.lsize[i].w, h: this.lsize[i].h, pri: 2.5 + mb.c, ly: y - 8 - this.lsize[i].h, op, below: false });
    });
    const placed: { x: number; y: number; w: number; h: number }[] = items.filter((x) => x.op > 0.2).map((x) => ({ x: x.x, y: x.y, w: 20, h: 20 }));
    const hits = (x: number, y: number, w: number, h: number, give = 0) => placed.some((p) => Math.abs(p.x - x) < (p.w + w) / 2 + 4 - give && Math.abs(p.y - y) < (p.h + h) / 2 + 1 - give);
    let svg = '';
    for (const it of items.filter((x) => x.op > 0).sort((a, b) => b.pri - a.pri)) {
      const nat = it.ly;
      // Keep last frame's spot while it's still free, so labels don't hop as the shape turns.
      const keep = this.lpick[it.i] ?? 0;
      let y = nat + keep;
      if (hits(it.x, y + it.h / 2, it.w, it.h, 4)) {
        y = nat;
        // Try the natural spot, then alternate steps away from the shape, then toward it.
        for (let k = 1; k <= 8 && hits(it.x, y + it.h / 2, it.w, it.h); k++) y = nat + (it.below ? 1 : -1) * Math.ceil(k / 2) * (it.h + 2) * (k % 2 ? 1 : -1);
        // A stock's label that finds no free spot steps out for now rather than overlap; shapes' labels always show.
        if (it.i >= this.n && hits(it.x, y + it.h / 2, it.w, it.h)) {
          it.op = 0;
          continue;
        }
      }
      this.lpick[it.i] = y - nat;
      // Draw it easing toward its spot rather than snapping there.
      const d = (this.ldraw[it.i] ??= y - nat);
      this.ldraw[it.i] = d + (y - nat - d) * (1 - 0.82 ** (dt * 60));
      y = nat + this.ldraw[it.i];
      placed.push({ x: it.x, y: y + it.h / 2, w: it.w, h: it.h });
      it.ly = y;
      const moved = Math.abs(y - nat) > it.h * 0.6;
      if (moved) svg += `<line x1="${it.x.toFixed(1)}" y1="${it.y.toFixed(1)}" x2="${it.x.toFixed(1)}" y2="${(y + (y > it.y ? 0 : it.h)).toFixed(1)}" style="opacity:${(it.op * 0.6).toFixed(2)}"/>`;
    }
    for (const it of items) {
      const l = els[it.i];
      l.style.transform = `translate(${(it.x - it.w / 2).toFixed(1)}px, ${it.ly.toFixed(1)}px)`;
      l.style.opacity = String(it.op);
    }
    this.leaders.innerHTML = svg;
  }

  // ---------- Lifecycle ----------

  private resize() {
    this.lsize = [];
    const w = this.wrap.clientWidth || this.host.clientWidth;
    const h = w < 560 ? H_PHONE : H_DESK;
    this.wrap.style.height = `${h}px`;
    this.host.style.setProperty('--stage-h', `${h}px`);
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    // Pull back on narrow screens so the whole fold fits.
    this.zBase = w < 560 ? 22 : 18;
    if (this.focus < 0) this.camPos.set(0, 0, this.zBase);
    this.camera.updateProjectionMatrix();
  }

  resume() {
    this.running = true;
    this.last = 0;
    if (!this.raf) this.raf = requestAnimationFrame(this.frame);
  }

  pause() {
    this.running = false;
    this.stopPlay();
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  applyTheme() {
    this.pal = palette();
    const blending = this.blending();
    this.scene.traverse((o) => {
      const mat = (o as THREE.Line).material as THREE.Material | undefined;
      if (mat) {
        mat.blending = blending;
        mat.needsUpdate = true;
      }
    });
    this.nodeMats.forEach((mats, i) => mats.forEach(({ mat }) => mat.color.setHex(this.colorOf(i))));
    this.rings.forEach((r, i) => (r.material as THREE.LineBasicMaterial).color.setHex(this.colorOf(i)));
    (this.spine.material as THREE.LineBasicMaterial).color.setHex(this.pal.spine);
    (this.spineX.material as THREE.LineBasicMaterial).color.setHex(this.pal.cross);
    this.atoms.full = this.atoms.owner.map((i) => new THREE.Color(this.colorOf(i)));
    this.ambient.forEach((p) => {
      (p.line.material as THREE.LineBasicMaterial).color.setHex(this.pal.pulse);
      (p.head.material as THREE.PointsMaterial).color.setHex(this.pal.pulse);
    });
    this.leads.forEach((L) => {
      const col = L.c >= 0 ? this.pal.together : this.pal.opposite;
      (L.line.material as THREE.LineDashedMaterial).color.setHex(col);
      (L.head.material as THREE.PointsMaterial).color.setHex(col);
    });
    if (this.focus >= 0) this.panel.innerHTML = this.profile(this.focus);
  }

  dispose() {
    this.fold();
    this.pause();
    this.observer.disconnect();
    removeEventListener('resize', this.onResize);
    removeEventListener('keydown', this.onKey);
    document.removeEventListener('visibilitychange', this.onVisible);
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      const mat = m.material as THREE.Material | undefined;
      mat?.dispose();
    });
    this.renderer.dispose();
    this.host.innerHTML = '';
  }
}
