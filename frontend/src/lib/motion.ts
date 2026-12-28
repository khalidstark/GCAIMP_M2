export const SMOOTH = 'cubic-bezier(.22,1,.36,1)';
const GLIDE = 'cubic-bezier(.3,.05,.15,1)';

export function reducedMotion(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Plays once and always ends on the element's own styles. Skipped when motion is reduced. */
export function play(el: Element | null | undefined, frames: Keyframe[], options: KeyframeAnimationOptions = {}): Promise<unknown> {
  if (!el || typeof el.animate !== 'function' || reducedMotion()) return Promise.resolve();
  return el
    .animate(frames, { duration: 600, easing: SMOOTH, fill: 'backwards', ...options })
    .finished.catch(() => undefined);
}

export function rise(els: Iterable<Element>, step = 60) {
  [...els].forEach((el, i) => {
    void play(el, [{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }], { delay: i * step, duration: 560 });
  });
}

/** Moves an element in from where another one is on screen. */
export function flyFrom(el: HTMLElement, from: DOMRect) {
  const to = el.getBoundingClientRect();
  if (!to.width || !from.width) return Promise.resolve();
  const x = from.left + from.width / 2 - to.left - to.width / 2;
  const y = from.top + from.height / 2 - to.top - to.height / 2;
  const s = from.width / to.width;
  return play(el, [
    { transform: `translate(${x}px,${y}px) scale(${s})` },
    { transform: `translate(${x * 0.45}px,${y * 0.45}px) scale(${(s + 1) / 2}) rotate(-5deg)`, offset: 0.45 },
    { transform: 'none' },
  ], { duration: 750, easing: GLIDE });
}

export function flyTo(el: HTMLElement, target: DOMRect) {
  const from = el.getBoundingClientRect();
  if (!from.width) return Promise.resolve();
  return play(el, [
    { transform: 'none' },
    { transform: `translate(${target.left + target.width / 2 - from.left - from.width / 2}px,${target.top + target.height / 2 - from.top - from.height / 2}px) scale(${target.width / from.width})` },
  ], { duration: 420, easing: 'cubic-bezier(.5,0,.3,1)', fill: 'both' });
}

/** A plain paper stub travels between two places, changing size and colour on the way. */
export async function sendStub(host: HTMLElement, from: DOMRect, to: DOMRect, colours: [string, string]) {
  if (reducedMotion() || typeof host.animate !== 'function') return;
  const origin = host.getBoundingClientRect();
  const ghost = document.createElement('i');
  const at = (r: DOMRect, backgroundColor: string) => ({
    transform: `translate(${r.left - origin.left}px,${r.top - origin.top}px)`,
    width: `${r.width}px`,
    height: `${r.height}px`,
    backgroundColor,
  });
  ghost.className = 'ghost stub';
  ghost.style.cssText = 'left:0;top:0;padding:0';
  host.append(ghost);
  await play(ghost, [at(from, colours[0]), at(to, colours[1])], { duration: 720, easing: 'cubic-bezier(.5,.05,.15,1)', fill: 'both' });
  ghost.remove();
}
