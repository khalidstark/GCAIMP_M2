import type { ReactNode } from 'react';
import type { TabKey } from '../../App';
import { star } from '../../lib/star';

const INK = 'light-dark(#141417, #f1f1f4)';
const LINE = 'light-dark(#c6c7d0, #5b5b68)';
const GOLD = '#f5c93b';
const RED = '#c8231b';

/** Each page's own small sign. They are pictures, not measurements. */
export function PageSign({ tab, unread }: { tab: TabKey; unread: number }) {
  const sign = (width: number, children: ReactNode) => (
    <svg className="pic" width={width} height="26" viewBox={`0 0 ${width} 26`} aria-hidden="true">{children}</svg>
  );
  switch (tab) {
    case 'members':
      return sign(40, <>
        <rect x="1" y="1" width="38" height="24" rx="4" fill="#fff" stroke={LINE} strokeWidth="1.5" />
        <path d="M7 9h12M7 14h8" stroke={INK} strokeWidth="2" />
        <rect x="26" y="6" width="8" height="10" rx="1.5" fill={LINE} />
        <path d="M26 20h8" stroke={GOLD} strokeWidth="3" />
      </>);
    case 'curriculum':
      return sign(76, <>
        <path d="M8 13h60" stroke={LINE} strokeWidth="2" />
        <circle cx="8" cy="13" r="6" fill={INK} stroke={INK} strokeWidth="2" />
        <circle cx="38" cy="13" r="6" fill={GOLD} stroke={INK} strokeWidth="2" />
        <circle cx="68" cy="13" r="6" fill="#fff" stroke={LINE} strokeWidth="2" />
      </>);
    case 'curriculum-rag':
      return sign(26, <>
        <circle cx="13" cy="13" r="10.5" fill="none" stroke="light-dark(#e4e4ea, #3a3a44)" strokeWidth="4" />
        <circle cx="13" cy="13" r="10.5" fill="none" stroke={GOLD} strokeWidth="4" strokeLinecap="round" pathLength="100" strokeDasharray="75 100" transform="rotate(-90 13 13)" />
      </>);
    case 'offerings': {
      const books: [string, number, number, number][] = [[INK, 0, 9, 24], [RED, 11, 7, 20], [GOLD, 20, 11, 25], ['light-dark(#55555e, #8b8b97)', 33, 7, 21], [RED, 42, 9, 23]];
      return sign(52, books.map(([fill, x, w, h]) => <rect key={x} x={x} y={26 - h} width={w} height={h} rx="1.5" fill={fill} />));
    }
    case 'innovation':
      return sign(52, <>
        <path d="M4 2h44a3 3 0 0 1 3 3v4a4 4 0 0 0 0 8v4a3 3 0 0 1-3 3H4a3 3 0 0 1-3-3v-4a4 4 0 0 0 0-8V5a3 3 0 0 1 3-3z" fill={GOLD} />
        <path d="M36 5v17" stroke={INK} strokeOpacity=".5" strokeWidth="1.5" strokeDasharray="2.5 2.5" />
      </>);
    case 'outcomes':
      return sign(66, [20, 22, 11, 19, 9, 23].map((h, i) => (
        <g key={h}>
          <rect x={i * 11} y="1" width="8" height="24" rx="3" fill="light-dark(#ececf1, #33333c)" />
          <rect x={i * 11} y={25 - h} width="8" height={h} rx="3" fill={h < 12 ? '#d7261e' : GOLD} />
        </g>
      )));
    case 'dashboards':
      return sign(58, [8, 12, 16, 20, 25].map((h, i) => (
        <rect key={h} x={i * 12} y={26 - h} width="9" height={h} rx="2" fill={[INK, INK, INK, '#d7261e', GOLD][i]} />
      )));
    case 'notifications': {
      const dots = Math.min(5, unread);
      return sign(Math.max(1, dots * 16), Array.from({ length: dots }, (_, i) => <circle key={i} cx={8 + i * 16} cy="13" r="5" fill={GOLD} />));
    }
    case 'accreditation':
      return sign(26, <>
        <path d={star(13, 13, 13, 11.5, 14)} fill={GOLD} />
        <path d="M8.5 13.5l3 3 6-6.5" fill="none" stroke={INK} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      </>);
    default:
      return null;
  }
}
