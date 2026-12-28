import { describe, expect, it } from 'vitest';
import { wordDiff } from './wordDiff';

describe('wordDiff', () => {
  it('marks only the words that changed', () => {
    const diff = wordDiff('Written midterm 25%.', 'Lab midterm 25%.');
    expect(diff.before).toEqual([{ text: 'Written', changed: true }, { text: 'midterm 25%.', changed: false }]);
    expect(diff.after).toEqual([{ text: 'Lab', changed: true }, { text: 'midterm 25%.', changed: false }]);
  });

  it('leaves unrelated texts unmarked', () => {
    const diff = wordDiff('No lab at all', 'Students build one project weekly');
    expect(diff.before).toEqual([{ text: 'No lab at all', changed: false }]);
    expect(diff.after).toEqual([{ text: 'Students build one project weekly', changed: false }]);
  });

  it('ignores case and punctuation', () => {
    expect(wordDiff('Two lectures.', 'two lectures').after.every((p) => !p.changed)).toBe(true);
  });
});
