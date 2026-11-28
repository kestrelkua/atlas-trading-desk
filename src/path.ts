/**
 * The first path: three small steps the welcome tour ends on, one per section.
 * Home keeps offering the next one until all three are done; each earns a stamp.
 */
import { dailyPlays } from './daily';

export const GUIDE_DONE_KEY = 'atlas.protein.guide.done';

export interface PathStep {
  id: 'tutorial' | 'daily' | 'guide';
  title: string;
  sub: string;
  /** The view it opens. */
  go: string;
  /** Opens the Chart Room on its guide. */
  guide?: boolean;
  done: boolean;
}

export function guideDone() {
  try {
    return localStorage.getItem(GUIDE_DONE_KEY) === '1';
  } catch {
    return false;
  }
}

export function pathSteps(tutorialDone: boolean): PathStep[] {
  return [
    { id: 'tutorial', title: 'The five-minute tutorial', sub: 'A guided first round on a real chart. No experience needed.', go: 'sim', done: tutorialDone },
    { id: 'daily', title: 'Today’s Game of the Day', sub: 'One real stock, disguised. Read it, call it, name it.', go: 'daily', done: dailyPlays().length > 0 },
    { id: 'guide', title: 'The Chart Room guide', sub: 'Seven steps to reading the whole market’s structure.', go: 'room', guide: true, done: guideDone() },
  ];
}
