/**
 * Long-term drill cards: about 180 real days you can drag back through (to find support,
 * resistance, earlier swings), shown through one lens only: candles, moving averages,
 * Bollinger Bands or MACD. Each card stops at a real textbook signal. First you read the
 * signal (tap the day it happened, or say what it means), then you call the move. No clock.
 */
import { ColorType, CrosshairMode, createChart, LineStyle, type IChartApi, type ISeriesApi, type SeriesMarker, type Time, type UTCTimestamp } from 'lightweight-charts';
import { Indicators } from './indicators';
import type { Bar as OHLCV } from './types';

export type Lens = 'candles' | 'sma' | 'bb' | 'macd';
type Bar = [number, number, number, number];

export interface LongCard {
  id: string;
  t: string;
  name: string;
  end: string;
  lens: Lens;
  /** Index of the signal bar; the last shown bar is `show - 1`. */
  at: number;
  dir: 1 | -1;
  key: string;
  /** Days this card asks about, ending at the move's exit. */
  a: number;
  learn?: boolean;
  b: Bar[];
}

export interface LongDeck {
  show: number;
  ahead: number;
  band: number;
  rates: Record<string, { n: number; up: number; side: number; down: number; worked: number }>;
  cards: LongCard[];
}

export const LENSES: Record<Lens, { name: string; short: string; about: string; ask: string; tap?: string }> = {
  candles: {
    name: 'Candles',
    short: 'Price alone: what the last candles say at the edge of a range.',
    about:
      'No indicators: only the candles. A candle pattern means most at the edge of a range: a hammer or a bullish engulfing at a fresh low says buyers stepped in; a shooting star or a bearish engulfing at a fresh high says sellers did. Drag back to see where the range’s floor and ceiling were.',
    ask: 'What is the last candle saying?',
  },
  sma: {
    name: 'Moving averages',
    short: 'Price against its 25- and 50-day averages.',
    about:
      'The 25-day (thin) and 50-day (thick) averages smooth out the noise. Price closing back above the 50-day after being below it is a classic sign the trend is turning up; closing below it, turning down. The averages often act as support or resistance, so look for where price bounced off them before.',
    ask: 'Was the cross bullish or bearish?',
    tap: 'Tap the day price crossed the 50-day average.',
  },
  bb: {
    name: 'Bollinger Bands',
    short: 'Squeezes, and the breakout that follows.',
    about:
      'Bands two standard deviations around a 20-day average. When they pinch to their narrowest in months (a squeeze), the stock is coiled; the first close outside the bands shows which way it’s breaking. Scroll back to see how wide the bands usually are for this stock.',
    ask: 'Which way is it breaking out?',
  },
  macd: {
    name: 'MACD',
    short: 'Momentum turning, in the strip below the chart.',
    about:
      'MACD is a fast average minus a slow one; the signal line is its own average. MACD crossing above the signal line means momentum is turning up, and crossing below means turning down. A cross up while MACD is still below zero is the classic early buy signal.',
    ask: 'Was the cross bullish or bearish?',
    tap: 'Tap the day MACD crossed its signal line.',
  },
};

export const SIGNAL_TEXT: Record<string, string> = {
  'sma-up': 'price closed back above its 50-day average',
  'sma-down': 'price closed below its 50-day average',
  'macd-up-below': 'MACD crossed above its signal line while still below zero',
  'macd-up': 'MACD crossed above its signal line',
  'macd-down-above': 'MACD crossed below its signal line while still above zero',
  'macd-down': 'MACD crossed below its signal line',
  'bb-up': 'after a squeeze, price closed above the upper band',
  'bb-down': 'after a squeeze, price closed below the lower band',
  'engulf-up': 'a bullish engulfing candle at a 10-day low',
  'engulf-down': 'a bearish engulfing candle at a 10-day high',
  hammer: 'a hammer at a 10-day low: sellers pushed it down and lost',
  star: 'a shooting star at a 10-day high: buyers pushed it up and lost',
};

