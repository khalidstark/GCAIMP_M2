import { createContext } from 'react';

export interface DeskState {
  open: string | null;
  toggle: (key: string) => void;
}

/** Set by a Desk around its rows: one sheet is open at a time. Null for a plain list. */
export const DeskContext = createContext<DeskState | null>(null);
