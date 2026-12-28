import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { reducedMotion } from '../../lib/motion';

export interface Measure {
  id: number;
  code: string;
  statement: string;
  instrument: string;
  target: number;
  attained: number;
}

interface Liquid { y: number; v: number; amp: number; phase: number; to: number; at: number }

const TOP = 30;
const BOTTOM = 206;

function wave(y: number, amp: number, phase: number) {
  let d = `M30 ${y}`;
  for (let x = 30; x <= 90; x += 6) d += `L${x} ${(y + Math.sin(x / 11 + phase) * amp).toFixed(2)}`;
  return `${d}V212H30z`;
}

/** One measuring cylinder per result: the liquid is what was attained, the black mark is the target. */
export function Cylinders({ measures, children }: { measures: Measure[]; children?: (measure: Measure) => ReactNode }) {
  const clip = useId();
  const row = useRef<HTMLDivElement>(null);
  const [chosen, setChosen] = useState<number | null>(null);
  const current = measures.find((m) => m.id === chosen) ?? measures.find((m) => m.attained < m.target) ?? measures[0];
  const top = Math.max(100, ...measures.flatMap((m) => [m.target, m.attained]));
  const level = (value: number) => BOTTOM - (value / top) * (BOTTOM - TOP);
  const key = measures.map((m) => `${m.id}:${m.attained}`).join('|');

  useEffect(() => {
    const tubes = [...(row.current?.querySelectorAll('.tube') ?? [])];
    const still = reducedMotion() || typeof requestAnimationFrame !== 'function';
    const start = performance.now();
    const liquids: Liquid[] = measures.map((m, i) => ({ y: 0, v: 0, amp: 0, phase: i * 1.7, to: m.attained, at: start + 250 + i * 130 }));
    let frame = 0;

    function paint(i: number) {
      const t = liquids[i];
      const colour = t.y >= measures[i].target ? '#f5c93b' : '#d7261e';
      const front = tubes[i]?.querySelector('.lq');
      const back = tubes[i]?.querySelector('.lq2');
      front?.setAttribute('fill', colour);
      back?.setAttribute('fill', colour);
      front?.setAttribute('d', wave(level(t.y), t.amp, t.phase));
      back?.setAttribute('d', wave(level(t.y) - 1.5, t.amp * 1.2, 2 - t.phase * 0.8));
    }

    function step(now: number) {
      let moving = false;
      liquids.forEach((t, i) => {
        if (now < t.at) {
          moving = true;
          return;
        }
        t.v = (t.v + (t.to - t.y) * 0.016) * 0.86;
        t.y += t.v;
        t.amp = Math.max(t.amp * 0.978, Math.min(7, Math.abs(t.v) * 3.2));
        t.phase += 0.13;
        if (Math.abs(t.v) > 0.002 || t.amp > 0.05 || Math.abs(t.to - t.y) > 0.05) moving = true;
        else t.y = t.to;
        paint(i);
      });
      if (moving) frame = requestAnimationFrame(step);
    }

    if (still) {
      liquids.forEach((t, i) => {
        t.y = t.to;
        paint(i);
      });
      return;
    }
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
    // `measures` is rebuilt on every render; `key` changes only when a value does.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (!current) return null;
  const gap = Math.round((current.attained - current.target) * 100) / 100;

  return (
    <div className="gx">
      <div className="cyl">
        <div className="tubes" ref={row}>
          {measures.map((m, i) => (
            <button key={m.id} type="button" className="tube" aria-pressed={m.id === current.id} aria-label={`${m.code}, ${m.instrument}: attained ${m.attained}, target ${m.target}`} onClick={() => setChosen(m.id)}>
              <svg viewBox="0 0 120 240" aria-hidden="true">
                <defs><clipPath id={`${clip}${i}`}><path d="M33 14h54v178a14 14 0 0 1-14 14H47a14 14 0 0 1-14-14z" /></clipPath></defs>
                <path d="M24 214h72l6 14H18z" fill="light-dark(#d3d4dc, #4a4a56)" />
                <path d="M46 206h28v9H46z" fill="light-dark(#c3c4cd, #3f3f4a)" />
                <g clipPath={`url(#${clip}${i})`}>
                  <rect x="33" y="10" width="54" height="200" fill="light-dark(#f1f2f6, #2b2b33)" />
                  <path className="lq2" opacity=".5" />
                  <path className="lq" />
                </g>
                <path d="M29 10h62M33 11v181a14 14 0 0 0 14 14h26a14 14 0 0 0 14-14V11" fill="none" stroke="light-dark(#a5a6b1, #81818f)" strokeWidth="2.5" strokeLinecap="round" />
                <path d="M42 24v160" stroke="#fff" strokeWidth="6" strokeLinecap="round" opacity=".65" />
                {[0.2, 0.4, 0.6, 0.8].map((v) => <path key={v} d={`M74 ${level(v * top)}h11`} stroke="light-dark(#77777f, #9a9aa6)" strokeWidth="1.5" />)}
                <g transform={`translate(0 ${level(m.target)})`}>
                  <rect x="27" y="-3" width="66" height="6" rx="3" fill="light-dark(#141417, #f1f1f4)" />
                  <path d="M93 0l12-7v14z" fill="light-dark(#141417, #f1f1f4)" />
                </g>
              </svg>
              <span className="tag" aria-hidden="true">{m.code}</span>
            </button>
          ))}
        </div>
        <div className="reading" aria-live="polite">
          <div>
            <h2>{current.statement}</h2>
            <p>{current.code}, measured with: {current.instrument}</p>
            <div className="nums">
              <div><b>{current.attained}</b><span>Attained</span></div>
              <div><b>{current.target}</b><span>Target</span></div>
              <div><b className={gap < 0 ? 'low' : undefined}>{Math.abs(gap)}</b><span>{gap < 0 ? 'Below target' : 'Above target'}</span></div>
            </div>
          </div>
          <div key={current.id}>{children?.(current)}</div>
        </div>
      </div>
    </div>
  );
}
