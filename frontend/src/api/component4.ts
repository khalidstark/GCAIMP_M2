import type {
  DecisionRecorded,
  EvidenceUploaded,
  InitiativeDecision,
  InitiativeDetail,
  InitiativeRegistered,
  MilestoneAdded,
  MyTrainingRow,
  MyInitiativeRow,
  MyOfferingRow,
  PendingInitiativeRow,
  SessionScheduled,
  SemesterRow,
  ToolRow,
  TrainingSessionRow,
} from '../types/component4';
import { send, sendFormData } from './component5';

type Message = { message: string };

/** Body of POST /api/innovation/initiatives (RegisterInitiativeRequest in Component4Requests.cs). */
export interface RegisterInitiativeBody {
  title: string;
  description: string | null;
  motivation: string | null;
  courseCode: string;
  semesterID: number;
  sectionID: string;
  targetStartSemesterID: number;
  /** yyyy-mm-dd, or null for no deadline. */
  implementationDeadline: string | null;
  assessmentID: number | null;
}

/** Body of POST /api/innovation/initiatives/{id}/milestones. */
export interface AddMilestoneBody {
  title: string;
  description: string | null;
  /** yyyy-mm-dd */
  dueDate: string;
}

/** What the evidence form sends. Exactly one of `file` and `url` is set. */
export interface EvidenceUpload {
  title: string;
  artifactType: string | null;
  description: string | null;
  milestoneSeqNo: number | null;
  file: File | null;
  url: string | null;
}

/** Builds the multipart form; the field names match UploadEvidenceRequest in Component4Requests.cs. */
function evidenceForm(upload: EvidenceUpload): FormData {
  const form = new FormData();
  form.append('Title', upload.title);
  if (upload.artifactType) form.append('ArtifactType', upload.artifactType);
  if (upload.description) form.append('Description', upload.description);
  if (upload.milestoneSeqNo !== null) form.append('MilestoneSeqNo', String(upload.milestoneSeqNo));
  if (upload.file) form.append('File', upload.file);
  if (upload.url) form.append('Url', upload.url);
  return form;
}

/** Body of POST /api/innovation/training/sessions (ScheduleTrainingRequest in Component4Requests.cs). */
export interface ScheduleSessionBody {
  toolID: number;
  title: string;
  topic: string | null;
  description: string | null;
  /** yyyy-mm-dd */
  sessionDate: string;
  durationMinutes: number | null;
  trainer: string | null;
  capacity: number;
  mode: 'Online' | 'In Person';
  platform: string | null;
  meetingLink: string | null;
  recordingAvailable: boolean;
  venue: string | null;
  campus: string | null;
  requiredEquipment: string | null;
}

// Calls to InnovationController (/api/innovation/...). `send` adds the sign-in cookie and turns a
// failed response into an ApiError carrying the server's message, reason and fix steps.
export const component4Api = {
  // Lookups
  semesters: () => send<SemesterRow[]>('/dashboards/semesters'),
  myOfferings: (semesterId: number) => send<MyOfferingRow[]>(`/innovation/offerings/mine?semesterId=${semesterId}`),
  tools: () => send<ToolRow[]>('/innovation/tools'),

  // Instructor: initiatives
  myInitiatives: () => send<MyInitiativeRow[]>('/innovation/initiatives/mine'),
  registerInitiative: (body: RegisterInitiativeBody) =>
    send<InitiativeRegistered>('/innovation/initiatives', 'POST', body),

  // Initiative detail and milestones
  initiative: (initiativeId: number) => send<InitiativeDetail>(`/innovation/initiatives/${initiativeId}`),
  addMilestone: (initiativeId: number, body: AddMilestoneBody) =>
    send<MilestoneAdded>(`/innovation/initiatives/${initiativeId}/milestones`, 'POST', body),
  /** Marks a milestone completed today. */
  completeMilestone: (initiativeId: number, seqNo: number) =>
    send<Message>(`/innovation/initiatives/${initiativeId}/milestones/${seqNo}/complete`, 'POST', {}),

  // Approval
  requestApproval: (initiativeId: number) =>
    send<Message>(`/innovation/initiatives/${initiativeId}/request-approval`, 'POST', {}),

  // Dean decisions
  pendingInitiatives: () => send<PendingInitiativeRow[]>('/innovation/approvals/pending'),
  decide: (initiativeId: number, decision: InitiativeDecision, comments: string | null) =>
    send<DecisionRecorded>(`/innovation/initiatives/${initiativeId}/decide`, 'POST', { decision, comments }),

  // Training (every member)
  toolSessions: (toolId: number) => send<TrainingSessionRow[]>(`/innovation/tools/${toolId}/sessions`),
  myTraining: () => send<MyTrainingRow[]>('/innovation/training/mine'),
  registerForSession: (sessionId: number) =>
    send<Message>(`/innovation/training/sessions/${sessionId}/register`, 'POST', {}),
  cancelRegistration: (sessionId: number) => send<Message>(`/innovation/training/sessions/${sessionId}/register`, 'DELETE'),
  scheduleSession: (body: ScheduleSessionBody) => send<SessionScheduled>('/innovation/training/sessions', 'POST', body),

  // Evidence (sent as a form, because it can carry a file)
  uploadEvidence: (initiativeId: number, upload: EvidenceUpload) =>
    sendFormData<EvidenceUploaded>(`/innovation/initiatives/${initiativeId}/evidence`, evidenceForm(upload)),
};
