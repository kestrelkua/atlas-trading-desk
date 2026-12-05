export type Bar = [number, number, number, number];
export type Tag = 'gap' | 'breakout' | 'breakdown' | 'squeeze' | 'bounce' | 'pullback' | 'uptrend' | 'downtrend' | 'range';
export function swing(b: Bar[]): number;
export function classify(b: Bar[], line?: boolean): Tag;
export function answer(b: Bar[], show: number, ahead: number): { ans: 1 | 0 | -1; move: number };
