import { reducedMotion } from './motion';

/** A copy of the thing shrinks into the trash in the side bar. */
export function flyToTrash(el: Element | null) {
  const bin = document.querySelector<HTMLElement>('.trash-btn svg');
  if (!el || !bin || typeof bin.animate !== 'function' || reducedMotion()) return;
  const from = el.getBoundingClientRect();
  const to = bin.getBoundingClientRect();
  if (!to.width) return;
  const ghost = el.cloneNode(true) as HTMLElement;
  ghost.inert = true;
  ghost.classList.add('to-trash');
  ghost.style.cssText = `left:${from.left}px;top:${from.top}px;width:${from.width}px;height:${from.height}px`;
  document.body.append(ghost);
  const x = to.left + to.width / 2 - from.left - from.width / 2;
  const y = to.top + to.height / 2 - from.top - from.height / 2;
  void ghost
    .animate(
      [{ transform: 'none', opacity: 1 }, { transform: `translate(${x}px, ${y}px) scale(.03) rotate(-8deg)`, opacity: 0.5 }],
      { duration: 620, easing: 'cubic-bezier(.5,0,.3,1)', fill: 'forwards' },
    )
    .finished.catch(() => undefined)
    .then(() => {
      ghost.remove();
      bin.animate([{ rotate: '0deg' }, { rotate: '-16deg' }, { rotate: '10deg' }, { rotate: '0deg' }], { duration: 420 });
    });
}
