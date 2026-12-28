import { useState } from 'react';
import { readStore } from '../../lib/store';
import { Face } from './Face';
import { liveFace } from './faces';

/** A member's picture: their living character, their photo, or their initials. */
export function Portrait({ name, idNo, url, alt = '' }: { name: string; idNo: string; url: string | null; alt?: string }) {
  const [failed, setFailed] = useState<string | null>(null);
  const face = liveFace(idNo, url, (key) => readStore(key, null));
  if (face) return <Face face={face} />;
  if (url && url !== failed) return <img src={url} alt={alt} onError={() => setFailed(url)} />;
  return <span aria-hidden="true">{name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase()}</span>;
}
