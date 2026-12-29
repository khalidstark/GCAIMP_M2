import { useContext } from 'react';
import { toPicture } from '../../lib/facePicture';
import { levelOf, ProgressContext } from '../../lib/progress';
import { Face } from './Face';
import { FACES, type FaceKey } from './faces';

export function FacePicker({ busy, current, onPick }: { busy: boolean; current: FaceKey | null; onPick: (file: Promise<File>, face: FaceKey) => void }) {
  const level = useContext(ProgressContext)?.level ?? 1;
  return (
    <div className="faces" role="group" aria-label="Characters">
      {Object.entries(FACES).map(([key, look]) => {
        const opens = levelOf(key);
        const locked = opens > level && current !== key;
        return (
          <button
            key={key}
            type="button"
            className={locked ? 'face-pick locked' : 'face-pick'}
            aria-label={locked ? `${look.name}, opens at level ${opens}` : look.name}
            title={locked ? `Opens at level ${opens}` : look.name}
            aria-pressed={current === key}
            disabled={busy || locked}
            onClick={(event) => {
              const svg = event.currentTarget.querySelector('svg');
              if (svg) onPick(toPicture(svg, key), key);
            }}
          >
            <Face face={key} still={locked} />
            {locked && <span className="face-lock">{opens}</span>}
          </button>
        );
      })}
    </div>
  );
}
