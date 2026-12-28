import type { CoverageLevel, CurriculumMapEntryDto } from '../types/outcomes';

export interface Stop {
  courseCode: string;
  ploCode: string;
  level: CoverageLevel;
  tested: boolean;
  /** Nothing between this course and skill has been approved yet. */
  waiting: boolean;
}

const DEPTH: Record<CoverageLevel, number> = { Introduced: 1, Reinforced: 2, Mastered: 3 };

/** One stop per course and skill: the deepest approved level, or the pending one when none is approved. */
export function stopsOf(entries: CurriculumMapEntryDto[]): Stop[] {
  const stops = new Map<string, Stop>();
  for (const entry of entries) {
    if (entry.mappingStatus === 'Rejected') continue;
    const key = `${entry.ploCode}|${entry.courseCode}`;
    const waiting = entry.mappingStatus !== 'Approved';
    const known = stops.get(key);
    if (!known || (known.waiting && !waiting)) {
      stops.set(key, { courseCode: entry.courseCode, ploCode: entry.ploCode, level: entry.coverageLevel, tested: entry.isAssessmentPoint, waiting });
    } else if (known.waiting === waiting) {
      if (DEPTH[entry.coverageLevel] > DEPTH[known.level]) known.level = entry.coverageLevel;
      known.tested ||= entry.isAssessmentPoint;
    }
  }
  return [...stops.values()];
}
