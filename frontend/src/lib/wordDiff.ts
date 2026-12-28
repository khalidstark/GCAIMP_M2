export interface DiffPart {
  text: string;
  changed: boolean;
}

export interface WordDiff {
  before: DiffPart[];
  after: DiffPart[];
}

const bare = (word: string) => word.toLowerCase().replace(/[.,;:!?"()]/g, '');

function group(words: string[], kept: Set<number>): DiffPart[] {
  const parts: DiffPart[] = [];
  words.forEach((word, i) => {
    const changed = !kept.has(i);
    const last = parts.at(-1);
    if (last?.changed === changed) last.text += ` ${word}`;
    else parts.push({ text: word, changed });
  });
  return parts;
}

/**
 * Marks the words that differ between two short texts (longest common subsequence). Texts that
 * share less than a third of their words are returned unmarked: colouring everything says nothing.
 */
export function wordDiff(before: string, after: string): WordDiff {
  const a = before.split(/\s+/).filter(Boolean);
  const b = after.split(/\s+/).filter(Boolean);
  const table = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      table[i][j] = bare(a[i]) === bare(b[j]) ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }

  const plain = { before: [{ text: before, changed: false }], after: [{ text: after, changed: false }] };
  if (table[0][0] * 3 < Math.min(a.length, b.length) || table[0][0] === 0) return plain;

  const keptA = new Set<number>();
  const keptB = new Set<number>();
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (bare(a[i]) === bare(b[j])) {
      keptA.add(i);
      keptB.add(j);
      i += 1;
      j += 1;
    } else if (table[i + 1][j] >= table[i][j + 1]) i += 1;
    else j += 1;
  }
  return { before: group(a, keptA), after: group(b, keptB) };
}
