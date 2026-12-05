export type Bar = [number, number, number, number];
export type Tag = 'gap' | 'breakout' | 'breakdown' | 'squeeze' | 'bounce' | 'pullback' | 'uptrend' | 'downtrend' | 'range';
export function swing(b: Bar[]): number;
export function classify(b: Bar[], line?: boolean): Tag;
export function band(ahead: number): number;
export function answer(b: Bar[], show: number, ahead: number, cut?: number): { ans: 1 | 0 | -1; move: number };
export function decisive(b: Bar[], show: number, ahead: number, cut?: number): 1 | 0 | -1 | null;
export function bestExit(b: Bar[], show: number, min: number, max: number, cutFor?: (h: number) => number): { ahead: number; ans: 1 | 0 | -1; move: number; score: number } | null;
export function credit(b: Bar[], show: number, ahead: number, said: 1 | 0 | -1 | null, cutFor?: (h: number) => number, days?: number): { pts: 0 | 0.5 | 1; late?: number; move?: number };
