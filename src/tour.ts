/**
 * The welcome tour: one continuous camera pull-back through every scale of the app,
 * drawn in the Chart Room's line style and built from today's real data.
 *
 *   1. One candle: a real day of today's Game of the Day stock. Call the next one.
 *   2. One chart: that candle is the last of forty (the Simulator).
 *   3. One stock: the chart shrinks into a dot circling its real sector (Game of the Day).
 *   4. The market: the sector becomes one node of tonight's real fold (Chart Room).
 *   5. The world: a globe with the real financial centers around it all (War Room).
 *   6. The point, a level question, and the three first steps.
 */
import * as THREE from 'three';
import type { DailyGame } from './daily';
import type { Level, MarketData } from './chartroom';
import { foldAll } from './protein';
import { pathSteps } from './path';

export interface TourContext {
  game: DailyGame | null;
  market: MarketData | null;
  tutorialDone: boolean;
  setLevel: (l: Level) => void;
  /** Leaves the tour for a room; `guide` opens the Chart Room on its guide. */
  go: (view: string, guide?: boolean) => void;
  onClose: () => void;
}

const css = (v: string) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const isDark = () => document.documentElement.dataset.theme === 'dark' || (document.documentElement.dataset.theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const pairIndex = (i: number, j: number, n: number): number => (i < j ? i * n - (i * (i + 1)) / 2 + (j - i - 1) : pairIndex(j, i, n));

/** Game of the Day sector names, to the sector fund the Chart Room uses. */
const SECTOR_ETF: Record<string, string> = {
  Technology: 'XLK',
  Financials: 'XLF',
  Energy: 'XLE',
  'Health Care': 'XLV',
  'Consumer Discretionary': 'XLY',
  Communication: 'XLC',
  Industrials: 'XLI',
  'Consumer Staples': 'XLP',
};

/** Where money actually moves: financial centers and the chokepoints trade runs through. */
const CENTERS: [string, number, number][] = [
  ['New York', 40.7, -74],
  ['London', 51.5, -0.1],
  ['Frankfurt', 50.1, 8.7],
  ['Tokyo', 35.7, 139.7],
  ['Shanghai', 31.2, 121.5],
  ['Hong Kong', 22.3, 114.2],
  ['Singapore', 1.35, 103.8],
  ['Mumbai', 19.1, 72.9],
  ['São Paulo', -23.5, -46.6],
  ['Sydney', -33.9, 151.2],
  ['Strait of Hormuz', 26.6, 56.3],
  ['Suez Canal', 30.6, 32.3],
  ['Panama Canal', 9.1, -79.7],
];

const BEAT_COUNT = 6;
const CALL_BAR = 59;
const CHART_BARS = 40;
const STEP_X = 0.7;
const GLOBE_R = 120;

/** How a beat's headline arrives: each scale gets its own entrance. */
type Entrance = 'rise' | 'left' | 'zoom' | 'right' | 'drop';

interface Beat {
  pos: THREE.Vector3;
  look: THREE.Vector3;
  /** The punchline. Numbers written as {n} count up as they land. */
  head: string;
  /** What you need to know, in a line or two. */
  sub: string;
  entrance: Entrance;
}

/** Visibility of each layer (candle, chart, sector, market, world) at each beat. */
const LAYERS = [
  [1, 1, 0.08, 0, 0, 0],
  [0.25, 1, 0.15, 0.04, 0, 0],
  [0, 0.2, 1, 0.18, 0.08, 0.08],
  [0, 0, 0.35, 1, 0.55, 0.55],
  [0, 0, 0.2, 0.7, 1, 1],
];

export function runTour(ctx: TourContext) {
  const { game, market } = ctx;
  const dark = isDark();
  const blend = dark ? THREE.AdditiveBlending : THREE.NormalBlending;
  const color = (v: string, fallback: string) => new THREE.Color(css(v) || fallback).getHex();
  const C = {
    up: color('--up', '#3d7f6b'),
    down: color('--down', '#a5432e'),
    ink: color('--ink-3', '#8c8270'),
    sensitive: dark ? 0x5fc4c0 : 0x2a7f7b,
    cyclical: color('--gold', '#a87a22'),
    defensive: dark ? 0xc29bd0 : color('--plum', '#7a4a6a'),
    cross: dark ? 0x9aa6c8 : 0x4f5a7a,
    together: color('--accent', '#2d4d72'),
    opposite: color('--down', '#a5432e'),
    globe: color('--rule', '#cdbfa3'),
    pulse: dark ? 0xffffff : 0x2a251f,
  };

  // ---------- The page ----------

  const el = document.createElement('div');
  el.className = 'tour';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'Welcome tour');
  el.innerHTML = `
    <div class="tour-stage"></div>
    <div class="tour-targets"></div>
    <div class="tour-type" aria-live="polite"><h2 class="tour-h"></h2><p class="tour-sub"></p><p class="tour-result"></p></div>
    <button class="tour-skip" data-t="skip">Skip the tour ✕</button>
    <nav class="tour-rail" aria-label="Tour progress"></nav>
    <section class="tour-end" hidden></section>`;
  document.body.appendChild(el);
  document.body.classList.add('touring');
  const stage = el.querySelector<HTMLElement>('.tour-stage')!;
  const $ = <T extends HTMLElement>(s: string) => el.querySelector<T>(s)!;

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  stage.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 1, 0.05, 3000);
  const root = new THREE.Group();
  scene.add(root);

  const mats: { m: THREE.LineBasicMaterial | THREE.PointsMaterial; layer: number; base: number }[] = [];
  const lineMat = (c: number, layer: number, base = 1) => {
    const m = new THREE.LineBasicMaterial({ color: c, transparent: true, opacity: 0, blending: blend, depthWrite: false });
    mats.push({ m, layer, base });
    return m;
  };
  const dot = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    g.fillStyle = '#fff';
    g.beginPath();
    g.arc(32, 32, 26, 0, Math.PI * 2);
    g.fill();
    return new THREE.CanvasTexture(c);
  })();
  const pointsMat = (c: number, size: number, layer: number) => {
    const m = new THREE.PointsMaterial({ color: c, size, map: dot, transparent: true, opacity: 0, alphaTest: 0.1, depthWrite: false, blending: blend });
    mats.push({ m, layer, base: 1 });
    return m;
  };
  const line = (pts: THREE.Vector3[], m: THREE.Material) => new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), m);
  const v = (x: number, y: number, z = 0) => new THREE.Vector3(x, y, z);

  // ---------- 1 and 2: the candle and its chart ----------

  // Real bars when today's game has loaded; a plain random walk otherwise.
  const bars: number[][] = game?.chart?.length
    ? game.chart
    : (() => {
        const out: number[][] = [];
        let p = 100;
        for (let i = 0; i < 90; i++) {
          const o = p, c = o * (1 + (Math.random() - 0.48) * 0.03);
          out.push([o, Math.max(o, c) * 1.006, Math.min(o, c) * 0.994, c, 1]);
          p = c;
        }
        return out;
      })();
  const K = Math.min(CALL_BAR, bars.length - 2);
  const win = bars.slice(K - CHART_BARS + 1, K + 2);
  const lo = Math.min(...win.map((b) => b[2])), hi = Math.max(...win.map((b) => b[1]));
  const scale = 6 / (hi - lo || 1);
  const yOf = (p: number) => (p - bars[K][3]) * scale;

  const candle = (i: number, layer: number, x: number) => {
    const [o, h, l, c] = bars[i];
    const m = lineMat(c >= o ? C.up : C.down, layer);
    const top = yOf(Math.max(o, c)), bot = yOf(Math.min(o, c));
    const g = new THREE.Group();
    const body = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(0.42, Math.max(top - bot, 0.03), 0.26)), m);
    body.position.set(x, (top + bot) / 2, 0);
    g.add(body, line([v(x, top), v(x, yOf(h))], m), line([v(x, bot), v(x, yOf(l))], m));
    return g;
  };
  const chart = new THREE.Group();
  root.add(chart);
  chart.add(candle(K, 0, 0));
  for (let i = K - CHART_BARS + 1; i < K; i++) chart.add(candle(i, 1, -(K - i) * STEP_X));
  const nextCandle = candle(K + 1, 0, STEP_X);
  nextCandle.visible = false;
  chart.add(nextCandle);
  const nextMove = (bars[K + 1][3] / bars[K][3] - 1) * 100;
  const candleMid = (yOf(bars[K][1]) + yOf(bars[K][2])) / 2;

  // ---------- 3: the stock among its sector ----------

  const etf = (game && SECTOR_ETF[game.sector]) || 'XLK';
  const secInfo = market?.sectors.find((s) => s.key === etf);
  const secName = market?.assets[etf]?.name ?? game?.sector ?? 'Tech';
  const memberCount = secInfo?.count ?? 60;
  const cohesion = secInfo?.cohesion ?? 0.55;
  const S = v(-9, 0, 0);
  const sectorGroup = market?.assets[etf]?.group ?? 'sensitive';
  const shapeOf = (g: string) => (g === 'cyclical' ? new THREE.OctahedronGeometry(1.8, 0) : g === 'defensive' ? new THREE.TetrahedronGeometry(2, 0) : new THREE.IcosahedronGeometry(1.6, 0));
  const colorOfGroup = (g: string) => (g === 'cyclical' ? C.cyclical : g === 'defensive' ? C.defensive : C.sensitive);
  const sectorShape = new THREE.LineSegments(new THREE.EdgesGeometry(shapeOf(sectorGroup)), lineMat(colorOfGroup(sectorGroup), 2));
  sectorShape.position.copy(S);
  root.add(sectorShape);
  // One dot per stock in the sector; the coil is looser when the sector moves less as one.
  const coil: THREE.Vector3[] = [];
  const wobble = (1 - cohesion) * 4;
  for (let k = 0; k < Math.min(memberCount, 80); k++) {
    const a = (k / Math.min(memberCount, 80)) * Math.PI * 2;
    const r = 9 + Math.sin(k * 2.3) * wobble;
    coil.push(v(S.x + Math.cos(a) * r, Math.sin(a * 3) * (0.6 + wobble * 0.4), Math.sin(a) * r));
  }
  coil[0].set(0, 0, 0);
  root.add(new THREE.Points(new THREE.BufferGeometry().setFromPoints(coil), pointsMat(colorOfGroup(sectorGroup), 0.38, 2)));
  const meMat = pointsMat(C.pulse, 0.7, 2);
  root.add(new THREE.Points(new THREE.BufferGeometry().setFromPoints([v(0, 0, 0)]), meMat));

  // ---------- 4: tonight's real fold ----------

  const nodePos: THREE.Vector3[] = [];
  const nodeKeys: string[] = [];
  const nodeObjs: THREE.Object3D[] = [];
  const bonds: [number, number, number][] = [];
  let ns = 0;
  let centre = S.clone();
  if (market) {
    const fold = (() => { const f = foldAll(market); return f[f.length - 1]; })();
    nodeKeys.push(...market.protein.nodes);
    ns = nodeKeys.filter((k) => market.sectorKeys.includes(k)).length;
    const si = Math.max(0, nodeKeys.indexOf(etf));
    fold.forEach((p) => nodePos.push(p.clone().sub(fold[si]).multiplyScalar(6).add(S)));
    nodePos.forEach((p, i) => {
      let o: THREE.Object3D;
      if (i === si) o = sectorShape;
      else if (i < ns) {
        const g = market.assets[nodeKeys[i]]?.group ?? 'sensitive';
        o = new THREE.LineSegments(new THREE.EdgesGeometry(shapeOf(g)), lineMat(colorOfGroup(g), 3));
        o.scale.setScalar(1.8);
      } else {
        o = new THREE.Group();
        const m = lineMat(C.cross, 3, 0.85);
        for (let k = 0; k < 3; k++) {
          const ring = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(Array.from({ length: 48 }, (_, n) => v(Math.cos((n / 48) * Math.PI * 2) * 1.4, Math.sin((n / 48) * Math.PI * 2) * 1.4))), m);
          ring.rotation.set(k * 1.05, k * 0.6, 0);
          o.add(ring);
        }
      }
      if (i !== si) {
        o.position.copy(p);
        root.add(o);
      }
      nodeObjs.push(o);
    });
    const last = market.protein.weeks[market.protein.weeks.length - 1].corr;
    for (let i = 0; i < nodeKeys.length; i++)
      for (let j = i + 1; j < nodeKeys.length; j++) {
        const c = last[pairIndex(i, j, nodeKeys.length)];
        if (Math.abs(c) < 0.5 || (j === i + 1 && (j < ns || i >= ns))) continue;
        bonds.push([i, j, c]);
        root.add(line([nodePos[i], nodePos[j]], lineMat(c >= 0 ? C.together : C.opposite, 3, Math.min(0.8, 0.15 + (Math.abs(c) - 0.5) * 1.6))));
      }
    root.add(line(new THREE.CatmullRomCurve3(nodePos.slice(0, ns)).getPoints(240), lineMat(C.ink, 3, 0.6)));
    root.add(line(new THREE.CatmullRomCurve3(nodePos.slice(ns)).getPoints(120), lineMat(C.cross, 3, 0.45)));
    centre = nodePos.reduce((a, p) => a.add(p), v(0, 0, 0)).divideScalar(nodePos.length);
  }

  // ---------- 5: the world ----------

  const onGlobe = (lat: number, lon: number, r = GLOBE_R) => {
    const p = (lat * Math.PI) / 180, l = (lon * Math.PI) / 180;
    return v(r * Math.cos(p) * Math.cos(l), r * Math.sin(p), -r * Math.cos(p) * Math.sin(l)).add(centre);
  };
  for (let lat = -60; lat <= 60; lat += 30) root.add(line(Array.from({ length: 97 }, (_, k) => onGlobe(lat, (k / 96) * 360 - 180)), lineMat(C.globe, 4, 0.5)));
  for (let lon = -180; lon < 180; lon += 30) root.add(line(Array.from({ length: 97 }, (_, k) => onGlobe((k / 96) * 180 - 90, lon)), lineMat(C.globe, 4, 0.5)));
  const cities = CENTERS.map(([, lat, lon]) => onGlobe(lat, lon));
  root.add(new THREE.Points(new THREE.BufferGeometry().setFromPoints(cities), pointsMat(C.cyclical, 4, 4)));

  // ---------- Labels ----------

  const labels: { el: HTMLElement; at: () => THREE.Vector3; beat: number[] }[] = [];
  const label = (text: string, at: () => THREE.Vector3, beat: number[], cls = '') => {
    const d = document.createElement('div');
    d.className = `tour-lbl ${cls}`;
    d.textContent = text;
    stage.appendChild(d);
    labels.push({ el: d, at, beat });
  };
  label(`${secName} · ${memberCount} stocks`, () => sectorShape.getWorldPosition(new THREE.Vector3()), [2]);
  label('your stock', () => root.localToWorld(v(0, 0, 0)), [2], 'me');
  nodeObjs.forEach((o, i) => label(market!.assets[nodeKeys[i]]?.name ?? nodeKeys[i], () => o.getWorldPosition(new THREE.Vector3()), [3]));
  CENTERS.forEach(([name], i) => label(name, () => root.localToWorld(cities[i].clone()), [4]));

  // ---------- Pulses ----------

  const pulses: { curve: THREE.Curve<THREE.Vector3>; pts: THREE.Points; t: number; dur: number; size: number }[] = [];
  const pulse = (curve: THREE.Curve<THREE.Vector3>, c: number, dur: number, size: number) => {
    const m = new THREE.PointsMaterial({ color: c, size, map: dot, transparent: true, alphaTest: 0.1, depthWrite: false, blending: blend });
    const pts = new THREE.Points(new THREE.BufferGeometry().setFromPoints(curve.getPoints(12)), m);
    root.add(pts);
    pulses.push({ curve, pts, t: 0, dur, size });
  };
  const arc = () => {
    const a = cities[Math.floor(Math.random() * cities.length)];
    let b = cities[Math.floor(Math.random() * cities.length)];
    if (b === a) b = cities[(cities.indexOf(a) + 3) % cities.length];
    const mid = a.clone().add(b).multiplyScalar(0.5).sub(centre).setLength(GLOBE_R * 1.35).add(centre);
    return new THREE.QuadraticBezierCurve3(a, mid, b);
  };

  // ---------- The beats ----------

  const narrow = () => stage.clientWidth < 640;
  const beats: Beat[] = [
    {
      pos: v(0.9, candleMid + 0.3, 4.8),
      look: v(0.25, candleMid, 0),
      head: 'One candle.',
      sub: game
        ? 'One real day of one real stock, prices disguised. Where it opened, where it closed, how far it swung. That’s all it is. Up or down tomorrow?'
        : 'One day of one stock. Where it opened, where it closed, how far it swung. That’s all it is. Up or down tomorrow?',
      entrance: 'rise',
    },
    {
      pos: v(-13, 1.5, 27),
      look: v(-14, 0, 0),
      head: 'Forty candles. One story.',
      sub: 'A chart is just days in a row. Learn to read one in the Simulator: real history, prices hidden, your reasons graded.',
      entrance: 'left',
    },
    {
      pos: v(S.x + 5, 11, 42),
      look: v(S.x + 2, 0, 0),
      head: 'Now it’s a dot.',
      sub: `One of {${memberCount}} ${secName.toLowerCase()} stocks in the S&P 500. ${cohesion >= 0.6 ? 'They usually move as one, so the one that breaks away is the story.' : 'They often go their own ways, and working out why is the game.'} The Game of the Day hands you one every evening.`,
      entrance: 'zoom',
    },
    {
      pos: centre.clone().add(v(12, 20, 140)),
      look: centre.clone(),
      head: '{11} sectors. One structure.',
      sub: market
        ? `Folded by how they really moved over the last {${market.corrDays}} trading days. Close means together. Far means apart. The Chart Room rebuilds it every night.`
        : 'Folded by how they move together. Close means together. Far means apart. The Chart Room rebuilds it every night.',
      entrance: 'right',
    },
    {
      pos: centre.clone().add(v(70, 130, 380)),
      look: centre.clone(),
      head: 'Then the world hits it.',
      sub: 'Wars. Tariffs. Shipping lanes. Rate decisions. The War Room drops you into a crisis and asks one thing: where does the money go?',
      entrance: 'drop',
    },
    { pos: centre.clone().add(v(70, 130, 380)), look: centre.clone(), head: 'See the whole. Act on one.', sub: 'One skill, every scale.', entrance: 'zoom' },
  ];

  let beat = 0;
  let reached = 0;
  const camPos = beats[0].pos.clone();
  const camLook = beats[0].look.clone();
  let ry = 0, rx = 0, vy = 0, shake = 0, time = 0, last = 0, raf = 0, nextAuto = 2, viewLift = 0;
  let drag: { x: number; y: number } | null = null;
  let level: Level | null = null;
  let busy = false;
  const timers: number[] = [];
  const later = (ms: number, fn: () => void) => timers.push(window.setTimeout(fn, ms));

  // ---------- Kinetic type ----------

  const typeEl = $('.tour-type');
  /** Splits a line into words that animate in one after another; {n} becomes a counter. */
  const kinetic = (text: string, from = 0) =>
    text
      .split(' ')
      .map((w, i) => {
        const n = w.match(/\{(\d+)\}/);
        const inner = n ? w.replace(n[0], `<b class="tour-count" data-to="${n[1]}">0</b>`) : esc(w);
        return `<span class="w" style="--i:${i + from}">${inner}</span>`;
      })
      .join(' ');
  const countUp = (root: HTMLElement) =>
    root.querySelectorAll<HTMLElement>('.tour-count').forEach((c) => {
      const to = +c.dataset.to!;
      const t0 = performance.now();
      const step = (now: number) => {
        const k = Math.min(1, (now - t0) / 900);
        c.textContent = String(Math.round(to * (1 - (1 - k) ** 3)));
        if (k < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });

  function typeIn(b: Beat) {
    const words = b.head.split(' ').length;
    $('.tour-h').innerHTML = kinetic(b.head);
    $('.tour-sub').innerHTML = kinetic(b.sub, words + 2);
    $('.tour-result').innerHTML = '';
    typeEl.className = `tour-type in ${b.entrance}`;
    countUp(typeEl);
  }

  // ---------- Tap targets in the scene ----------

  interface Target {
    el: HTMLButtonElement;
    at: () => THREE.Vector3;
  }
  let targets: Target[] = [];
  const targetsEl = $('.tour-targets');
  /** A pulsing ring on something in the scene; tapping it is how the tour moves on. */
  function target(label: string, at: () => THREE.Vector3, fire: () => void, cls = '', delay = 900) {
    const b = document.createElement('button');
    b.className = `tour-target ${cls}`;
    b.setAttribute('aria-label', label);
    b.innerHTML = `<span class="ring"></span><span class="lbl">${esc(label)}</span>`;
    b.style.animationDelay = `${delay}ms`;
    b.onclick = (e) => {
      e.stopPropagation();
      if (busy) return;
      fire();
    };
    targetsEl.appendChild(b);
    targets.push({ el: b, at });
  }
  const clearTargets = () => {
    targets.forEach((t) => t.el.remove());
    targets = [];
  };
  const world = (p: THREE.Vector3) => () => root.localToWorld(p.clone());

  function renderRail() {
    $('.tour-rail').innerHTML = beats
      .map((_, i) => `<button class="${i === beat ? 'on' : i <= reached ? 'past' : ''}" ${i <= reached && i !== beat ? `data-beat="${i}"` : 'disabled'} aria-label="Part ${i + 1}"></button>`)
      .join('');
  }

  /** Moves to a beat: the old words fly out, the camera travels, the new words land. */
  function setBeat(b: number) {
    b = Math.max(0, Math.min(BEAT_COUNT - 1, b));
    timers.splice(0).forEach(clearTimeout);
    busy = false;
    beat = b;
    reached = Math.max(reached, b);
    clearTargets();
    renderRail();
    typeEl.className = `${typeEl.className.replace(/\bin\b/, '')} out`;
    const end = beat === BEAT_COUNT - 1;
    $('.tour-end').hidden = true;
    later(380, () => {
      if (end) {
        typeEl.className = 'tour-type';
        typeEl.querySelectorAll('p, h2').forEach((n) => (n.innerHTML = ''));
        return renderEnd();
      }
      typeIn(beats[beat]);
      arm();
    });
  }

  /** What there is to tap at each beat. */
  function arm() {
    if (beat === 0) {
      nextCandle.visible = false;
      // The two calls float just right of the candle, one above its middle and one below.
      const dx = narrow() ? 0.8 : 1.25;
      const top = v(dx, candleMid + 0.75), bottom = v(dx, candleMid - 0.75);
      const call = (up: boolean) => {
        clearTargets();
        nextCandle.visible = true;
        const went = nextMove >= 0;
        $('.tour-result').innerHTML = `<span class="${up === went ? 'right' : 'wrong'}">${kinetic(`${up === went ? 'Right.' : 'Nope.'} ${went ? 'Up' : 'Down'} ${Math.abs(nextMove).toFixed(1)}% the next day.`)}</span><em>${kinetic('That call, at every scale, is the whole game.', 8)}</em>`;
        later(1400, () => target('Tap the candle to zoom out', world(v(0, candleMid)), () => setBeat(1), '', 0));
      };
      target('▲ Up', world(top), () => call(true), 'call up', 1100);
      target('▼ Down', world(bottom), () => call(false), 'call down', 1250);
    }
    if (beat === 1) target('Tap the chart to shrink it', world(v(-CHART_BARS * STEP_X * 0.35, 0)), () => setBeat(2));
    if (beat === 2)
      target('Tap your stock', world(v(0, 0)), () => {
        busy = true;
        clearTargets();
        meMat.size = 3.2;
        later(900, () => setBeat(3));
      });
    if (beat === 3)
      target(`Tap ${secName}`, () => sectorShape.getWorldPosition(new THREE.Vector3()), () => {
        busy = true;
        clearTargets();
        const si = nodeKeys.indexOf(etf);
        const mine = bonds.filter(([i, j]) => i === si || j === si);
        for (const [i, j, c] of mine.length ? mine : bonds.slice(0, 4)) pulse(new THREE.LineCurve3(nodePos[i], nodePos[j]), c >= 0 ? C.together : C.opposite, 1.2, 2.2);
        later(1700, () => setBeat(4));
      });
    if (beat === 4)
      target('Tap the world to shake it', world(cities[10]), () => {
        busy = true;
        clearTargets();
        shake = 1;
        for (let k = 0; k < 8; k++) later(k * 140, () => pulse(arc(), C.opposite, 1.8, 6));
        later(2300, () => setBeat(5));
      });
  }

  function renderEnd() {
    const steps = pathSteps(ctx.tutorialDone);
    const pick =
      level === 'advanced' ? (steps.find((s) => s.id === 'guide' && !s.done) ?? steps.find((s) => !s.done)) : steps.find((s) => !s.done);
    const levels: [Level, string][] = [
      ['beginner', 'New to it'],
      ['intermediate', 'A little'],
      ['advanced', 'A lot'],
    ];
    const end = $('.tour-end');
    const fresh = end.hidden;
    end.hidden = false;
    end.className = `tour-end${fresh ? ' enter' : ''}`;
    end.innerHTML = `
      <h2 class="tour-h">${kinetic('See the whole. Act on one.')}</h2>
      <p class="tour-sub">${kinetic('One skill, every scale: read what’s in front of you, then see what it’s connected to.', 6)}</p>
      <p class="tour-q" style="--d:1">How much have you traded?</p>
      <div class="seg tour-levels" style="--d:2">${levels.map(([k, n]) => `<button data-level="${k}" class="${k === level ? 'active' : ''}">${n}</button>`).join('')}</div>
      <ol class="tour-steps">${steps
        .map(
          (s, i) => `<li class="${s.done ? 'done' : ''} ${s === pick && level ? 'pick' : ''}" style="--d:${i + 3}">
            <button data-step="${i}"><span class="n">${s.done ? '✓' : i + 1}</span><span><b>${esc(s.title)}</b><i>${esc(s.sub)}</i></span><span class="go">${s.done ? 'Done' : 'Start →'}</span></button>
          </li>`,
        )
        .join('')}</ol>
      <p class="tour-explore" style="--d:6"><button class="link-btn" data-t="explore">Explore on my own</button></p>`;
  }

  function close() {
    timers.splice(0).forEach(clearTimeout);
    cancelAnimationFrame(raf);
    removeEventListener('keydown', onKey);
    removeEventListener('resize', resize);
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      (m.material as THREE.Material | undefined)?.dispose();
    });
    renderer.dispose();
    el.classList.add('leaving');
    document.body.classList.remove('touring');
    setTimeout(() => el.remove(), 350);
    ctx.onClose();
  }

  el.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const a = t.closest<HTMLElement>('[data-t]')?.dataset.t;
    if (a === 'skip' || a === 'explore') close();
    const back = t.closest<HTMLElement>('[data-beat]');
    if (back) setBeat(+back.dataset.beat!);
    const lv = t.closest<HTMLElement>('[data-level]')?.dataset.level as Level | undefined;
    if (lv) {
      level = lv;
      ctx.setLevel(lv);
      renderEnd();
    }
    const st = t.closest<HTMLElement>('[data-step]');
    if (st) {
      const s = pathSteps(ctx.tutorialDone)[+st.dataset.step!];
      close();
      ctx.go(s.go, s.guide);
    }
  });
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close();
    // Keyboard fallback for the taps: Enter or Space on a ring works too, arrows move along.
    else if (e.key === 'ArrowRight') setBeat(beat + 1);
    else if (e.key === 'ArrowLeft') setBeat(beat - 1);
  };
  addEventListener('keydown', onKey);
  renderer.domElement.addEventListener('pointerdown', (e) => {
    drag = { x: e.clientX, y: e.clientY };
    renderer.domElement.setPointerCapture(e.pointerId);
  });
  renderer.domElement.addEventListener('pointermove', (e) => {
    if (!drag) return;
    vy = (e.clientX - drag.x) * 0.003;
    ry += vy;
    rx = Math.max(-0.6, Math.min(0.6, rx + (e.clientY - drag.y) * 0.003));
    drag = { x: e.clientX, y: e.clientY };
  });
  renderer.domElement.addEventListener('pointerup', () => (drag = null));

  const resize = () => {
    const w = stage.clientWidth, h = stage.clientHeight;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  addEventListener('resize', resize);

  // ---------- Each frame ----------

  const frame = (now: number) => {
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016;
    last = now;
    time += dt;
    const still = reduced();
    const k = still ? 1 : 1 - 0.95 ** (dt * 60);
    const B = beats[beat];
    // Narrow screens step back further so each scale still fits.
    const want = B.pos.clone().sub(B.look).multiplyScalar(narrow() ? 1.4 : 1).add(B.look);
    camPos.lerp(want, k * 0.85);
    camLook.lerp(B.look, k * 0.85);
    const sh = shake * Math.sin(time * 42) * 3;
    shake *= 0.95 ** (dt * 60);
    camera.position.set(camPos.x + sh, camPos.y, camPos.z);
    camera.lookAt(camLook);

    for (const { m, layer, base } of mats) m.opacity += (LAYERS[layer][beat] * base - m.opacity) * k;
    // The chart collapses into the dot that is your stock.
    const s = chart.scale.x + ((beat >= 2 ? 0.02 : 1) - chart.scale.x) * k;
    chart.scale.setScalar(s);
    meMat.size += (0.7 - meMat.size) * k * 0.12;

    if (!still) {
      nodeObjs.forEach((o, i) => {
        o.rotation.y = time * (0.25 + (i % 3) * 0.1);
        o.rotation.x = time * 0.15;
      });
      if (!drag) {
        vy *= 0.95 ** (dt * 60);
        ry += vy + (beat >= 3 ? 0.0012 * dt * 60 : 0);
      }
      if ((nextAuto -= dt) <= 0) {
        nextAuto = 1.4 + Math.random() * 1.4;
        if (beat === 3 && bonds.length) {
          const [i, j, c] = bonds[Math.floor(Math.random() * bonds.length)];
          pulse(new THREE.LineCurve3(nodePos[i], nodePos[j]), c >= 0 ? C.together : C.opposite, 1.2, 2.2);
        }
        if (beat >= 4) pulse(arc(), C.together, 2.2, 6);
      }
    }
    root.rotation.set(rx, ry, 0);

    // The words sit at the top, so the scene centers in the space below them.
    const lift = beat < BEAT_COUNT - 1 ? (narrow() ? typeEl.offsetHeight + 40 : typeEl.offsetHeight * 0.6) : 0;
    viewLift += (lift - viewLift) * k;
    const vw = stage.clientWidth, vh = stage.clientHeight;
    if (viewLift > 1) camera.setViewOffset(vw, vh + viewLift, 0, 0, vw, vh);
    else camera.clearViewOffset();

    for (let n = pulses.length - 1; n >= 0; n--) {
      const p = pulses[n];
      p.t += dt / p.dur;
      p.pts.geometry.setFromPoints(Array.from({ length: 13 }, (_, q) => p.curve.getPoint(Math.max(0, Math.min(1, p.t - q * 0.02)))));
      if (p.t >= 1.3) {
        root.remove(p.pts);
        p.pts.geometry.dispose();
        (p.pts.material as THREE.Material).dispose();
        pulses.splice(n, 1);
      }
    }

    renderer.render(scene, camera);
    const w = stage.clientWidth, h = stage.clientHeight;
    for (const t of targets) {
      const p = t.at().project(camera);
      const off = p.z > 1 || Math.abs(p.x) > 1.05 || Math.abs(p.y) > 1.05;
      t.el.style.visibility = off ? 'hidden' : '';
      // Kept fully on screen, ring and label, even when the thing itself sits near an edge.
      const x = Math.min(w - 90, Math.max(44, ((p.x + 1) / 2) * w));
      const y = Math.min(h - 70, Math.max(60, ((1 - p.y) / 2) * h));
      t.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    }
    for (const l of labels) {
      const on = l.beat.includes(beat);
      l.el.style.opacity = on ? '1' : '0';
      if (!on) continue;
      const p = l.at().project(camera);
      l.el.style.transform = `translate(${(((p.x + 1) / 2) * w).toFixed(1)}px, ${(((1 - p.y) / 2) * h).toFixed(1)}px) translate(-50%, -170%)`;
    }
    raf = requestAnimationFrame(frame);
  };

  resize();
  camera.position.copy(camPos);
  setBeat(0);
  raf = requestAnimationFrame(frame);
  requestAnimationFrame(() => el.classList.add('in'));
}
