import { useRef } from 'react';
import { Face } from './Face';
import { FACES, type FaceKey } from './faces';

/** Draws the chosen character into a PNG, so everyone else sees it as a normal profile picture. */
async function toPicture(svg: SVGSVGElement, face: FaceKey): Promise<File> {
  const copy = svg.cloneNode(true) as SVGSVGElement;
  copy.removeAttribute('class');
  copy.removeAttribute('style');
  copy.setAttribute('width', '512');
  copy.setAttribute('height', '512');
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(copy)], { type: 'image/svg+xml' }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    canvas.getContext('2d')?.drawImage(image, 0, 0, 512, 512);
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/png'));
    if (!blob) throw new Error('The picture could not be drawn.');
    return new File([blob], `${face}.png`, { type: 'image/png' });
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function FacePicker({ busy, current, onPick }: { busy: boolean; current: FaceKey | null; onPick: (file: Promise<File>, face: FaceKey) => void }) {
  const row = useRef<HTMLDivElement>(null);
  return (
    <div className="faces" role="group" aria-label="Characters" ref={row}>
      {Object.entries(FACES).map(([key, look]) => (
        <button
          key={key}
          type="button"
          className="face-pick"
          aria-label={look.name}
          title={look.name}
          aria-pressed={current === key}
          disabled={busy}
          onClick={(event) => {
            const svg = event.currentTarget.querySelector('svg');
            if (svg) onPick(toPicture(svg, key), key);
          }}
        >
          <Face face={key} />
        </button>
      ))}
    </div>
  );
}
