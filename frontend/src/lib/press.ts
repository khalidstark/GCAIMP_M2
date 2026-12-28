import { reducedMotion } from './motion';

const LABELS = 'button, [role="tab"], .btn, .chip, .status-chip, .rag-pill, .rag-material-option, summary';

/** Whatever label is pressed grows a little with a soft light behind it. */
export function watchPresses() {
  function press(event: PointerEvent) {
    const el = (event.target as Element | null)?.closest?.<HTMLElement>(LABELS);
    if (!el || el.matches(':disabled') || typeof el.animate !== 'function' || reducedMotion()) return;
    const { width } = el.getBoundingClientRect();
    const grow = width > 420 ? 1.012 : width > 200 ? 1.045 : 1.1;
    const rest = getComputedStyle(el).boxShadow;
    const still = rest === 'none' ? '0 0 0 0 rgb(245 201 59 / 0%)' : rest;
    el.animate(
      [
        { scale: '1', boxShadow: still },
        { scale: String(grow), boxShadow: '0 0 30px 9px rgb(245 201 59 / 80%)', offset: 0.35 },
        { scale: '1', boxShadow: still },
      ],
      { duration: 640, easing: 'cubic-bezier(.22,1,.36,1)' },
    );
  }
  document.addEventListener('pointerdown', press);
  return () => document.removeEventListener('pointerdown', press);
}
