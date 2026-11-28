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
 */
import * as THREE from 'three';
import type { Level, MarketData } from './chartroom';

const css = (v: string) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const isDark = () => document.documentElement.dataset.theme === 'dark' || (document.documentElement.dataset.theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

interface Palette {
  cyclical: number;
  sensitive: number;
  defensive: number;
  cross: number;
  together: number;
  opposite: number;
  spine: number;
  pulse: number;
}

function palette(): Palette {
  const hex = (v: string, fallback: string) => new THREE.Color(css(v) || fallback).getHex();
  const dark = isDark();
  return {
    cyclical: hex('--gold', '#d4a957'),
    sensitive: dark ? 0x5fc4c0 : 0x2a7f7b,
    defensive: hex('--plum', '#b58cc0') === 0x7a4a6a && dark ? 0xc29bd0 : hex('--plum', '#7a4a6a'),
    cross: dark ? 0x9aa6c8 : 0x4f5a7a,
    together: hex('--accent', '#84a8d4'),
    opposite: hex('--down', '#d56a50'),
    spine: hex('--ink-3', '#8c8270'),
    pulse: dark ? 0xffffff : 0x2a251f,
  };
}

/** Index of pair (i, j), i < j, in an upper-triangle list. */
const pairIndex = (i: number, j: number, n: number): number => (i < j ? i * n - (i * (i + 1)) / 2 + (j - i - 1) : pairIndex(j, i, n));

/**
 * A 3D layout where distance follows correlation. Each week starts from the previous
 * week's shape, so the fold changes smoothly instead of flipping around.
 */
function foldAll(m: MarketData): THREE.Vector3[][] {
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

const TRAIL = 14;
const H_DESK = 520;
const H_PHONE = 400;

export class Protein {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private root = new THREE.Group();
  private folds: THREE.Vector3[][];
  private cur: THREE.Vector3[];
  private n: number;
  private ns: number;
  private keys: string[];
  private week: number;
  /** Where a week-to-week transition starts: the shape on screen when it began. */
  private start: THREE.Vector3[];
  private prevWeek: number;
  private t = 1;
  private pal = palette();

  private nodes: THREE.Object3D[] = [];
  private rings: THREE.LineLoop[] = [];
  private flare: number[];
  private bonds: { line: THREE.Line; i: number; j: number }[] = [];
  private spine!: THREE.Line;
  private spineX!: THREE.Line;
  private atoms!: { points: THREE.Points; owner: number[]; phase: number[]; radius: number[] };
  private ambient: { line: THREE.Line; head: THREE.Points; o: number; last: number }[] = [];
  private pulses: Pulse[] = [];
  private labels: HTMLElement[] = [];
  private tip: HTMLElement;
  private wrap: HTMLElement;
  private slider: HTMLInputElement;
  private weekLbl: HTMLElement;

  private raf = 0;
  private running = false;
  private visible = true;
  private time = 0;
  private drag: { x: number; y: number } | null = null;
  private moved = 0;
  private ry = 0.4;
  private rx = -0.18;
  private vy = 0.002;
  private hover = -1;
  private playing = 0;
  private nextRipple = 3.5;
  private queued: { i: number; at: number }[] = [];
  private observer: IntersectionObserver;
  private onResize = () => this.resize();

  constructor(
    private host: HTMLElement,
    private m: MarketData,
    private level: Level,
  ) {
    this.keys = m.protein.nodes;
    this.n = this.keys.length;
    this.ns = this.keys.filter((k) => m.sectorKeys.includes(k)).length;
    this.flare = new Array(this.n).fill(0);
    this.folds = foldAll(m);
    this.week = this.prevWeek = this.folds.length - 1;
    this.cur = this.folds[this.week].map((p) => p.clone());
    this.start = this.cur.map((p) => p.clone());

    host.innerHTML = `
      <div class="pr-stage"><div class="pr-tip" hidden></div></div>
      <div class="pr-controls">
        <button class="btn ghost small pr-play" aria-label="Play the last year">▶ Replay the year</button>
        <input class="pr-week" type="range" min="0" max="${this.folds.length - 1}" step="1" value="${this.week}" aria-label="Week" />
        <span class="pr-week-lbl"></span>
      </div>
      <div class="pr-legend">
        <span class="pr-k cyc">◇ Cyclical</span><span class="pr-k sen">◇ Sensitive</span><span class="pr-k def">◇ Defensive</span><span class="pr-k crs">○ Other markets</span>
        <span class="pr-k tog">— together</span><span class="pr-k opp">— opposite</span>
      </div>`;
    this.wrap = host.querySelector('.pr-stage')!;
    this.tip = host.querySelector('.pr-tip')!;
    this.slider = host.querySelector('.pr-week')!;
    this.weekLbl = host.querySelector('.pr-week-lbl')!;

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio));
    this.wrap.prepend(this.renderer.domElement);
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
    this.camera.position.set(0, 0, 19);
    this.scene.add(this.root);

    this.build();
    this.resize();
    this.setWeekLabel();
    this.bind();
    this.observer = new IntersectionObserver(([e]) => {
      this.visible = e.isIntersecting;
      if (this.visible) this.resume();
    });
    this.observer.observe(this.wrap);
    addEventListener('resize', this.onResize);
    this.todaysFlares();
    this.resume();
  }

  // ---------- Building the scene ----------

  private colorOf(i: number) {
    if (i >= this.ns) return this.pal.cross;
    const g = this.m.assets[this.keys[i]]?.group;
    return g === 'cyclical' ? this.pal.cyclical : g === 'defensive' ? this.pal.defensive : this.pal.sensitive;
  }

  private mat(color: number, opacity: number) {
    return new THREE.LineBasicMaterial({ color, transparent: true, opacity, blending: isDark() ? THREE.AdditiveBlending : THREE.NormalBlending, depthWrite: false });
  }

  private build() {
    const shapes = {
      sensitive: new THREE.IcosahedronGeometry(0.42, 0),
      cyclical: new THREE.OctahedronGeometry(0.46, 0),
      defensive: new THREE.TetrahedronGeometry(0.52, 0),
    };
    for (let i = 0; i < this.n; i++) {
      let o: THREE.Object3D;
      if (i < this.ns) {
        const g = this.m.assets[this.keys[i]]?.group ?? 'sensitive';
        o = new THREE.LineSegments(new THREE.EdgesGeometry(shapes[g]), this.mat(this.colorOf(i), 0.95));
      } else {
        o = new THREE.Group();
        [0, 1, 2].forEach((k) => {
          const r = new THREE.LineLoop(circle(0.34), this.mat(this.colorOf(i), 0.8));
          r.rotation.set(k * 1.05, k * 0.6, 0);
          o.add(r);
        });
      }
      this.root.add(o);
      this.nodes.push(o);
      const ring = new THREE.LineLoop(circle(1), this.mat(this.colorOf(i), 0));
      this.scene.add(ring);
      this.rings.push(ring);
      const lbl = document.createElement('div');
      lbl.className = 'pr-lbl';
      lbl.textContent = this.m.assets[this.keys[i]]?.name ?? this.keys[i];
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
        this.bonds.push({ line, i, j });
      }

    const spineGeo = (n: number) => new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    this.spine = new THREE.Line(spineGeo(220), this.mat(this.pal.spine, 0.6));
    this.spineX = new THREE.Line(spineGeo(90), this.mat(this.pal.cross, 0.5));
    this.root.add(this.spine, this.spineX);

    // Secondary structure: a coil of points per sector, one per few stocks, as tight as the sector is cohesive.
    const owner: number[] = [], phase: number[] = [], radius: number[] = [], cols: number[] = [];
    this.m.sectors.forEach((s) => {
      const i = this.keys.indexOf(s.key);
      if (i < 0) return;
      const count = Math.max(4, Math.min(14, Math.round(s.count / 6)));
      const r = 0.42 + (1 - (s.cohesion ?? 0.5)) * 1.3;
      const c = new THREE.Color(this.colorOf(i));
      for (let k = 0; k < count; k++) {
        owner.push(i);
        phase.push(k / count);
        radius.push(r);
        cols.push(c.r, c.g, c.b);
      }
    });
    const ag = new THREE.BufferGeometry()
      .setAttribute('position', new THREE.BufferAttribute(new Float32Array(owner.length * 3), 3))
      .setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    const points = new THREE.Points(
      ag,
      new THREE.PointsMaterial({ size: 0.17, map: dotTexture(), vertexColors: true, transparent: true, opacity: 0.9, alphaTest: 0.1, depthWrite: false, blending: isDark() ? THREE.AdditiveBlending : THREE.NormalBlending }),
    );
    this.root.add(points);
    this.atoms = { points, owner, phase, radius };

    if (!reduced()) this.ambient = [0, 0.5].map((o) => ({ ...this.makePulse(this.pal.pulse), o, last: -1 }));
  }

  private makePulse(color: number) {
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAIL * 3), 3));
    const line = new THREE.Line(g, this.mat(color, 0.9));
    const head = new THREE.Points(
      new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(3), 3)),
      new THREE.PointsMaterial({ size: 0.3, map: dotTexture(), color, transparent: true, alphaTest: 0.1, depthWrite: false, blending: isDark() ? THREE.AdditiveBlending : THREE.NormalBlending }),
    );
    this.root.add(line, head);
    return { line, head };
  }

  // ---------- Today's moves ----------

  /** How many of its usual days today's move was, for each node. */
  private surprise(i: number) {
    const a = this.m.assets[this.keys[i]];
    if (!a?.d1 || !a.vol) return 0;
    return Math.abs(a.d1) / (a.vol / Math.sqrt(252));
  }

  /** On opening, today's three biggest surprises flare one after another. */
  private todaysFlares() {
    [...Array(this.n).keys()]
      .filter((i) => this.surprise(i) >= 1.5)
      .sort((a, b) => this.surprise(b) - this.surprise(a))
      .slice(0, 3)
      .forEach((i, k) => this.queued.push({ i, at: 0.5 + k * 0.9 }));
  }

  /**
   * Sends a pulse from one of today's standout movers along a strong link to a partner
   * that moved the way the link predicts (together: same direction; opposite: the other).
   */
  private ripple() {
    const w = this.m.protein.weeks[this.m.protein.weeks.length - 1];
    const movers = [...Array(this.n).keys()].filter((i) => this.surprise(i) >= 1).sort((a, b) => this.surprise(b) - this.surprise(a));
    const paths: [number, number][] = [];
    for (const a of movers.slice(0, 4)) {
      const da = this.m.assets[this.keys[a]].d1!;
      for (let b = 0; b < this.n; b++) {
        if (b === a) continue;
        const c = w.corr[pairIndex(a, b, this.n)];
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
      this.pick(e.clientX - r.left, e.clientY - r.top);
    });
    const end = () => {
      this.drag = null;
      this.wrap.classList.remove('grabbing');
    };
    el.addEventListener('pointerup', (e) => {
      // A tap without a drag picks a node on touch screens.
      if (this.moved < 6) {
        const r = el.getBoundingClientRect();
        this.pick(e.clientX - r.left, e.clientY - r.top);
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
    this.host.querySelector('.pr-play')!.addEventListener('click', () => (this.playing ? this.stopPlay() : this.startPlay()));
  }

  private screen(i: number) {
    const v = this.nodes[i].getWorldPosition(new THREE.Vector3()).project(this.camera);
    const w = this.wrap.clientWidth, h = this.wrap.clientHeight;
    return { x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h, z: v.z };
  }

  private pick(x: number, y: number) {
    let best = -1, bd = 22;
    for (let i = 0; i < this.n; i++) {
      const s = this.screen(i);
      const d = Math.hypot(s.x - x, s.y - y);
      if (d < bd) (bd = d), (best = i);
    }
    this.setHover(best);
  }

  private setHover(i: number) {
    if (i === this.hover) return;
    this.hover = i;
    if (i < 0) {
      this.tip.hidden = true;
      return;
    }
    const a = this.m.assets[this.keys[i]];
    const w = this.m.protein.weeks[this.week];
    const links = [...Array(this.n).keys()]
      .filter((j) => j !== i)
      .map((j) => ({ j, c: w.corr[pairIndex(i, j, this.n)] }))
      .sort((p, q) => q.c - p.c);
    const name = (j: number) => this.m.assets[this.keys[j]]?.name ?? this.keys[j];
    const fmt = (c: number) => `${c < 0 ? '−' : ''}${Math.abs(c).toFixed(2)}`;
    const together = links.slice(0, 3);
    const opposite = links.filter((l) => l.c < -0.2).slice(-2).reverse();
    const adv = this.level === 'advanced';
    const move = a.kind === 'rate' && a.bp1 != null ? `${a.bp1 >= 0 ? '+' : '−'}${Math.abs(a.bp1)} bp` : a.d1 == null ? '' : `${a.d1 >= 0 ? '+' : '−'}${Math.abs(a.d1).toFixed(1)}%`;
    this.tip.innerHTML = `<b>${a.name}</b> <span class="${(a.d1 ?? 0) >= 0 ? 'up' : 'down'}">${move}</span>${this.week === this.folds.length - 1 ? ' today' : ''}
      <span class="pr-tip-row">Moves with: ${together.map((l) => `${name(l.j)}${adv ? ` ${fmt(l.c)}` : ''}`).join(', ')}</span>
      ${opposite.length ? `<span class="pr-tip-row">Opposite: ${opposite.map((l) => `${name(l.j)}${adv ? ` ${fmt(l.c)}` : ''}`).join(', ')}</span>` : ''}`;
    this.tip.hidden = false;
  }

  private goWeek(w: number) {
    if (w === this.week) return;
    this.prevWeek = this.week;
    this.start = this.cur.map((p) => p.clone());
    this.week = w;
    this.t = 0;
    this.slider.value = String(w);
    this.setWeekLabel();
    if (this.hover >= 0) {
      const h = this.hover;
      this.hover = -1;
      this.setHover(h);
    }
  }

  private setWeekLabel() {
    const d = this.m.protein.weeks[this.week].date;
    const label = new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    this.weekLbl.textContent = this.week === this.folds.length - 1 ? `Now · ${label}` : `Week of ${label}`;
  }

  private startPlay() {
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
    const dt = 0.016;
    this.time += dt;
    const ease = (x: number) => 1 - (1 - x) ** 3;
    if (this.t < 1) this.t = Math.min(1, this.t + dt / 0.38);
    const e = ease(this.t);
    const to = this.folds[this.week];
    for (let i = 0; i < this.n; i++) this.cur[i].lerpVectors(this.start[i], to[i], e);
    const P = this.cur;

    const spine = new THREE.CatmullRomCurve3(P.slice(0, this.ns));
    const crossCurve = new THREE.CatmullRomCurve3(P.slice(this.ns));
    const writeCurve = (line: THREE.Line, curve: THREE.CatmullRomCurve3) => {
      const pos = line.geometry.attributes.position as THREE.BufferAttribute;
      curve.getPoints(pos.count - 1).forEach((p, k) => pos.setXYZ(k, p.x, p.y, p.z));
      pos.needsUpdate = true;
    };
    writeCurve(this.spine, spine);
    writeCurve(this.spineX, crossCurve);

    const still = reduced();
    this.nodes.forEach((o, i) => {
      o.position.copy(P[i]);
      if (!still) {
        o.rotation.y = this.time * (0.25 + (i % 3) * 0.12);
        o.rotation.x = this.time * 0.18;
      }
      o.scale.setScalar(1 + this.flare[i] * 0.8 + (i === this.hover ? 0.35 : 0));
    });

    const A = this.atoms, ap = A.points.geometry.attributes.position as THREE.BufferAttribute;
    for (let k = 0; k < A.owner.length; k++) {
      const c = P[A.owner[k]], a = A.phase[k] * Math.PI * 2 + (still ? 0 : this.time * 0.45), r = A.radius[k];
      ap.setXYZ(k, c.x + Math.cos(a) * r, c.y + (A.phase[k] - 0.5) * 0.7, c.z + Math.sin(a) * r);
    }
    ap.needsUpdate = true;

    const cA = this.m.protein.weeks[this.prevWeek].corr;
    const cB = this.m.protein.weeks[this.week].corr;
    for (const b of this.bonds) {
      const k = pairIndex(b.i, b.j, this.n);
      const c = cA[k] + (cB[k] - cA[k]) * e;
      const pos = b.line.geometry.attributes.position as THREE.BufferAttribute;
      pos.setXYZ(0, P[b.i].x, P[b.i].y, P[b.i].z);
      pos.setXYZ(1, P[b.j].x, P[b.j].y, P[b.j].z);
      pos.needsUpdate = true;
      const mat = b.line.material as THREE.LineBasicMaterial;
      mat.color.setHex(c >= 0 ? this.pal.together : this.pal.opposite);
      const lit = this.hover < 0 || b.i === this.hover || b.j === this.hover;
      const base = Math.abs(c) < 0.45 ? 0 : Math.min(0.85, 0.12 + (Math.abs(c) - 0.45) * 1.5);
      mat.opacity = (lit ? base : base * 0.15) + Math.max(this.flare[b.i], this.flare[b.j]) * base * 0.4;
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
      const seg = Math.round(u * (this.ns - 1));
      if (Math.abs(u * (this.ns - 1) - seg) < 0.05 && seg !== p.last) {
        p.last = seg;
        this.flare[seg] = Math.max(this.flare[seg], 0.35);
      }
    }

    for (let q = this.queued.length - 1; q >= 0; q--)
      if (this.time >= this.queued[q].at) {
        this.flare[this.queued[q].i] = 1;
        this.queued.splice(q, 1);
      }

    // Today's ripples, one every few seconds, on the latest fold only.
    if (!still && this.week === this.folds.length - 1 && (this.nextRipple -= dt) <= 0) {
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
      (r.material as THREE.LineBasicMaterial).opacity = this.flare[i] ** 1.5 * 0.85;
      this.flare[i] *= 0.968;
    });

    if (!this.drag) {
      this.vy *= 0.96;
      this.ry += this.vy + (still ? 0 : 0.0016);
    }
    this.root.rotation.set(this.rx, this.ry, 0);
    this.renderer.render(this.scene, this.camera);

    for (let i = 0; i < this.n; i++) {
      const s = this.screen(i);
      const l = this.labels[i];
      l.style.transform = `translate(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px) translate(-50%, -190%)`;
      const lit = this.hover < 0 ? this.flare[i] > 0.4 : i === this.hover;
      l.classList.toggle('lit', lit);
      l.classList.toggle('back', s.z > 0.985 || (this.hover >= 0 && i !== this.hover));
    }
    if (this.hover >= 0) {
      const s = this.screen(this.hover);
      const w = this.wrap.clientWidth;
      this.tip.style.transform = `translate(${Math.min(w - 250, Math.max(8, s.x + 16)).toFixed(0)}px, ${(s.y + 14).toFixed(0)}px)`;
    }
    this.raf = requestAnimationFrame(this.frame);
  };

  // ---------- Lifecycle ----------

  private resize() {
    const w = this.wrap.clientWidth || this.host.clientWidth;
    const h = w < 560 ? H_PHONE : H_DESK;
    this.wrap.style.height = `${h}px`;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    // Pull back on narrow screens so the whole fold fits.
    this.camera.position.z = w < 560 ? 22 : 18;
    this.camera.updateProjectionMatrix();
  }

  resume() {
    this.running = true;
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
    const blending = isDark() ? THREE.AdditiveBlending : THREE.NormalBlending;
    this.scene.traverse((o) => {
      const mat = (o as THREE.Line).material as THREE.Material | undefined;
      if (mat) {
        mat.blending = blending;
        mat.needsUpdate = true;
      }
    });
    this.nodes.forEach((o, i) => o.traverse((c) => ((c as THREE.Line).material as THREE.LineBasicMaterial | undefined)?.color?.setHex(this.colorOf(i))));
    this.rings.forEach((r, i) => (r.material as THREE.LineBasicMaterial).color.setHex(this.colorOf(i)));
    (this.spine.material as THREE.LineBasicMaterial).color.setHex(this.pal.spine);
    (this.spineX.material as THREE.LineBasicMaterial).color.setHex(this.pal.cross);
    const cols = this.atoms.points.geometry.attributes.color as THREE.BufferAttribute;
    this.atoms.owner.forEach((i, k) => {
      const c = new THREE.Color(this.colorOf(i));
      cols.setXYZ(k, c.r, c.g, c.b);
    });
    cols.needsUpdate = true;
    this.ambient.forEach((p) => {
      (p.line.material as THREE.LineBasicMaterial).color.setHex(this.pal.pulse);
      (p.head.material as THREE.PointsMaterial).color.setHex(this.pal.pulse);
    });
  }

  dispose() {
    this.pause();
    this.observer.disconnect();
    removeEventListener('resize', this.onResize);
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
