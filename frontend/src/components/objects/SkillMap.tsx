import { useRef, useState, type CSSProperties } from 'react';
import { stopsOf } from '../../lib/curriculumMap';
import { play } from '../../lib/motion';
import type { CoverageLevel, CurriculumMapEntryDto, OutcomeMappingDto, PloDto, ReviewMappingStatus } from '../../types/outcomes';

const LEVELS: CoverageLevel[] = ['Introduced', 'Reinforced', 'Mastered'];
const LINES = ['#c8231b', '#f5c93b', 'light-dark(#141417, #f1f1f4)', '#8b8b95', '#b8862b'];

const names = (list: string[]) => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`);

function Level({ level, waiting = false }: { level: CoverageLevel; waiting?: boolean }) {
  return <span className={`lv l${LEVELS.indexOf(level) + 1} ${waiting ? 'wait' : ''}`} />;
}

type Choice = { kind: 'line' | 'course'; code: string } | null;

interface Props {
  plos: PloDto[];
  entries: CurriculumMapEntryDto[];
  titles: Map<string, string>;
  pending: OutcomeMappingDto[];
  busyId: number | null;
  onReview: (mappingId: number, decision: ReviewMappingStatus) => void;
}

/** The program as a transit map: a line is a skill students graduate with, a stop is a course that teaches it. */
export function SkillMap({ plos, entries, titles, pending, busyId, onReview }: Props) {
  const [choice, setChoice] = useState<Choice>(null);
  const box = useRef<HTMLDivElement>(null);
  const stops = stopsOf(entries);
  const courses = [...new Set(stops.map((s) => s.courseCode))].sort();
  const title = (code: string) => titles.get(code) ?? code;
  const statement = (code: string) => plos.find((p) => p.ploCode === code)?.statement ?? code;

  const touches = (kind: 'line' | 'course', code: string) => {
    if (!choice) return false;
    if (choice.kind === kind) return choice.code === code;
    return stops.some((s) => (kind === 'line' ? s.ploCode === code && s.courseCode === choice.code : s.courseCode === code && s.ploCode === choice.code));
  };

  function choose(kind: 'line' | 'course', code: string) {
    const same = choice?.kind === kind && choice.code === code;
    setChoice(same ? null : { kind, code });
    if (same || kind !== 'line') return;
    const row = [...(box.current?.querySelectorAll<HTMLElement>('[data-line]') ?? [])].find((el) => el.dataset.line === code);
    const rail = row?.querySelector<HTMLElement>('.rail');
    if (!rail || !stops.some((s) => s.ploCode === code)) return;
    void play(row?.querySelector('.train'), [
      { transform: `translateX(${rail.offsetLeft + 18}px)`, opacity: 0 },
      { opacity: 1, offset: 0.08 },
      { opacity: 1, offset: 0.9 },
      { transform: `translateX(${rail.offsetLeft + rail.offsetWidth - 18}px)`, opacity: 0 },
    ], { duration: 1900, easing: 'cubic-bezier(.45,0,.35,1)', fill: 'none' });
  }

  const chosenStops = choice ? stops.filter((s) => !s.waiting && (choice.kind === 'line' ? s.ploCode : s.courseCode) === choice.code) : [];
  const other = (s: (typeof stops)[number]) => (choice?.kind === 'line' ? title(s.courseCode) : s.ploCode);
  const tested = chosenStops.filter((s) => s.tested).map(other);
  const ask = pending.find((p) => !choice || (choice.kind === 'line' ? p.ploCode : p.courseCode) === choice.code);

  return (
    <div className="gx">
      <div className="mapbox">
        <div className="mapscroll">
          <div className={choice ? 'cmap sel' : 'cmap'} ref={box} style={{ '--stops': courses.length } as CSSProperties}>
            <div className="crow chead">
              <span />
              {courses.map((code) => (
                <button key={code} type="button" className={touches('course', code) ? 'cname on' : 'cname'} aria-pressed={choice?.kind === 'course' && choice.code === code} onClick={() => choose('course', code)}>
                  {title(code)}<small>{code}</small>
                </button>
              ))}
              <span />
            </div>
            {plos.map((plo, row) => {
              const mine = stops.filter((s) => s.ploCode === plo.ploCode);
              const count = mine.filter((s) => !s.waiting).length;
              const on = touches('line', plo.ploCode) ? 'on' : '';
              return (
                <div key={plo.ploCode} className="crow" data-line={plo.ploCode}>
                  <i className={`rail ${mine.length ? '' : 'none'} ${on}`} style={{ '--lc': LINES[row % LINES.length] } as CSSProperties} />
                  <i className="train" />
                  <button type="button" className={`skill ${on}`} aria-pressed={choice?.kind === 'line' && choice.code === plo.ploCode} onClick={() => choose('line', plo.ploCode)}>
                    {plo.ploCode}<small>{plo.statement}</small>
                  </button>
                  {mine.map((s) => (
                    <button
                      key={s.courseCode}
                      type="button"
                      className={`stop ${choice && (choice.kind === 'line' ? s.ploCode : s.courseCode) === choice.code ? 'on' : ''}`}
                      style={{ gridColumn: courses.indexOf(s.courseCode) + 2 }}
                      aria-label={`${title(s.courseCode)}, ${plo.ploCode}: ${s.waiting ? 'waiting for approval' : s.level}`}
                      onClick={() => choose('course', s.courseCode)}
                    >
                      <Level level={s.level} waiting={s.waiting} />
                    </button>
                  ))}
                  <span className={`tot ${count ? '' : 'no'} ${choice?.kind === 'line' ? on : ''}`} style={{ gridColumn: courses.length + 2 }}>
                    {count ? `${count} ${count === 1 ? 'course' : 'courses'}` : 'No course yet'}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="mread" aria-live="polite">
          <div>
            {!choice && <p>Each line is a skill students graduate with. Each stop is a course that teaches it.</p>}
            {!choice && <div className="legend">{LEVELS.map((level) => <span key={level}><Level level={level} />{level}</span>)}</div>}
            {choice && <h3>{choice.kind === 'line' ? statement(choice.code) : title(choice.code)}</h3>}
            {choice && chosenStops.length === 0 && <p>No approved course teaches this yet.</p>}
            {choice && (
              <div className="lines">
                {LEVELS.map((level) => {
                  const here = chosenStops.filter((s) => s.level === level).map(other);
                  return here.length > 0 && <div key={level}><Level level={level} /><b>{level}</b><span>{choice.kind === 'line' ? 'in ' : ''}{names(here)}</span></div>;
                })}
              </div>
            )}
            {tested.length > 0 && <p className="tested">{choice?.kind === 'line' ? 'Tested in' : 'Tests'} {names(tested)}.</p>}
          </div>
          {ask && (
            <div className="ask">
              <p><b>{title(ask.courseCode)}</b> asks to count toward <b>{ask.ploCode}</b> with {ask.iloCode}: {ask.iloStatement}.</p>
              <div className="row">
                <button type="button" className="btn btn-primary sm" disabled={busyId !== null} onClick={() => onReview(ask.mappingID, 'Approved')}>Approve</button>
                <button type="button" className="btn btn-ghost sm" disabled={busyId !== null} onClick={() => onReview(ask.mappingID, 'Rejected')}>Reject</button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
