import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { ROLES, type MemberProfile, type Session } from '../../api/component5';
import { CardFacts, IdCard, TiltCard } from '../../components/objects/IdCard';
import { FacePicker } from '../../components/personal/FacePicker';
import { liveFace, type FaceKey } from '../../components/personal/faces';
import { readStore } from '../../lib/store';
import { play, reducedMotion } from '../../lib/motion';

const ROLE_LOOK: Record<string, { card: string; text: string; stage: string }> = {
  [ROLES.instructor]: { card: '#17171a', text: '#f5c93b', stage: 'light-dark(#f8e3a0, #3a3219)' },
  [ROLES.ta]: { card: '#f5c93b', text: '#141417', stage: 'light-dark(#dfe1ea, #26262d)' },
  [ROLES.dean]: { card: '#e9e9ee', text: '#141417', stage: 'light-dark(#f8e3a0, #3a3219)' },
  [ROLES.management]: { card: '#17171a', text: '#fff', stage: 'light-dark(#d9dbe5, #2a2a32)' },
  [ROLES.reviewer]: { card: '#fff4cc', text: '#141417', stage: 'light-dark(#dfe1ea, #26262d)' },
  [ROLES.admin]: { card: '#17171a', text: '#fff', stage: 'light-dark(#d9dbe5, #2a2a32)' },
};
const FALLBACK = { card: '#17171a', text: '#fff', stage: 'light-dark(#d9dbe5, #2a2a32)' };

/** Only what the profile endpoint really returns for the role. */
function roleFacts(role: string, member: MemberProfile | Session): [string, string | null | undefined][] {
  const profile = 'deanOfFaculties' in member ? member : null;
  const common: [string, string | null | undefined][] = [
    ['Faculty', member.facultyName],
    ['Academic rank', member.academicRank],
    ['Employment', member.employmentStatus],
    ['Account', member.accountStatus],
  ];
  if (role === ROLES.admin) {
    return [['Admin level', profile?.adminLevel], ['Access scopes', profile?.accessScopes.join(', ')], ...common.slice(1)];
  }
  if (role === ROLES.dean) return [['Dean of', profile?.deanOfFaculties.join(', ')], ...common.slice(1)];
  return common;
}

const place = (depth: number, x = 0) => `translate(${x.toFixed(2)}%, ${(-21 * depth).toFixed(2)}%) scale(${(1 - 0.06 * depth).toFixed(4)})`;

interface Props {
  member: MemberProfile | Session;
  uploading: boolean;
  onUpload: (file: File | undefined) => void;
  onFace: (file: Promise<File>, face: FaceKey) => void;
}

/** The ID card with the member's role cards tucked behind it. Choosing one trades places with the front card. */
export function CardStack({ member, uploading, onUpload, onFace }: Props) {
  const keys = ['id', ...member.roles];
  const [picked, setPicked] = useState('id');
  const [turned, setTurned] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const front = keys.includes(picked) ? picked : 'id';
  const order = [front, ...keys.filter((key) => key !== front)];
  const cards = useRef(new Map<string, HTMLDivElement>());
  const before = useRef<string[] | null>(null);
  const stage = useRef<HTMLElement>(null);

  function bring(key: string) {
    if (key === front) return;
    before.current = order;
    setTurned(false);
    setPicked(key);
  }

  useEffect(() => {
    const was = before.current;
    before.current = null;
    if (!was) return;
    order.forEach((key, depth) => {
      const from = was.indexOf(key);
      const side = key === front ? -1 : key === was[0] ? 1 : 0;
      const frames = Array.from({ length: 37 }, (_, i) => {
        const t = i / 36;
        const eased = t * t * (3 - 2 * t);
        return {
          transform: place(from + (depth - from) * eased, side * 53 * Math.sin(Math.PI * eased)),
          zIndex: String(9 - (t < 0.5 ? from : depth)),
        };
      });
      void play(cards.current.get(key), frames, { duration: 950, easing: 'linear' });
    });
    // Runs once per trade; `order` is derived from `front`.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [front]);

  function light(event: PointerEvent<HTMLElement>) {
    if (event.pointerType === 'touch' || reducedMotion()) return;
    const box = event.currentTarget.getBoundingClientRect();
    stage.current?.style.setProperty('--lx', `${30 + (40 * (event.clientX - box.left)) / box.width}%`);
    stage.current?.style.setProperty('--ly', `${22 + (32 * (event.clientY - box.top)) / box.height}%`);
  }

  return (
    <div className="gx">
      <section
        ref={stage}
        className="cardstage"
        aria-label="My cards"
        style={{ '--cards': keys.length - 1, '--sb': front === 'id' ? 'light-dark(#e4e6ee, #26262d)' : (ROLE_LOOK[front] ?? FALLBACK).stage } as CSSProperties}
        onPointerMove={light}
      >
        <div className="stack">
          {keys.map((key) => {
            const depth = order.indexOf(key);
            const look = ROLE_LOOK[key] ?? FALLBACK;
            return (
              <div
                key={key}
                ref={(el) => {
                  if (el) cards.current.set(key, el);
                  else cards.current.delete(key);
                }}
                className="cpos"
                data-c={key}
                data-d={depth}
                aria-hidden={depth > 0}
                style={{ transform: place(depth), zIndex: 9 - depth }}
                onClick={() => (depth > 0 ? bring(key) : key === 'id' && setTurned((value) => !value))}
              >
                {key === 'id' ? (
                  <IdCard member={member} turned={turned} />
                ) : (
                  <TiltCard>
                    <div className="face rolecard" style={{ '--c1': look.card, '--c2': look.text } as CSSProperties}>
                      <i className="art" />
                      <p className="rt">{key}</p>
                      <CardFacts facts={roleFacts(key, member)} />
                    </div>
                  </TiltCard>
                )}
              </div>
            );
          })}
        </div>
        <div className="wctl">
          {keys.length > 1 && (
            <div className="pick-row" role="group" aria-label="My cards">
              {keys.map((key) => (
                <button key={key} type="button" aria-pressed={key === front} onClick={() => bring(key)}>
                  {key === 'id' ? 'ID card' : key}
                </button>
              ))}
            </div>
          )}
          <button type="button" className="btn btn-ghost" disabled={front !== 'id'} onClick={() => setTurned((value) => !value)}>
            {turned ? 'Show front' : 'Turn over'}
          </button>
          <button type="button" className="btn btn-ghost" aria-expanded={choosing} onClick={() => { bring('id'); setChoosing((value) => !value); }}>Choose a character</button>
          <label className="btn btn-ghost photo-btn">
            {uploading ? 'Uploading…' : 'Upload picture'}
            <input
              type="file"
              accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
              disabled={uploading}
              onChange={(event) => {
                onUpload(event.target.files?.[0]);
                event.currentTarget.value = '';
              }}
            />
          </label>
        </div>
        {choosing && (
          <FacePicker
            busy={uploading}
            current={liveFace(member.universityIdNo, member.profilePictureUrl, (key) => readStore(key, null))}
            onPick={onFace}
          />
        )}
      </section>
    </div>
  );
}
