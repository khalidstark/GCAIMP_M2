import type { CSSProperties } from 'react';
import type { Badge as BadgeState, FactKey } from '../../lib/progress';

const SIGNS: Record<FactKey, string> = {
  proposals: 'M32 66l4-15 26-26 11 11-26 26-15 4ZM56 31l11 11',
  accepted: 'M30 51l14 14 27-29',
  initiatives: 'M40 60c-14-10-9-34 10-34s24 24 10 34v7H40v-7ZM43 75h14',
  milestones: 'M35 76V26M35 29h33l-9 12 9 12H35',
  evidence: 'M34 25h22l12 12v38H34V25ZM55 26v12h12M42 50h18M42 61h18',
  results: 'M39 25h22M42 25v43a8 8 0 0 0 16 0V25M42 50h16',
  actions: 'M69 42a21 21 0 1 0 1 15M71 27v16H55',
  decisions: 'M50 27v46M37 73h26M28 36h44M28 36l-9 19h18l-9-19ZM72 36l-9 19h18l-9-19Z',
  training: 'M50 32 20 45l30 13 30-13-30-13ZM33 52v14q17 11 34 0V52M80 45v18',
};

/** An enamel pin. Until it is earned it is an outline that fills as the count grows. */
export function BadgePin({ badge }: { badge: BadgeState }) {
  return (
    <svg className={`pin ${badge.tone}${badge.earned ? ' won' : ''}`} viewBox="0 0 100 100" aria-hidden="true" style={{ '--have': badge.have / badge.need } as CSSProperties}>
      <circle className="pin-edge" cx="50" cy="50" r="46" />
      <circle className="pin-fill" cx="50" cy="50" r="46" pathLength={1} transform="rotate(-90 50 50)" />
      <circle className="pin-face" cx="50" cy="50" r="39" />
      <path className="pin-sign" d={SIGNS[badge.fact]} />
    </svg>
  );
}

/** The level number in a ring that fills towards the next level. */
export function LevelRing({ level, part }: { level: number; part: number }) {
  return (
    <span className="lring" style={{ '--part': part } as CSSProperties}>
      <svg viewBox="0 0 44 44" aria-hidden="true">
        <circle cx="22" cy="22" r="19" />
        <circle className="on" cx="22" cy="22" r="19" pathLength={1} transform="rotate(-90 22 22)" />
      </svg>
      <b>{level}</b>
    </span>
  );
}
