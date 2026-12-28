import { describe, expect, it } from 'vitest';
import type { CurriculumMapEntryDto } from '../types/outcomes';
import { stopsOf } from './curriculumMap';

const entry = (over: Partial<CurriculumMapEntryDto>): CurriculumMapEntryDto => ({
  ploCode: 'PLO1', ploStatement: 'P', courseCode: 'CSEN202', iloCode: 'ILO1', iloStatement: 'I',
  coverageLevel: 'Introduced', isAssessmentPoint: false, mappingStatus: 'Approved', ...over,
});

describe('stopsOf', () => {
  it('keeps the deepest approved level of a course for a skill', () => {
    const stops = stopsOf([entry({}), entry({ iloCode: 'ILO2', coverageLevel: 'Mastered', isAssessmentPoint: true })]);
    expect(stops).toEqual([{ courseCode: 'CSEN202', ploCode: 'PLO1', level: 'Mastered', tested: true, waiting: false }]);
  });

  it('does not let a pending mapping raise an approved one', () => {
    const stops = stopsOf([entry({ coverageLevel: 'Mastered', mappingStatus: 'Pending' }), entry({})]);
    expect(stops).toEqual([expect.objectContaining({ level: 'Introduced', waiting: false })]);
  });

  it('shows a course whose only mapping is pending as waiting, and drops rejected ones', () => {
    const stops = stopsOf([entry({ mappingStatus: 'Pending' }), entry({ courseCode: 'CSEN301', mappingStatus: 'Rejected' })]);
    expect(stops).toEqual([expect.objectContaining({ courseCode: 'CSEN202', waiting: true })]);
  });
});
