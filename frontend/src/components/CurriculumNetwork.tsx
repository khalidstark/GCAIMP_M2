import type { CSSProperties } from 'react';


/**
 * Decorative motion graphic: a small curriculum map that draws itself.
 * Courses (white) feed intended learning outcomes (gold), which feed program outcomes (red);
 * dots travel along the links the way the platform traces an ILO to a PLO.
 */

interface Node {
  id: string;
  x: number;
  y: number;
  kind: 'course' | 'ilo' | 'plo';
  label: string;
}

const NODES: Node[] = [
  { id: 'c1', x: 70, y: 70, kind: 'course', label: 'CSEN 202' },
  { id: 'c2', x: 60, y: 210, kind: 'course', label: 'CSEN 501' },
  { id: 'c3', x: 90, y: 345, kind: 'course', label: 'BINF 301' },
  { id: 'i1', x: 275, y: 40, kind: 'ilo', label: 'ILO 1' },
  { id: 'i2', x: 300, y: 150, kind: 'ilo', label: 'ILO 2' },
  { id: 'i3', x: 260, y: 265, kind: 'ilo', label: 'ILO 3' },
  { id: 'i4', x: 300, y: 375, kind: 'ilo', label: 'ILO 4' },
  { id: 'p1', x: 505, y: 105, kind: 'plo', label: 'PLO 1' },
  { id: 'p2', x: 530, y: 235, kind: 'plo', label: 'PLO 2' },
  { id: 'p3', x: 495, y: 355, kind: 'plo', label: 'PLO 3' },
];

const EDGES: [string, string][] = [
  ['c1', 'i1'], ['c1', 'i2'], ['c2', 'i2'], ['c2', 'i3'], ['c3', 'i3'], ['c3', 'i4'],
  ['i1', 'p1'], ['i2', 'p1'], ['i2', 'p2'], ['i3', 'p2'], ['i3', 'p3'], ['i4', 'p3'],
];

const byId = Object.fromEntries(NODES.map((n) => [n.id, n]));

function curve(a: Node, b: Node) {
  const mid = (a.x + b.x) / 2;
  return `M${a.x} ${a.y} C${mid} ${a.y} ${mid} ${b.y} ${b.x} ${b.y}`;
}

export function CurriculumNetwork({ className = '' }: { className?: string }) {
  return (
    <svg className={`net ${className}`} viewBox="0 0 600 420" aria-hidden="true" focusable="false">
      <g className="net-edges">
        {EDGES.map(([from, to], i) => {
          const d = curve(byId[from], byId[to]);
          return (
            <g key={`${from}-${to}`} style={{ '--i': i } as CSSProperties}>
              <path className="net-edge" d={d} pathLength={1} />
              {i % 2 === 0 && (
                <circle className={`net-pulse ${byId[to].kind}`} r="3.5">
                  <animateMotion dur={`${2.6 + (i % 3) * 0.6}s`} begin={`${1.4 + i * 0.25}s`} repeatCount="indefinite" path={d} />
                </circle>
              )}
            </g>
          );
        })}
      </g>
      {NODES.map((n, i) => (
        <g key={n.id} className={`net-node ${n.kind}`} style={{ '--i': i } as CSSProperties} transform={`translate(${n.x} ${n.y})`}>
          <circle className="net-halo" r="16" />
          <circle className="net-dot" r={n.kind === 'course' ? 7 : 6} />
          <text y={n.kind === 'plo' ? -16 : 24} textAnchor="middle">{n.label}</text>
        </g>
      ))}
    </svg>
  );
}
