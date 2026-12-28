import { useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { reducedMotion } from './motion';
import { writeStore } from './store';

const listeners = new Set<() => void>();
const isDark = () => document.documentElement.dataset.theme === 'dark';

function apply(dark: boolean) {
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  writeStore('gcaimp.theme', dark ? 'dark' : 'light');
  listeners.forEach((run) => run());
}

export function useDark() {
  return useSyncExternalStore((run) => {
    listeners.add(run);
    return () => listeners.delete(run);
  }, isDark);
}

/** The new theme opens as a circle from the button that was pressed. */
export function toggleTheme(from: DOMRect) {
  const next = !isDark();
  if (typeof document.startViewTransition !== 'function' || reducedMotion()) {
    apply(next);
    return;
  }
  const x = from.left + from.width / 2;
  const y = from.top + from.height / 2;
  const far = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
  const root = document.documentElement;
  root.classList.add('theme-turning');
  const turn = document.startViewTransition(() => flushSync(() => apply(next)));
  void turn.ready
    .then(() => root.animate(
      { clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${far}px at ${x}px ${y}px)`] },
      { duration: 620, easing: 'cubic-bezier(.4,0,.2,1)', pseudoElement: '::view-transition-new(root)' },
    ))
    .catch(() => undefined);
  void turn.finished.finally(() => root.classList.remove('theme-turning'));
}
