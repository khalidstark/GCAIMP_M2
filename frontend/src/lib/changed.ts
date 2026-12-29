const CHANGED = 'gcaimp:changed';

/** Called after the server accepted something, so the member's progress can be read again. */
export function announceChange() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(CHANGED));
}

export function onChange(listener: () => void) {
  window.addEventListener(CHANGED, listener);
  return () => window.removeEventListener(CHANGED, listener);
}
