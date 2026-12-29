import { useEffect, useRef } from 'react';
import type { Progress } from '../../lib/progress';
import { play } from '../../lib/motion';
import { LevelRing } from './Badge';

/** The level in the top bar. Points that were just earned rise out of it. */
export function LevelChip({ now, gained, onOpen }: { now: Progress; gained: { points: number; key: number } | null; onOpen: () => void }) {
  const tag = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!gained) return;
    // Scrolled down, the top bar is out of sight and the points come to the member instead.
    tag.current?.classList.toggle('away', (button.current?.getBoundingClientRect().bottom ?? 1) < 0);
    void play(tag.current, [
      { opacity: 0, transform: 'translate(-50%, 20px) scale(.7)' },
      { opacity: 1, transform: 'translate(-50%, 0) scale(1.08)', offset: 0.18 },
      { opacity: 1, transform: 'translate(-50%, 0) scale(1)', offset: 0.8 },
      { opacity: 0, transform: 'translate(-50%, -10px) scale(1)' },
    ], { duration: 2600, fill: 'both' });
    void play(button.current, [{ transform: 'none' }, { transform: 'scale(1.18)' }, { transform: 'none' }], { duration: 700, delay: 200 });
  }, [gained]);

  return (
    <span className="lchip">
      <button ref={button} type="button" title={`Level ${now.level}, ${now.name}`} aria-label={`Level ${now.level}, ${now.name}. Show my progress`} onClick={onOpen}>
        <LevelRing level={now.level} part={now.part} />
      </button>
      <span className="lgain" ref={tag} role="status">{gained ? `+${gained.points} points` : ''}</span>
    </span>
  );
}
