import type {
  ActionResult,
  AssessmentRow,
  CourseRow,
  Decision,
  EscalatedRow,
  FacultyPendingRow,
  MyProposalRow,
  PendingProposalRow,
  ProgramRow,
  ProposalHistory,
  ProposalSubmitted,
  VersionChangeRow,
  VersionCourseRow,
  VersionRow,
} from '../types/component3';
import { send } from './component5';

export interface SubmitProposalBody {
  title: string;
  rationale: string;
  modificationType: string;
  currentStateSummary: string | null;
  proposedStateSummary: string | null;
  courseCode: string;
  programID: number;
  versionLabel: string;
  academicYear: string;
  assessmentID: number | null;
}

export interface ReviseProposalBody {
  rationale: string | null;
  proposedStateSummary: string | null;
}

export interface VersionRef {
  label: string;
  year: string;
}

function query(params: Record<string, string | number | undefined>) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}

const enc = encodeURIComponent;

export const component3Api = {
  // Catalog and lookups
  courses: () => send<CourseRow[]>('/curriculum/courses'),
  programs: () => send<ProgramRow[]>('/curriculum/programs'),
  assessments: () => send<AssessmentRow[]>('/curriculum/assessments'),

  // Curriculum versions
  versions: (options: { mineOnly?: boolean } = {}) =>
    send<VersionRow[]>(`/curriculum/versions${query({ mineOnly: options.mineOnly ? 'true' : undefined })}`),
  versionCourses: (programId: number, version: VersionRef) =>
    send<VersionCourseRow[]>(`/curriculum/programs/${programId}/versions/${enc(version.label)}/${enc(version.year)}`),
  compareVersions: (programId: number, baseline: VersionRef, target: VersionRef) =>
    send<VersionChangeRow[]>(
      `/curriculum/programs/${programId}/versions/compare${query({
        oldVersionLabel: baseline.label,
        oldAcademicYear: baseline.year,
        newVersionLabel: target.label,
        newAcademicYear: target.year,
      })}`,
    ),
  approveVersion: (body: { programID: number; versionLabel: string; academicYear: string }) =>
    send<ActionResult>('/curriculum/versions/approve', 'POST', body),

  // Instructor
  myProposals: () => send<MyProposalRow[]>('/curriculum/proposals/mine'),
  submitProposal: (body: SubmitProposalBody) => send<ProposalSubmitted>('/curriculum/proposals', 'POST', body),
  proposalHistory: (proposalId: number) => send<ProposalHistory>(`/curriculum/proposals/${proposalId}/history`),
  reviseProposal: (proposalId: number, body: ReviseProposalBody) =>
    send<ActionResult>(`/curriculum/proposals/${proposalId}/revise`, 'PUT', body),

  // Curriculum reviewer
  pendingProposals: (programId: number) =>
    send<PendingProposalRow[]>(`/curriculum/programs/${programId}/pending-proposals`),
  reviewProposal: (proposalId: number, body: { decision: Decision; comments: string | null }) =>
    send<ActionResult>(`/curriculum/proposals/${proposalId}/review`, 'POST', body),

  // Dean
  facultyPendingApprovals: () => send<FacultyPendingRow[]>('/curriculum/approvals/pending'),
  decideOnProposal: (proposalId: number, body: { decision: Decision; comments: string | null }) =>
    send<ActionResult>(`/curriculum/proposals/${proposalId}/decide`, 'POST', body),

  // University management
  escalated: () => send<EscalatedRow[]>('/curriculum/approvals/escalated'),
  universityDecision: (body: {
    itemType: 'Proposal' | 'Initiative';
    itemID: number;
    decision: Decision;
    comments: string | null;
  }) => send<ActionResult>('/curriculum/approvals/university-decision', 'POST', body),
};
