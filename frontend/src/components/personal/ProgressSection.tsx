import { useContext, type CSSProperties } from 'react';
import { LEVELS, POINTS, ProgressContext } from '../../lib/progress';
import { BadgePin, LevelRing } from './Badge';
import { Face } from './Face';
import { FACES } from './faces';

/** The member's level, the road to the next characters, and every badge their role can earn. */
export function ProgressSection() {
  const now = useContext(ProgressContext);
  if (!now) return null;
  const road = (now.level - 1 + now.part) / (LEVELS.length - 1);
  const badges = [...now.badges].sort((a, b) => Number(b.earned) - Number(a.earned) || b.have / b.need - a.have / a.need);

  return (
    <div className="gx">
      <section className="progress" aria-labelledby="my-progress" id="progress">
        <div className="page-title"><h2 id="my-progress" className="big">My progress</h2></div>
        <div className="lstage prog">
          <div className="prog-top">
            <div className="prog-now">
              <LevelRing level={now.level} part={now.part} />
              <div>
                <strong>{now.name}</strong>
                <p>{now.points} points</p>
                {now.left !== null && <p>{now.left} to level {now.level + 1}</p>}
              </div>
            </div>
            <ol className="road" style={{ '--road': Math.min(1, road) } as CSSProperties} aria-label="Levels">
              {LEVELS.slice(1).map((level, index) => {
                const number = index + 2;
                const open = now.level >= number;
                return (
                  <li key={level.name} className={open ? 'open' : number === now.level + 1 ? 'next' : ''} aria-label={`Level ${number}, ${level.name}${open ? ', open' : ''}`}>
                    <span className="road-face">{level.face && <Face face={level.face} still={!open} />}</span>
                    <b>{level.face && FACES[level.face].name}</b>
                    <small>Level {number}</small>
                  </li>
                );
              })}
            </ol>
          </div>
          <ul className="pins" aria-label="Badges">
            {badges.map((badge) => (
              <li key={badge.id} className={badge.earned ? 'won' : ''} title={badge.rule}>
                <BadgePin badge={badge} />
                <b>{badge.name}</b>
                <small>{badge.earned ? badge.done : badge.rule}</small>
                {!badge.earned && badge.need > 1 && <small>{badge.have} of {badge.need}</small>}
              </li>
            ))}
          </ul>
          <details className="ways">
            <summary>How to earn points</summary>
            <dl>
              {now.ways.map((key) => <div key={key}><dt>{POINTS[key].label}</dt><dd>+{POINTS[key].points}</dd></div>)}
            </dl>
          </details>
        </div>
      </section>
    </div>
  );
}
