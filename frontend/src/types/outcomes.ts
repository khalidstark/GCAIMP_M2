export type CoverageLevel = 'Introduced' | 'Reinforced' | 'Mastered';
export type MappingStatus = 'Pending' | 'Approved' | 'Rejected';
export type ReviewMappingStatus = 'Approved' | 'Rejected';

export interface CourseSummaryDto {
  courseCode: string;
  title: string;
  description: string | null;
  creditHours: number;
  level: string | null;
}

export interface CourseIloDto {
  iloCode: string;
  statement: string;
  cognitiveLevel: string | null;
}

export interface PloDto {
  programID: number;
  ploCode: string;
  statement: string;
  category: string | null;
}

export interface OutcomeMappingDto {
  mappingID: number;
  programID: number;
  programName: string;
  ploCode: string;
  ploStatement: string;
  courseCode: string;
  courseTitle: string;
  iloCode: string;
  iloStatement: string;
  coverageLevel: CoverageLevel;
  isAssessmentPoint: boolean;
  mappingStatus: MappingStatus;
}

export interface CurriculumMapEntryDto {
  ploCode: string;
  ploStatement: string;
  courseCode: string;
  iloCode: string;
  iloStatement: string;
  coverageLevel: CoverageLevel;
  isAssessmentPoint: boolean;
  mappingStatus: MappingStatus;
}

export interface PloCoverageSummaryDto {
  ploCode: string;
  statement: string;
  introducedCourses: number;
  reinforcedCourses: number;
  masteredCourses: number;
  assessmentPoints: number;
}

export interface UncoveredPloDto {
  ploCode: string;
  statement: string;
}

export interface InstructorOfferingDto {
  semesterID: number;
  semester: string;
  courseCode: string;
  courseTitle: string;
  sectionID: string;
  deliveryMode: string | null;
  enrolledCount: number;
  status: string | null;
}

export interface OfferingAssessmentDto {
  assessmentID: number;
  iloCode: string;
  instrument: string;
  targetThreshold: number;
  attainedValue: number;
  result: 'Met' | 'Not Met' | string;
}

export interface RecordedAssessmentDto {
  assessmentID: number;
  courseCode: string;
  iloCode: string;
  semesterID: number;
  sectionID: string;
  mappingID: number;
  instrument: string;
  targetThreshold: number;
  attainedValue: number;
  targetMet: boolean;
  message: string;
}

export interface UnmetAssessmentDto {
  assessmentID: number;
  courseCode: string;
  iloCode: string;
  iloStatement: string;
  semester: string;
  sectionID: string;
  instrument: string;
  targetThreshold: number;
  attainedValue: number;
  correctiveAction: string | null;
}

export interface CorrectiveActionEffectDto {
  semesterID: number;
  semester: string;
  startDate: string;
  sectionID: string;
  instrument: string;
  targetThreshold: number;
  attainedValue: number;
  result: 'Met' | 'Not Met' | string;
  correctiveAction: string | null;
}

export interface PloAttainmentDto {
  programID: number;
  semesterID: number;
  semester: string;
  ploCode: string;
  statement: string;
  category: string | null;
  attainmentRate: number | null;
}

export interface AssessmentBelowTargetDto {
  assessmentID: number;
  courseCode: string;
  courseTitle: string;
  iloCode: string;
  sectionID: string;
  ploCode: string;
  instrument: string;
  targetThreshold: number;
  attainedValue: number;
  correctiveAction: string | null;
}

export interface AttainmentTrendDto {
  semesterID: number;
  semester: string;
  startDate: string;
  totalAssessments: number;
  metAssessments: number;
  metPercentage: number;
}

export interface OutcomeActionMessage {
  message: string;
}

export interface AddIloRequest {
  iloCode: string;
  statement: string;
  cognitiveLevel: string | null;
}

export interface UpdateIloRequest {
  statement: string | null;
  cognitiveLevel: string | null;
}

export interface MapIloToPloRequest {
  courseCode: string;
  iloCode: string;
  programID: number;
  ploCode: string;
  coverageLevel: CoverageLevel;
  isAssessmentPoint: boolean;
}

export interface RecordOutcomeAssessmentRequest {
  courseCode: string;
  iloCode: string;
  semesterID: number;
  sectionID: string;
  mappingID: number;
  instrument: string;
  description: string | null;
  targetThreshold: number;
  attainedValue: number;
  sampleSize: number | null;
  analysisNotes: string | null;
}

export interface ProgramLookupRow {
  ProgramID: number;
  Name: string;
  DegreeLevel: string | null;
  FacultyID: number;
}

export interface SemesterLookupRow {
  SemesterID: number;
  Label: string;
  StartDate: string;
  EndDate: string;
  IsCurrent: number;
}
