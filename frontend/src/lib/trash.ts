import { useMemo, useSyncExternalStore } from 'react';
import { readStore, writeStore } from './store';

export interface TrashItem {
  kind: 'material' | 'message';
  id: number;
  title: string;
  detail: string;
  at: string;
  /** Thrown out for good. Kept only so the list can go on hiding it. */
  gone?: boolean;
}

const EMPTY: TrashItem[] = [];
const cache = new Map<string, TrashItem[]>();
const listeners = new Set<() => void>();
const keyOf = (member: number | undefined) => `gcaimp.trash.${member ?? 'guest'}`;

function read(key: string) {
  if (!cache.has(key)) cache.set(key, readStore(key, EMPTY));
  return cache.get(key) ?? EMPTY;
}

/** Things this person put aside in this browser. Nothing leaves the server until it is deleted for good. */
export function useTrash(member: number | undefined) {
  const key = keyOf(member);
  const all = useSyncExternalStore((run) => {
    listeners.add(run);
    return () => listeners.delete(run);
  }, () => read(key));

  return useMemo(() => {
    const save = (items: TrashItem[]) => {
      cache.set(key, items);
      writeStore(key, items);
      listeners.forEach((run) => run());
    };
    const same = (a: Pick<TrashItem, 'kind' | 'id'>, b: Pick<TrashItem, 'kind' | 'id'>) => a.kind === b.kind && a.id === b.id;
    return {
      items: all.filter((item) => !item.gone),
      has: (kind: TrashItem['kind'], id: number) => all.some((item) => item.kind === kind && item.id === id),
      put: (...items: Omit<TrashItem, 'at'>[]) => {
        const at = new Date().toISOString();
        save([...items.map((item) => ({ ...item, at })), ...read(key).filter((old) => !items.some((item) => same(item, old)))]);
      },
      restore: (item: TrashItem) => save(read(key).filter((old) => !same(old, item))),
      finish: (item: TrashItem) => save(read(key).map((old) => (same(old, item) ? { ...old, gone: true } : old))),
    };
  }, [all, key]);
}
