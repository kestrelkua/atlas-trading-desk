/**
 * Explanations that show once. The first time, a short note sits in the page with a
 * "Got it". After that it folds into a small ⓘ beside the heading, which opens the
 * same words on tap. One helper so every new feature explains itself the same way.
 */
const KEY = 'atlas.explained';

function seenSet(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(KEY) ?? '[]'));
  } catch {
    return new Set();
  }
}

export function explained(id: string) {
  return seenSet().has(id);
}

function markExplained(id: string) {
  const s = seenSet();
  s.add(id);
  try {
    localStorage.setItem(KEY, JSON.stringify([...s]));
  } catch {}
}

/** The ⓘ that goes beside a heading. Hidden until the full note has been dismissed. */
export function xpIcon(id: string, html: string) {
  return `<span class="xp-i-wrap" data-xp-icon="${id}"${explained(id) ? '' : ' hidden'}><button type="button" class="xp-i" data-xp-i aria-label="What is this?" aria-expanded="false">i</button><span class="xp-pop" role="note" hidden>${html}</span></span>`;
}

/** The full note, shown only until "Got it". */
export function xpBlock(id: string, html: string) {
  if (explained(id)) return '';
  return `<div class="xp" data-xp="${id}"><p class="xp-body">${html}</p><button type="button" class="xp-ok" data-xp-ok="${id}">Got it</button></div>`;
}

let wired = false;

/** One listener for the whole app: dismissing notes and opening ⓘ pops. */
export function wireExplain() {
  if (wired) return;
  wired = true;
  document.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    const ok = t.closest<HTMLElement>('[data-xp-ok]');
    if (ok) {
      const id = ok.dataset.xpOk!;
      markExplained(id);
      const block = ok.closest<HTMLElement>('.xp')!;
      block.style.height = `${block.offsetHeight}px`;
      requestAnimationFrame(() => block.classList.add('folding'));
      setTimeout(() => block.remove(), 320);
      document.querySelectorAll<HTMLElement>(`[data-xp-icon="${id}"]`).forEach((i) => {
        i.hidden = false;
        i.classList.add('arrive');
      });
      return;
    }
    const open = t.closest<HTMLElement>('[data-xp-i]');
    document.querySelectorAll<HTMLElement>('.xp-pop:not([hidden])').forEach((p) => {
      if (!open || p.previousElementSibling !== open) {
        p.hidden = true;
        p.previousElementSibling?.setAttribute('aria-expanded', 'false');
      }
    });
    if (open) {
      const pop = open.nextElementSibling as HTMLElement;
      pop.hidden = !pop.hidden;
      open.setAttribute('aria-expanded', String(!pop.hidden));
      if (!pop.hidden) {
        // Keep the pop inside the screen, as close under the ⓘ as it fits.
        const wrap = open.parentElement!.getBoundingClientRect();
        const w = pop.offsetWidth;
        const left = Math.max(8, Math.min(wrap.left - 6, document.documentElement.clientWidth - w - 8));
        pop.style.left = `${left - wrap.left}px`;
      }
    }
  });
}
