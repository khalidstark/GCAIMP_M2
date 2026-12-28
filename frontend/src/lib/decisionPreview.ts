import { createContext } from 'react';
import type { Decision } from '../types/component3';

/** Lets the decision form show its choice on the open sheet before it is recorded. */
export const DecisionPreview = createContext<(decision: Decision | null) => void>(() => undefined);