const css = (v: string) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const T = (i: number) => (1_600_000_000 + i * 86400) as UTCTimestamp;
const I = (t: Time) => Math.round(((t as number) - 1_600_000_000) / 86400);
function rgba(hex: string, a: number) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.replace(/./g, '$&$&') : h, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

/** The chart for one card: candles plus the card's lens, draggable back through history. */
export class LongChart {
  private chart: IChartApi;
  private sub: IChartApi | null = null;
  private candles: ISeriesApi<'Candlestick'>;
  private lines: ISeriesApi<'Line'>[] = [];
  private hist: ISeriesApi<'Histogram'> | null = null;
  private ind: Indicators;
  private shown: number;
  private markers: SeriesMarker<Time>[] = [];
  private timer = 0;
  onTap: ((i: number) => void) | null = null;

  constructor(
    host: HTMLElement,
    private card: LongCard,
    private show: number,
  ) {
    this.shown = show;
    this.ind = new Indicators(card.b.map(([o, h, l, c]): OHLCV => ({ o, h, l, c, v: 0 })));
    const ink2 = css('--ink-2');
    const common = {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: 'transparent' }, textColor: ink2, fontFamily: "'IBM Plex Mono', ui-monospace, monospace", fontSize: 11, attributionLogo: false },
      grid: { vertLines: { visible: false }, horzLines: { color: css('--grid') } },
      timeScale: { visible: false, fixLeftEdge: true, fixRightEdge: false, rightOffset: 4 },
      handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false },
      handleScale: { mouseWheel: true, pinch: true, axisPressedMouseMove: false, axisDoubleClickReset: false },
      crosshair: { mode: CrosshairMode.Normal },
      localization: { timeFormatter: (t: Time) => `Day ${I(t) + 1}`, priceFormatter: (p: number) => p.toFixed(1) },
    };
    host.innerHTML = `<div class="dl-main"></div>${card.lens === 'macd' ? '<div class="dl-sub"></div>' : ''}`;
    this.chart = createChart(host.querySelector<HTMLElement>('.dl-main')!, { ...common, rightPriceScale: { borderColor: css('--rule'), minimumWidth: 52, scaleMargins: { top: 0.08, bottom: 0.08 } } });
    const line = (on: IChartApi, color: string, width: 1 | 2, style = LineStyle.Solid) => {
      const s = on.addLineSeries({ color, lineWidth: width, lineStyle: style, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
      this.lines.push(s);
      return s;
    };
    const lens = card.lens;
    if (lens === 'sma') {
      line(this.chart, css('--accent'), 1);
      line(this.chart, css('--plum'), 2);
    } else if (lens === 'bb') {
      line(this.chart, css('--band'), 1, LineStyle.Dashed);
      line(this.chart, css('--band'), 1, LineStyle.Dotted);
      line(this.chart, css('--band'), 1, LineStyle.Dashed);
    }
    const up = css('--up'), down = css('--down');
    this.candles = this.chart.addCandlestickSeries({ upColor: up, downColor: down, borderUpColor: up, borderDownColor: down, wickUpColor: up, wickDownColor: down, priceLineVisible: false, lastValueVisible: false });
    if (lens === 'macd') {
      this.sub = createChart(host.querySelector<HTMLElement>('.dl-sub')!, { ...common, rightPriceScale: { borderColor: css('--rule'), minimumWidth: 52, scaleMargins: { top: 0.12, bottom: 0.12 } }, localization: { ...common.localization, priceFormatter: (p: number) => p.toFixed(2) } });
      this.hist = this.sub.addHistogramSeries({ priceLineVisible: false, lastValueVisible: false });
      line(this.sub, css('--accent'), 2);
      line(this.sub, css('--gold'), 1);
      // Scroll and zoom the two strips together.
      let syncing = false;
      const sync = (from: IChartApi, to: IChartApi) =>
        from.timeScale().subscribeVisibleLogicalRangeChange((r) => {
          if (syncing || !r) return;
          syncing = true;
          to.timeScale().setVisibleLogicalRange(r);
          syncing = false;
        });
      sync(this.chart, this.sub);
      sync(this.sub, this.chart);
    }
    const tap = (p: { logical?: number | null }) => p.logical != null && this.onTap?.(Math.round(p.logical));
    this.chart.subscribeClick(tap);
    this.sub?.subscribeClick(tap);
    this.draw();
    this.frame(Math.max(0, show - 90), show + 1);
  }

  /** Shows the bars up to `n`, with the lens drawn only from bars it can be worked out on. */
  private draw() {
    const n = this.shown;
    const b = this.card.b.slice(0, n);
    // Days after the exit are drawn faded: what came next, not part of the answer.
    const exit = this.show + this.card.a;
    const fade = (up: boolean) => {
      const col = rgba(css(up ? '--up' : '--down'), 0.3);
      return { color: col, wickColor: col, borderColor: col };
    };
    this.candles.setData(b.map(([o, h, l, c], i) => ({ time: T(i), open: o, high: h, low: l, close: c, ...(i >= exit ? fade(c >= o) : {}) })));
    const p = this.ind.points.slice(0, n);
    const series = (f: (q: (typeof p)[number]) => number | undefined, from = 0) => p.map((q, i) => (i >= from && f(q) !== undefined ? { time: T(i), value: f(q)! } : { time: T(i) }));
    const L = this.lines;
    if (this.card.lens === 'sma') {
      L[0].setData(series((q) => q.sma25));
      L[1].setData(series((q) => q.sma50));
    } else if (this.card.lens === 'bb') {
      L[0].setData(series((q) => q.bbU));
      L[1].setData(series((q) => q.bbM));
      L[2].setData(series((q) => q.bbL));
    } else if (this.card.lens === 'macd') {
      L[0].setData(series((q) => q.macd, 33));
      L[1].setData(series((q) => q.signal, 33));
      const up = css('--up'), down = css('--down');
      this.hist!.setData(series((q) => q.hist, 33).map((d) => ('value' in d ? { ...d, color: rgba(d.value! >= 0 ? up : down, 0.55) } : d)));
    }
    this.candles.setMarkers(this.markers);
  }

  private frame(from: number, to: number) {
    this.chart.timeScale().setVisibleLogicalRange({ from, to: to + 3 }); // room for marker labels
  }

  /** Marks a bar: the true signal, where you tapped, the exit, or the ghost day that earned half credit. */
  mark(i: number, kind: 'signal' | 'tap' | 'exit' | 'late', text = '') {
    const gold = css('--gold');
    const m: SeriesMarker<Time> =
      kind === 'signal'
        ? { time: T(i), position: this.card.dir > 0 ? 'belowBar' : 'aboveBar', color: gold, shape: this.card.dir > 0 ? 'arrowUp' : 'arrowDown', text }
        : kind === 'tap' || kind === 'late'
          ? { time: T(i), position: 'aboveBar', color: css(kind === 'late' ? '--gold' : '--ink-3'), shape: 'circle', text }
          : { time: T(i), position: 'aboveBar', color: css('--ink-2'), shape: 'square', text };
    this.markers = [...this.markers.filter((x) => !(x.time === m.time && x.shape === m.shape)), m].sort((a, b) => (a.time as number) - (b.time as number));
    this.candles.setMarkers(this.markers);
  }

  /** Plays out the hidden days one by one, then a few faded days after the exit. */
  reveal(ahead: number, done: () => void) {
    const end = Math.min(this.card.b.length, this.show + ahead + 5);
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.frame(Math.max(0, this.show - 70), end + 1);
    const step = () => {
      this.shown++;
      this.draw();
      if (this.shown === this.show + ahead) this.mark(this.shown - 1, 'exit', 'exit');
      if (this.shown < end) this.timer = window.setTimeout(step, reduce ? 0 : this.shown < this.show + ahead ? 70 : 140);
      else {
        this.frame(Math.max(0, this.show - 70), end + 1);
        done();
      }
    };
    step();
  }

  dispose() {
    clearTimeout(this.timer);
    this.chart.remove();
    this.sub?.remove();
  }
}
