import { useEffect, useRef, useState } from 'react';
import { reducedMotion } from '../../lib/motion';
import { FACES, type FaceKey, type FaceLook } from './faces';

function HairBack({ look }: { look: FaceLook }) {
  if (look.style === 'long') return <path fill={look.hair} d="M118 250C104 120 160 70 256 70s152 50 138 180c-4 60 12 110 26 150H92c14-40 30-90 26-150Z" />;
  if (look.style === 'bun') return <><circle cx="256" cy="66" r="44" fill={look.hair} /><path fill={look.hair} d="M134 236C126 126 180 84 256 84s130 42 122 152Z" /></>;
  if (look.style === 'curly') return <g fill={look.hair}>{[[142, 206, 46], [150, 142, 48], [200, 98, 50], [256, 84, 52], [312, 98, 50], [362, 142, 48], [370, 206, 46]].map(([x, y, r]) => <circle key={x} cx={x} cy={y} r={r} />)}</g>;
  if (look.style === 'scarf') return <path fill={look.inner} d="M108 262C96 122 166 64 256 64s160 58 148 198c-4 76-2 128 34 172H74c36-44 38-96 34-172Z" />;
  return null;
}

function HairFront({ look }: { look: FaceLook }) {
  switch (look.style) {
    case 'swept':
      return <><path fill={look.hair} stroke="#d9d9d9" strokeWidth="2" d="M147 236C142 160 162 112 198 88q58-22 116 0c36 24 56 72 51 148h-14c0-50-8-76-20-94-46-24-104-24-150 0-12 18-20 44-20 94Z" /><path fill="none" stroke="#d9d9d9" strokeWidth="2.4" strokeLinecap="round" d="M222 98q34-11 68 0M176 152q14-34 36-46M336 152q-14-34-36-46" /></>;
    case 'short':
      return <path fill={look.hair} d="M140 216C132 118 184 78 256 78s124 40 116 138c-10-34-20-52-34-62-50 12-116 8-160-6-16 14-28 34-38 68Z" />;
    case 'side':
      return <path fill={look.hair} d="M138 214C126 120 176 72 262 74c84 2 122 54 112 140-8-30-18-46-32-56-62 2-108-14-134-40-8 44-46 58-70 96Z" />;
    case 'curly':
      return <g fill={look.hair}>{[[180, 142, 28], [222, 128, 30], [268, 126, 30], [314, 134, 30], [342, 158, 22]].map(([x, y, r]) => <circle key={x} cx={x} cy={y} r={r} />)}</g>;
    case 'long':
      return <path fill={look.hair} d="M134 250C124 130 180 84 256 84s132 46 122 166c-10-52-38-84-88-108-42 40-112 34-156 108Z" />;
    case 'bun':
      return <path fill={look.hair} d="M138 214C134 126 186 92 256 92s122 34 118 122c-20-46-58-70-118-70s-98 24-118 70Z" />;
    case 'scarf':
      return <path fill={look.hair} fillRule="evenodd" d="M114 262C100 128 168 72 256 72s156 56 142 190c-6 82-54 148-142 156-88-8-136-74-142-156Zm34-14c0 78 46 136 108 136s108-58 108-136c0-72-44-116-108-116s-108 44-108 116Z" />;
    default:
      return null;
  }
}

function Beard({ look }: { look: FaceLook }) {
  if (look.beard === 'moustache') return <path className="fc-lip" fill="#fff" stroke="#cfcfcf" strokeWidth="2" d="M256 270q46-8 70 12 14 8 24-6-1 38-44 40-34-2-50-24-16 22-50 24-43-2-44-40 10 14 24 6 24-20 70-12Z" />;
  if (look.beard === 'full') {
    const colour = look.style === 'bald' ? '#241813' : look.hair;
    return <><path fill={colour} d="M142 250c10 34 22 44 48 42 40-20 92-20 132 0 26 2 38-8 48-42 4 78-44 134-114 134s-118-56-114-134Z" /><path className="fc-lip" fill="none" stroke="#f3dccb" strokeWidth="7" strokeLinecap="round" d="M230 316q26 18 52 0" /></>;
  }
  return <path className="fc-lip" fill="none" stroke="#8c3f33" strokeWidth="7" strokeLinecap="round" d="M222 304q34 28 68 0" />;
}

const LEAVES = [[128, 196, -64], [140, 158, -46], [164, 124, -28], [198, 98, -12]];

