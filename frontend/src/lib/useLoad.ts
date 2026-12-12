import { useCallback, useEffect, useState } from 'react';
import { problemOf, type ApiProblem } from '../api/component5';

interface Settled<T> {
  /** Identifies the request (deps plus reload count) that produced this result. */
  key: string;
  data: T | null;
  error: ApiProblem | null;
}

/**
 * Loads data when the component mounts and whenever `deps` change. The previous result stays on
 * screen until the next one arrives, so refreshes do not flicker. Pass `enabled = false` to wait
 * until a prerequisite (such as a selected program) exists.
 */
export function useLoad<T>(load: () => Promise<T>, deps: readonly unknown[], enabled = true) {
  const [tick, setTick] = useState(0);
  const [settled, setSettled] = useState<Settled<T>>({ key: '', data: null, error: null });

  const key = JSON.stringify([enabled, tick, ...deps]);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    load().then(
      (data) => {
        if (active) setSettled({ key, data, error: null });
      },
      (err: unknown) => {
        if (active) setSettled({ key, data: null, error: problemOf(err) });
      },
    );
    return () => {
      active = false;
    };
    // `load` is left out on purpose: callers pass a fresh closure on every render, and the values
    // that should trigger a reload are already encoded in `key`.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const reload = useCallback(() => setTick((value) => value + 1), []);

  return {
    data: settled.data,
    error: settled.error,
    loading: enabled && settled.key !== key,
    reload,
  };
}
