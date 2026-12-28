import type { CSSProperties } from 'react';
import { bookColours } from '../../lib/book';

/** The course's book from the catalog shelf, small enough for a table row. */
export function BookSpine({ courseCode }: { courseCode: string }) {
  const [cover, text] = bookColours(courseCode);
  return (
    <span className="spw" aria-hidden="true">
      <span className="spn" style={{ '--w': '14px', '--c': cover, '--t': text } as CSSProperties} />
    </span>
  );
}