function Hat({ look }: { look: FaceLook }) {
  switch (look.hat) {
    case 'beret':
      return <><path fill="#d7261e" d="M116 134C100 74 190 34 276 46c84 10 142 52 126 92-10 22-60 10-140 4s-134 16-146-8Z" /><path fill="none" stroke="#a81a14" strokeWidth="9" strokeLinecap="round" d="M136 140q120-22 252 4M262 46l8-22" /></>;
    case 'field':
      return <><path fill="#c9ab70" d="M160 134C156 62 196 34 226 44q30 12 60 0c32-10 70 18 66 90Z" /><path fill="#5d4a2b" d="M159 112q97 22 194 0l1 26H158Z" /><path fill="#b79a63" d="M60 142q196-34 392 0c-30 34-110 26-196 26S90 176 60 142Z" /></>;
    case 'goggles':
      return <><path fill="none" stroke="#26262b" strokeWidth="18" d="M130 168q126-58 252 0" /><g fill="#bfe3ee" stroke="#26262b" strokeWidth="11"><circle cx="210" cy="140" r="38" /><circle cx="302" cy="140" r="38" /></g><path fill="none" stroke="#fff" strokeWidth="8" strokeLinecap="round" d="M190 132q6-14 20-16M282 132q6-14 20-16" /></>;
    case 'cap':
      return <><path fill="#26262b" d="M148 172v-62h216v62q-108-42-216 0Z" /><path fill="#17171a" stroke="#3a3a43" strokeWidth="4" strokeLinejoin="round" d="m256 34 196 62-196 62L60 96Z" /><path fill="none" stroke="#f5c93b" strokeWidth="8" strokeLinecap="round" d="M256 96 404 112v72" /><path fill="#f5c93b" d="M392 180h24l7 44h-38Z" /></>;
    case 'helmet':
      return <><circle cx="256" cy="226" r="186" fill="#cfe6f5" opacity=".16" /><circle cx="256" cy="226" r="186" fill="none" stroke="#f1f2f6" strokeWidth="26" /><path fill="none" stroke="#fff" strokeWidth="13" strokeLinecap="round" opacity=".85" d="M122 158q26-52 78-76" /><rect x="46" y="194" width="34" height="78" rx="15" fill="#d7261e" /><rect x="432" y="194" width="34" height="78" rx="15" fill="#d7261e" /></>;
    case 'laurel':
      return <g fill="#f5c93b" stroke="#b8862b" strokeWidth="3">{[1, -1].map((side) => <g key={side} transform={side === 1 ? undefined : 'matrix(-1 0 0 1 512 0)'}>{LEAVES.map(([x, y, turn]) => <g key={x} transform={`translate(${x} ${y}) rotate(${turn})`}><path d="M-34 0Q-6-26 34 0-6 24-34 0Z" /><path d="M-22 26Q6 4 40 22 10 46-22 26Z" /></g>)}</g>)}</g>;
    default:
      return null;
  }
}

/** Looks at the pointer, blinks, and lifts its brows when it is pressed. */
export function Face({ face, still = false }: { face: FaceKey; still?: boolean }) {
  const look = FACES[face];
  const root = useRef<SVGSVGElement>(null);
  const [happy, setHappy] = useState(false);

  useEffect(() => {
    if (still || reducedMotion()) return;
    let frame = 0;
    function follow(event: PointerEvent) {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const box = root.current?.getBoundingClientRect();
        if (!box?.width) return;
        const x = event.clientX - box.left - box.width / 2;
        const y = event.clientY - box.top - box.height / 2;
        const far = Math.hypot(x, y) || 1;
        const reach = Math.min(1, far / 160);
        root.current?.style.setProperty('--ex', `${((x / far) * reach * 9).toFixed(1)}px`);
        root.current?.style.setProperty('--ey', `${((y / far) * reach * 7).toFixed(1)}px`);
      });
    }
    window.addEventListener('pointermove', follow, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', follow);
    };
  }, [still]);

  useEffect(() => {
    if (!happy) return;
    const timer = window.setTimeout(() => setHappy(false), 900);
    return () => window.clearTimeout(timer);
  }, [happy]);

  return (
    <svg
      ref={root}
      className={`fc${happy ? ' happy' : ''}${still ? ' still' : ''}`}
      viewBox="0 0 512 512"
      preserveAspectRatio="xMidYMid slice"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      onPointerDown={() => setHappy(true)}
    >
      <rect width="512" height="512" fill={look.back} />
      <g className="fc-head">
        <HairBack look={look} />
      </g>
      <path fill={look.collar} d="M176 372q80-50 160 0l20 40H156Z" />
      <path fill={look.top} d="M64 512c0-92 58-136 192-136s192 44 192 136Z" />
      {look.style !== 'scarf' && <path fill="#fff" d="M228 372h56l-28 42Z" />}
      <g className="fc-head">
        {look.style !== 'scarf' && <><ellipse cx="140" cy="244" rx="24" ry="33" fill={look.ear} /><ellipse cx="372" cy="244" rx="24" ry="33" fill={look.ear} /></>}
        <path fill={look.skin} d="M142 226c0-84 48-122 114-122s114 38 114 122c0 92-48 150-114 150s-114-58-114-150Z" />
        <g fill="#ef8f7c" opacity=".38"><ellipse cx="182" cy="280" rx="24" ry="14" /><ellipse cx="330" cy="280" rx="24" ry="14" /></g>
        {look.style !== 'bald' && <HairFront look={look} />}
        <Beard look={look} />
        {!look.beard && <path fill="none" stroke={look.ear} strokeWidth="6" strokeLinecap="round" d="M256 246q10 20-4 24" />}
        {look.glasses && <g fill="#fff" fillOpacity=".5">{look.glasses === 'round' ? <><circle cx="210" cy="232" r="33" /><circle cx="302" cy="232" r="33" /></> : <><rect x="174" y="206" width="70" height="52" rx="14" /><rect x="268" y="206" width="70" height="52" rx="14" /></>}</g>}
        <g className="fc-eyes" fill="#2b2320">
          <ellipse className="fc-eye" cx="210" cy="233" rx="10" ry="12" />
          <ellipse className="fc-eye" cx="302" cy="233" rx="10" ry="12" />
        </g>
        {look.glasses && <g fill="none" stroke="#3a3a3a" strokeWidth="6">{look.glasses === 'round' ? <><circle cx="210" cy="232" r="33" /><circle cx="302" cy="232" r="33" /></> : <><rect x="174" y="206" width="70" height="52" rx="14" /><rect x="268" y="206" width="70" height="52" rx="14" /></>}<path d="M243 229q13-8 26 0M176 228l-28-5M336 228l28-5" /></g>}
        <g className="fc-brows" fill="none" stroke={look.brow} strokeWidth={look.style === 'swept' ? 17 : 10} strokeLinecap="round"><path d="M182 190q26-14 52 0" /><path d="M278 190q26-14 52 0" /></g>
        <Hat look={look} />
      </g>
    </svg>
  );
}
