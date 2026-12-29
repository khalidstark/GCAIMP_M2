import { useCallback, useEffect, useRef, useState } from 'react';
import type { Session } from '../api/component5';
import { onChange } from './changed';
import { loadProgress, rewardSince, seenOf, type Progress, type Reward, type Seen } from './progress';
import { readStore, writeStore } from './store';

/** Lets the page finish its own animation (a torn coupon, a stamp) before the prize comes up. */
const AFTER_ACTION = 1700;

/**
 * Reads the member's progress when they sign in and after each saved change. `quiet` holds the
 * celebration back while the welcome screen is still up.
 */
export function useProgress(session: Session | null, quiet: boolean) {
  const [state, setState] = useState<{ member: number; now: Progress } | null>(null);
  const [gained, setGained] = useState<{ points: number; key: number } | null>(null);
  const [prize, setPrize] = useState<Reward | null>(null);
  const turn = useRef(0);
  const member = session?.memberId;
  const roles = session?.roles.join();

  const read = useCallback(async (wait: number) => {
    if (!session) return;
    const mine = ++turn.current;
    try {
      const now = await loadProgress(session);
      if (mine !== turn.current) return;
      const key = `gcaimp.progress.${session.memberId}`;
      const seen = readStore<Seen | null>(key, null);
      setState({ member: session.memberId, now });
      writeStore(key, seenOf(now));
      const reward = seen && rewardSince(seen, now);
      if (!reward) return;
      if (reward.points > 0) setGained({ points: reward.points, key: mine });
      if (reward.level || reward.badges.length > 0) {
        window.setTimeout(() => setPrize((open) => (open ? { points: open.points + reward.points, level: reward.level ?? open.level, badges: [...open.badges, ...reward.badges] } : reward)), wait);
      }
    } catch {
      // Progress is an extra: the page works without it.
    }
    // Only the member and their roles decide what is read.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [member, roles]);

  useEffect(() => {
    if (quiet || member === undefined) return;
    void read(600);
    let timer = 0;
    const stop = onChange(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void read(AFTER_ACTION), 350);
    });
    return () => {
      window.clearTimeout(timer);
      turn.current += 1;
      stop();
    };
  }, [quiet, member, read]);

  return {
    now: state && state.member === member ? state.now : null,
    gained,
    prize,
    closePrize: useCallback(() => setPrize(null), []),
  };
}
