// Row shapes returned by the Component 4 endpoints (InnovationController.cs).
// SQL rows arrive PascalCase, exactly as the columns are named in the database;
// the small result objects the controller builds itself (InitiativeRegistered) arrive camelCase.

export type ToolStatus = 'Approved' | 'Under Review' | 'Suspended';

/** The values allowed by the CHECK constraint on Innovation_Initiative.Status. */
export type InitiativeStatus =
  | 'Draft'
  | 'Pending Approval'
  | 'Returned'
  | 'Approved'
  | 'Rejected'
  | 'Escalated'
  | 'In Progress'
  | 'Completed';

/** GET /api/innovation/tools → dbo.Tool */
export interface ToolRow {
  ToolID: number;
  Name: string;
  Description: string | null;
  Category: string | null;
  Status: ToolStatus;
}

/** GET /api/dashboards/semesters (shared with Component 5). */
export interface SemesterRow {
  SemesterID: number;
  Label: string;
  StartDate: string;
  EndDate: string;
  IsCurrent: number;
}

/** GET /api/innovation/offerings/mine?semesterId= → dbo.ViewMyCourseOfferings */
export interface MyOfferingRow {
  CourseCode: string;
  CourseTitle: string;
  SectionID: string;
  DeliveryMode: string | null;
  EnrolledCount: number;
  Status: string | null;
}

/** GET /api/innovation/initiatives/mine → dbo.ViewMyInitiatives + dbo.CalculateInitiativeCompletion */
export interface MyInitiativeRow {
  InitiativeID: number;
  Title: string;
  Status: InitiativeStatus;
  RegistrationDate: string;
  ImplementationDeadline: string | null;
  CourseCode: string;
  CourseTitle: string;
  SectionID: string;
  Semester: string;
  /** For example "Submitter" or "Submitter, Lead". */
  MyRoles: string;
  /** 0–100; 0 when the initiative has no milestones yet. */
  CompletionPct: number | null;
}

/** POST /api/innovation/initiatives → 201 */
export interface InitiativeRegistered {
  initiativeId: number | null;
  message: string;
}

export type MilestoneStatus = 'Pending' | 'In Progress' | 'Delayed' | 'Completed';

/** One row of dbo.ViewInitiativeProgress. */
export interface MilestoneRow {
  SeqNo: number;
  Title: string;
  DueDate: string;
  CompletionDate: string | null;
  Status: MilestoneStatus;
  /** 'Yes' when the due date has passed and the milestone is not completed. */
  IsOverdue: 'Yes' | 'No';
}

/** The `initiative` part of GET /api/innovation/initiatives/{id}. */
export interface InitiativeHeader {
  InitiativeID: number;
  Title: string;
  Description: string | null;
  Motivation: string | null;
  Status: InitiativeStatus;
  RegistrationDate: string;
  ImplementationDeadline: string | null;
  CourseCode: string;
  CourseTitle: string;
  SectionID: string;
  Semester: string;
  TargetStartSemester: string;
  FacultyName: string;
  SubmitterName: string;
  AssessmentID: number | null;
}

/** One row of dbo.ViewInitiativeEvidence. */
export interface EvidenceRow {
  EvidenceID: number;
  Title: string;
  ArtifactType: string | null;
  MilestoneSeqNo: number | null;
  MilestoneTitle: string | null;
  UploadDate: string;
  /** A server path such as /uploads/evidence/initiative-1-….pdf, or an https:// link. */
  FilePathOrURL: string;
}

/** The most recent row of Approval_Record for an initiative. */
export interface LatestDecision {
  Decision: 'Approved' | 'Rejected' | 'Returned' | 'Escalated';
  DecisionLevel: 'Dean' | 'University' | 'Reviewer';
  DecisionDate: string;
  Comments: string | null;
  DeciderName: string;
}

/** GET /api/innovation/initiatives/{id} */
export interface InitiativeDetail {
  initiative: InitiativeHeader;
  milestones: MilestoneRow[];
  /** Newest first. */
  evidence: EvidenceRow[];
  /** Null until a dean (or University Management) has decided on it. */
  latestDecision: LatestDecision | null;
  /** 0–100, from dbo.CalculateInitiativeCompletion. */
  completionPct: number;
  /** True when the signed-in member may add and complete milestones. */
  canEdit: boolean;
}

/** POST /api/innovation/initiatives/{id}/milestones → 201 */
export interface MilestoneAdded {
  initiativeId: number;
  seqNo: number | null;
  message: string;
}

/** POST /api/innovation/initiatives/{id}/evidence → 201 */
export interface EvidenceUploaded {
  initiativeId: number;
  evidenceId: number | null;
  filePathOrUrl: string;
  message: string;
}

/** The four decisions a dean can take on a pending initiative. */
export type InitiativeDecision = 'Approved' | 'Rejected' | 'Returned' | 'Escalated';

/** GET /api/innovation/approvals/pending → dbo.ViewFacultyPendingApprovals (initiatives only) */
export interface PendingInitiativeRow {
  InitiativeID: number;
  Title: string;
  Submitter: string;
  RegistrationDate: string;
  CourseCode: string;
  CourseTitle: string;
  SectionID: string;
  Semester: string;
  CompletionPct: number | null;
}

/** POST /api/innovation/initiatives/{id}/decide */
export interface DecisionRecorded {
  initiativeId: number;
  decision: InitiativeDecision;
  /** False when the decision was saved but the submitter's notification could not be sent. */
  notified: boolean;
  message: string;
}

/** GET /api/innovation/tools/{toolId}/sessions → dbo.ViewAvailableTrainingSessions + session details */
export interface TrainingSessionRow {
  SessionID: number;
  Title: string;
  SessionDate: string;
  Mode: 'Online' | 'In Person' | null;
  Trainer: string | null;
  RemainingSeats: number;
  Topic: string | null;
  DurationMinutes: number | null;
  Capacity: number;
  Platform: string | null;
  /** Only given to members registered for the session. */
  MeetingLink: string | null;
  Venue: string | null;
  Campus: string | null;
  IsRegistered: number;
}

/** GET /api/innovation/training/mine → dbo.ViewMyTrainingHistory */
export interface MyTrainingRow {
  SessionID: number;
  Title: string;
  ToolName: string;
  SessionDate: string;
  Mode: 'Online' | 'In Person' | null;
  Status: 'Scheduled' | 'Completed' | 'Cancelled';
  CanCancel: number;
}

/** POST /api/innovation/training/sessions → 201 */
export interface SessionScheduled {
  sessionId: number | null;
  toolId: number;
  message: string;
}
