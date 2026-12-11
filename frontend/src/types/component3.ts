// Row shapes returned by the Component 3 endpoints (CurriculumController.cs).
// SQL rows arrive PascalCase; the wrapper objects (proposal history) arrive camelCase.

export type Decision = 'Approved' | 'Rejected' | 'Returned' | 'Escalated';
export type DecisionLevel = 'Reviewer' | 'Dean' | 'University';
export type VersionStatus = 'Draft' | 'Active' | 'Archived';
export type ChangeType = 'Added' | 'Removed' | 'Moved';
export type EscalatedItemType = 'Proposal' | 'Initiative';

export interface CourseRow {
  CourseCode: string;
  Title: string;
  Description: string | null;
  CreditHours: number;
  Level: string | null;
}

export interface ProgramRow {
  ProgramID: number;
  Name: string;
  DegreeLevel: string | null;
  TotalCreditHours: number | null;
  StandardDuration: string | null;
  Description: string | null;
  FacultyID: number;
}

export interface AssessmentRow {
  AssessmentID: number;
  CourseCode: string;
  ILOCode: string;
  Instrument: string;
  TargetThreshold: number;
  AttainedValue: number;
  TargetMet: number;
  Semester: string;
}

export interface VersionRow {
  ProgramID: number;
  ProgramName: string;
  FacultyID: number;
  FacultyName: string;
  VersionLabel: string;
  AcademicYear: string;
  EffectivePeriod: string;
  Status: VersionStatus;
  ApprovalDate: string | null;
}

export interface VersionCourseRow {
  StudySemesterNo: number;
  CourseCode: string;
  Title: string;
  CreditHours: number;
  IsMandatory: boolean;
}

export interface VersionChangeRow {
  CourseCode: string;
  ChangeType: ChangeType;
  OldStudySemester: number | null;
  NewStudySemester: number | null;
}

/** GET /curriculum/proposals/mine: one row per proposal, with its latest decision. */
export interface MyProposalRow {
  ProposalID: number;
  Title: string;
  Rationale: string;
  ModificationType: string;
  CurrentStateSummary: string | null;
  ProposedStateSummary: string | null;
  SubmissionDate: string;
  CourseCode: string;
  CourseTitle: string;
  ProgramID: number;
  ProgramName: string;
  VersionLabel: string;
  AcademicYear: string;
  AssessmentID: number | null;
  LatestDecision: Decision | null;
  LatestDecisionLevel: DecisionLevel | null;
  LatestDecisionDate: string | null;
  LatestComments: string | null;
  LatestApprover: string | null;
}

/** GET /curriculum/programs/{id}/pending-proposals (no decision date in this view). */
export interface PendingProposalRow {
  ProposalID: number;
  Title: string;
  ModificationType: string;
  CourseCode: string;
  Proposer: string;
  SubmissionDate: string;
  VersionLabel: string;
  AcademicYear: string;
  Rationale: string;
  CurrentStateSummary: string | null;
  ProposedStateSummary: string | null;
  LatestDecision: Decision | null;
  LatestDecisionLevel: DecisionLevel | null;
}

export interface ProposalRecord {
  ProposalID: number;
  Title: string;
  Rationale: string;
  ModificationType: string;
  CurrentStateSummary: string | null;
  ProposedStateSummary: string | null;
  SubmissionDate: string;
  ProposerID: number;
  ProposerName: string;
  CourseCode: string;
  CourseTitle: string;
  ProgramID: number;
  ProgramName: string;
  FacultyID: number;
  FacultyName: string;
  DeanID: number | null;
  VersionLabel: string;
  AcademicYear: string;
  AssessmentID: number | null;
}

export interface ApprovalRecordRow {
  Decision: Decision;
  DecisionLevel: DecisionLevel;
  Approver: string;
  DecisionDate: string;
  Comments: string | null;
}

export interface AuditRow {
  LogID: number;
  ActionType: string;
  ActorID: number;
  ActorName: string;
  LoggedAt: string;
  ChangeSummary: string;
}

/** GET /curriculum/proposals/{id}/history. Approval history is ordered oldest first. */
export interface ProposalHistory {
  proposal: ProposalRecord;
  approvalHistory: ApprovalRecordRow[];
  auditTrail: AuditRow[];
}

/** GET /curriculum/approvals/pending (Dean). Initiatives appear here too, read-only. */
export interface FacultyPendingRow {
  ItemType: EscalatedItemType;
  ItemID: number;
  Title: string;
  Submitter: string;
  SubmissionDate: string;
}

/** GET /curriculum/approvals/escalated (University Management). */
export interface EscalatedRow {
  ItemType: EscalatedItemType;
  ItemID: number;
  Title: string;
  Faculty: string;
  EscalationDate: string;
}

export interface ActionResult {
  message: string;
}

export interface ProposalSubmitted {
  proposalId: number;
  message: string;
}
