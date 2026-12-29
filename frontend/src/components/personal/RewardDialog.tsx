import { useEffect, useRef, useState } from 'react';
import { LEVELS, type Reward } from '../../lib/progress';
import { play, reducedMotion } from '../../lib/motion';
import { toPicture } from '../../lib/facePicture';
import { BadgePin } from './Badge';
import { Face } from './Face';
import { FACES, type FaceKey } from './faces';

interface Props {
  reward: Reward;
  onUse: (drawing: Promise<File>, face: FaceKey) => Promise<void>;
  onClose: () => void;
}

/** Paper strips in the three colours, thrown once from behind the prize. */
function burst(host: HTMLElement) {
  if (reducedMotion() || typeof host.animate !== 'function') return;
  for (let i = 0; i < 26; i += 1) {
    const strip = document.createElement('i');
    const angle = (i / 26) * Math.PI * 2 + 0.2;
    const far = 150 + ((i * 47) % 90);
    strip.className = `strip3 s${i % 3}`;
    host.append(strip);
    void play(strip, [
      { transform: 'translate(0,0) rotate(0) scale(.4)', opacity: 1 },
      { transform: `translate(${Math.cos(angle) * far}px,${Math.sin(angle) * far}px) rotate(${i * 40}deg) scale(1)`, opacity: 1, offset: 0.55 },
      { transform: `translate(${Math.cos(angle) * far * 1.15}px,${Math.sin(angle) * far + 90}px) rotate(${i * 70}deg) scale(1)`, opacity: 0 },
    ], { duration: 1500, delay: 260, fill: 'both' }).then(() => strip.remove());
  }
}

/** Shown once when a badge or a level is earned. */
export function RewardDialog({ reward, onUse, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const prize = useRef<HTMLDivElement>(null);
  const [saving, setSaving] = useState(false);
  const level = reward.level ? LEVELS[reward.level - 1] : null;
  const face = level?.face;

  useEffect(() => {
    const el = dialog.current;
    if (el && !el.open) el.showModal?.();
    if (prize.current) burst(prize.current);
  }, []);

  async function use() {
    const svg = prize.current?.querySelector<SVGSVGElement>('.prize-face svg');
    if (!svg || !face) return;
    setSaving(true);
    await onUse(toPicture(svg, face), face);
    setSaving(false);
    onClose();
  }

  const title = level ? `Level ${reward.level}, ${level.name}` : reward.badges.length === 1 ? reward.badges[0].name : `${reward.badges.length} new badges`;

  return (
    <dialog ref={dialog} className="reward" aria-label={title} onClose={onClose} onClick={(event) => event.target === event.currentTarget && dialog.current?.close()}>
      <div className="reward-in">
        <div className="prize" ref={prize}>
          {face && <span className="prize-face"><Face face={face} /></span>}
          {!face && reward.badges.slice(0, 3).map((badge) => <BadgePin key={badge.id} badge={badge} />)}
        </div>
        <h2>{title}</h2>
        <p>{face ? `${FACES[face].name} is now one of your characters.` : reward.badges.length === 1 ? reward.badges[0].done : reward.badges.map((b) => b.name).join(', ')}</p>
        {face && reward.badges.length > 0 && (
          <ul className="also">{reward.badges.slice(0, 4).map((badge) => <li key={badge.id}><BadgePin badge={badge} /><span>{badge.name}</span></li>)}</ul>
        )}
        <div className="reward-go">
          {face && <button type="button" className="btn btn-primary" disabled={saving} onClick={() => void use()}>{saving ? 'Saving…' : 'Use this character'}</button>}
          <button type="button" className={face ? 'btn btn-ghost' : 'btn btn-primary'} onClick={() => dialog.current?.close()}>{face ? 'Later' : 'Continue'}</button>
        </div>
      </div>
    </dialog>
  );
}
