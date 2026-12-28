import { useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { reducedMotion } from '../../lib/motion';

export interface CardMember {
  fullName: string;
  universityIdNo: string;
  email: string;
  phone: string | null;
  academicRank: string | null;
  employmentStatus: string | null;
  accountStatus: string;
  facultyName: string | null;
  profilePictureUrl: string | null;
  roles: string[];
}

const CODE39: Record<string, string> = {
  0: '000110100', 1: '100100001', 2: '001100001', 3: '101100000', 4: '000110001', 5: '100110000', 6: '001110000', 7: '000100101', 8: '100100100', 9: '001100100',
  A: '100001001', B: '001001001', C: '101001000', D: '000011001', E: '100011000', F: '001011000', G: '000001101', H: '100001100', I: '001001100', J: '000011100',
  K: '100000011', L: '001000011', M: '101000010', N: '000010011', O: '100010010', P: '001010010', Q: '000000111', R: '100000110', S: '001000110', T: '000010110',
  U: '110000001', V: '011000001', W: '111000000', X: '010010001', Y: '110010000', Z: '011010000', '-': '010000101', '*': '010010100',
};

/** A real Code 39 barcode of the ID number. */
function Barcode({ value }: { value: string }) {
  let x = 0;
  let d = '';
  for (const char of `*${value.toUpperCase()}*`) {
    [...(CODE39[char] ?? CODE39['-'])].forEach((bit, i) => {
      const width = bit === '1' ? 2.6 : 1;
      if (i % 2 === 0) d += `M${x.toFixed(1)} 0h${width}v10h-${width}z`;
      x += width;
    });
    x += 1;
  }
  return (
    <svg viewBox={`0 0 ${(x - 1).toFixed(1)} 10`} preserveAspectRatio="none" aria-hidden="true">
      <path d={d} fill="#141417" />
    </svg>
  );
}

export function initialsOf(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
}

export function MemberPhoto({ name, url }: { name: string; url: string | null }) {
  const [failed, setFailed] = useState<string | null>(null);
  return (
    <div className="photo">
      {url && url !== failed
        ? <img src={url} alt="" onError={() => setFailed(url)} />
        : <span aria-hidden="true">{initialsOf(name)}</span>}
    </div>
  );
}

export function CopyButton({ value }: { value: string }) {
  const [done, setDone] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setDone(true);
      window.setTimeout(() => setDone(false), 1800);
    } catch {
      setDone(false);
    }
  }

  return (
    <button
      type="button"
      className={done ? 'copy ok' : 'copy'}
      aria-label={done ? `Copied ${value}` : `Copy ${value}`}
      onClick={(event) => {
        event.stopPropagation();
        void copy();
      }}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path className="c1" d="M9 9h11v11H9z M5 15H4V4h11v1" />
        <path className="c2" pathLength="1" d="M5 12.5l4.5 4.5L19 7.5" />
      </svg>
    </button>
  );
}

/** Tilts with the pointer. The card inside decides what it shows. */
export function TiltCard({ children, turned = false, punched = false }: { children: ReactNode; turned?: boolean; punched?: boolean }) {
  const card = useRef<HTMLDivElement>(null);

  function tilt(event: PointerEvent<HTMLDivElement>) {
    const el = card.current;
    if (!el || event.pointerType === 'touch' || reducedMotion()) return;
    const box = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - box.left) / box.width;
    const y = (event.clientY - box.top) / box.height;
    el.classList.add('live');
    el.style.setProperty('--ry', `${(x - 0.5) * 16}deg`);
    el.style.setProperty('--rx', `${(0.5 - y) * 13}deg`);
    el.style.setProperty('--gx', `${x * 100}%`);
    el.style.setProperty('--gy', `${y * 100}%`);
  }

  function rest() {
    const el = card.current;
    if (!el) return;
    el.classList.remove('live');
    el.style.setProperty('--ry', '0deg');
    el.style.setProperty('--rx', '0deg');
  }

  return (
    <div className={punched ? 'idwrap punched' : 'idwrap'} onPointerMove={tilt} onPointerLeave={rest}>
      <div className="idcard" ref={card} style={{ ['--turn' as string]: turned ? '180deg' : '0deg' }}>
        {children}
      </div>
    </div>
  );
}

export function CardFacts({ facts }: { facts: [string, string | null | undefined][] }) {
  return (
    <dl>
      {facts.filter(([, value]) => value).map(([label, value]) => (
        <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
      ))}
    </dl>
  );
}

export function IdCard({ member, turned = false }: { member: CardMember; turned?: boolean }) {
  return (
    <TiltCard turned={turned} punched={member.accountStatus !== 'Active'}>
      <div className="face idf" aria-hidden={turned}>
        <div className="idl">
          <div className="logo">
            <b>GIU</b>
            <div className="bars"><i /><i /><i /></div>
            <span>German<br />International<br />University</span>
          </div>
          <p className="idname">{member.fullName}</p>
          <p className="fac">{member.facultyName ?? 'All faculties'}</p>
          <p className="idno">{member.universityIdNo}<CopyButton value={member.universityIdNo} /></p>
          <div className="bar"><Barcode value={member.universityIdNo} /></div>
        </div>
        <div className="idr">
          <p className="ttl">Staff<br />Identity Card</p>
          <MemberPhoto name={member.fullName} url={member.profilePictureUrl} />
          <p className="rank">{member.academicRank}</p>
        </div>
      </div>
      <div className="face b" aria-hidden={!turned}>
        <div className="stripe" />
        <div className="sig" data-name={member.fullName} />
        <CardFacts
          facts={[
            ['Email', member.email],
            ['Phone', member.phone],
            ['Employment', member.employmentStatus],
            ['Account', member.accountStatus],
            ['Roles', member.roles.join(', ')],
          ]}
        />
      </div>
      <span className="hole" />
    </TiltCard>
  );
}
