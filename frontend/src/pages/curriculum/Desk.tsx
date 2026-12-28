import { useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { DeskContext } from '../../lib/desk';

/**
 * A list on the left with the chosen item open on the right. The first item is open to begin with,
 * and when the open one leaves the list (a decision was recorded) the next one takes its place.
 * `keys` are the kickers of the rows that can open; `rows` counts the others too.
 * On a phone it is a normal list of rows that unfold.
 */
export function Desk({ keys, rows = keys.length, children }: { keys: string[]; rows?: number; children: ReactNode }) {
  const [chosen, setChosen] = useState<string | null | undefined>(undefined);
  const open = chosen === null || (chosen !== undefined && keys.includes(chosen)) ? chosen : keys[0] ?? null;

  const state = useMemo(() => ({
    open,
    toggle: (key: string) => {
      const wide = typeof window.matchMedia === 'function' && window.matchMedia('(min-width: 901px)').matches;
      setChosen(key === open && !wide ? null : key);
    },
  }), [open]);

  return (
    <DeskContext value={state}>
      <div className="desk" style={{ '--n': rows } as CSSProperties}>{children}</div>
    </DeskContext>
  );
}
