import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import type { TabKey } from '../App';
import { CurriculumNetwork } from './CurriculumNetwork';
import { Icon } from './Icon';

type BannerTab = Exclude<TabKey, 'dashboards'>;

/** A few plain sentences per page; one is shown at a time and they rotate, so the page never feels static. */
const COPY: Record<BannerTab, { title: string; lines: string[] }> = {
  overview: {
    title: 'Overview',
    lines: [
      'Here is everything you can reach today.',
      'Pick up where you left off, or jump to a shortcut below.',
      "Your corner of GIU's curriculum, all in one place.",
    ],
  },
  members: {
    title: 'Members',
    lines: [
      'The people behind every course at GIU.',
      'Find a colleague, check a faculty, or update your own details.',
      'Instructors, reviewers and deans, side by side.',
    ],
  },
  curriculum: {
    title: 'Curriculum',
    lines: [
      'Programs and courses, and the proposals that keep them fresh.',
      'Every change goes through review, so nothing gets lost on the way.',
      'Propose, review, approve: this is where the curriculum grows.',
    ],
  },
  offerings: {
    title: 'Offerings',
    lines: [
      'What runs this semester, and when accreditation comes around.',
      'Semesters and review dates at a glance.',
      'Plan ahead: the next accreditation review is never a surprise.',
    ],
  },
  outcomes: {
    title: 'Learning outcomes',
    lines: [
      'What students should learn, and whether they did.',
      'Map course outcomes to program outcomes and watch attainment move.',
      'When an assessment misses its target, a corrective action closes the gap.',
    ],
  },
  innovation: {
    title: 'Innovation',
    lines: [
      'New ideas in teaching start here.',
      "Follow an initiative from first draft to the dean's decision.",
      'Want to learn a new tool? Training is one click away.',
    ],
  },
  notifications: {
    title: 'Notifications',
    lines: [
      'Decisions and announcements, as soon as they happen.',
      'Unread items wait for you here until you tick them.',
      'Nothing important slips by.',
    ],
  },
  accreditation: {
    title: 'Accreditation',
    lines: [
      'Keep every program ready for its next review.',
      'Open a review, move it along, record the decision.',
      'From Open to Closed, every step is on record.',
    ],
  },
};

function greet() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function dayOfYear() {
  const now = new Date();
  return Math.floor((now.getTime() - new Date(now.getFullYear(), 0, 0).getTime()) / 86_400_000);
}

function Motif({ tab }: { tab: BannerTab }) {
  switch (tab) {
    case 'curriculum':
      return <CurriculumNetwork className="mini" />;
    case 'overview':
      return (
        <svg viewBox="0 0 200 140" className="motif orbit">
          <ellipse cx="100" cy="70" rx="84" ry="34" />
          <ellipse cx="100" cy="70" rx="52" ry="54" />
          <circle className="core" cx="100" cy="70" r="14" />
          <g className="spin"><circle className="sat gold" cx="184" cy="70" r="6" /></g>
          <g className="spin slow"><circle className="sat red" cx="100" cy="16" r="5" /></g>
        </svg>
      );
    case 'members':
      return (
        <svg viewBox="0 0 200 140" className="motif people">
          {[[40, 'white'], [80, 'gold'], [120, 'red'], [160, 'white']].map(([x, c], i) => (
            <g key={i} className={`person ${c}`} style={{ '--i': i } as CSSProperties}>
              <circle cx={x as number} cy="62" r="13" />
              <path d={`M${(x as number) - 22} 118 a22 22 0 0 1 44 0`} />
            </g>
          ))}
        </svg>
      );
    case 'offerings':
      return (
        <svg viewBox="0 0 200 140" className="motif cal">
          {Array.from({ length: 15 }, (_, i) => (
            <rect key={i} x={22 + (i % 5) * 33} y={18 + Math.floor(i / 5) * 36} width="26" height="28" rx="6" style={{ '--i': i } as CSSProperties} />
          ))}
        </svg>
      );
    case 'outcomes':
      return (
        <svg viewBox="0 0 200 140" className="motif target">
          <circle cx="100" cy="70" r="54" />
          <circle cx="100" cy="70" r="36" />
          <circle className="bull" cx="100" cy="70" r="16" />
          <path className="dart" d="M186 12 L104 66" pathLength={1} />
        </svg>
      );
    case 'innovation':
      return <span className="motif icon m-bulb"><Icon name="bulb" size={92} stroke={1.3} /><i /><i /><i /></span>;
    case 'notifications':
      return <span className="motif icon m-bell"><Icon name="bell" size={88} stroke={1.3} /><i /><i /></span>;
    case 'accreditation':
      return <span className="motif icon m-shield"><Icon name="shield" size={92} stroke={1.3} /></span>;
  }
}

export function PageBanner({ tab, fullName }: { tab: BannerTab; fullName: string }) {
  const copy = COPY[tab];
  const [line, setLine] = useState(() => dayOfYear() % copy.lines.length);
  const box = useRef<HTMLElement>(null);
  const firstName = fullName.split(' ')[0] ?? fullName;

  useEffect(() => {
    const timer = window.setInterval(() => setLine((l) => (l + 1) % copy.lines.length), 7000);
    return () => window.clearInterval(timer);
  }, [copy.lines.length]);

  function follow(event: PointerEvent<HTMLElement>) {
    const el = box.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    el.style.setProperty('--px', `${event.clientX - r.left}px`);
    el.style.setProperty('--py', `${event.clientY - r.top}px`);
    el.style.setProperty('--tilt', String((event.clientX - r.left) / r.width - 0.5));
  }

  return (
    <section className={`banner banner-${tab}`} ref={box} onPointerMove={follow}>
      <div className="banner-copy">
        <p className="banner-eyebrow">{copy.title}</p>
        <h2>{greet()}, {firstName}.</h2>
        <p className="banner-line" key={line}>{copy.lines[line]}</p>
      </div>
      <div className="banner-art" aria-hidden="true"><Motif tab={tab} /></div>
    </section>
  );
}
