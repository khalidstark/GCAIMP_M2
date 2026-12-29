import { announceChange } from '../lib/changed';
import type { SqlRow } from '../types/gcaimp';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '/api';

export interface ApiProblem {
  message: string;
  reason: string;
  steps: string;
}

export class ApiError extends Error {
  problem: ApiProblem;

  constructor(problem: ApiProblem) {
    super(problem.message);
    this.problem = problem;
  }
}

export interface Session {
  memberId: number;
  fullName: string;
  universityIdNo: string;
  email: string;
  phone: string | null;
  academicRank: string | null;
  employmentStatus: string | null;
  accountStatus: string;
  facultyId: number | null;
  roles: string[];
  facultyName: string | null;
  profilePictureUrl: string | null;
}

export interface MemberSummary {
  memberId: number;
  fullName: string;
  universityIdNo: string;
  email: string;
  phone: string | null;
  academicRank: string | null;
  employmentStatus: string | null;
  accountStatus: string;
  facultyId: number | null;
  facultyName: string | null;
  profilePictureUrl: string | null;
  roles: string[];
}

export interface MemberProfile extends MemberSummary {
  adminLevel: string | null;
  accessScopes: string[];
  deanOfFaculties: string[];
}

export const ROLES = {
  admin: 'System Admin',
  instructor: 'Academic Instructor',
  ta: 'Teaching Assistant',
  dean: 'Dean',
  management: 'University Management',
  reviewer: 'Curriculum Reviewer',
} as const;

/** One of the member's own rows in the audit log. */
export interface ActivityRow {
  logId: number;
  actionType: string;
  itemType: 'Proposal' | 'Approval' | 'Initiative' | 'Assessment' | 'Evidence';
  loggedAt: string;
  changeSummary: string | null;
}

export async function send<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method,
    credentials: 'include',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  const data = await response.json().catch(() => null);

  if (!response.ok) {
    throw new ApiError(toProblem(response.status, data));
  }

  if (method !== 'GET') announceChange();
  return data as T;
}

export async function sendFormData<T>(path: string, body: FormData): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: 'POST',
    credentials: 'include',
    body,
  });
  const data = await response.json().catch(() => null);

  if (!response.ok) {
    throw new ApiError(toProblem(response.status, data));
  }

  announceChange();
  return data as T;
}

function toProblem(status: number, data: unknown): ApiProblem {
  const d = (data ?? {}) as Record<string, unknown>;

  if (typeof d.reason === 'string') {
    return { message: String(d.message), reason: d.reason, steps: String(d.steps ?? '') };
  }

  if (d.errors && typeof d.errors === 'object') {
    const first = Object.values(d.errors as Record<string, string[]>)[0]?.[0];
    return { message: 'Some fields are not valid.', reason: first ?? 'Invalid input.', steps: 'Fix the field and try again.' };
  }

  if (status === 401) {
    return { message: 'You are signed out.', reason: 'Your session ended.', steps: 'Sign in again to continue.' };
  }

  return { message: 'Something went wrong.', reason: `The server answered with status ${status}.`, steps: 'Check the API is running and try again.' };
}

export function problemOf(error: unknown): ApiProblem {
  if (error instanceof ApiError) return error.problem;
  if (
    typeof error === 'object'
    && error !== null
    && 'problem' in error
    && typeof (error as { problem?: unknown }).problem === 'object'
    && (error as { problem?: unknown }).problem !== null
  ) {
    const candidate = (error as { problem: Partial<ApiProblem> }).problem;
    if (typeof candidate.message === 'string' && typeof candidate.reason === 'string') {
      return {
        message: candidate.message,
        reason: candidate.reason,
        steps: typeof candidate.steps === 'string' ? candidate.steps : '',
      };
    }
  }
  return { message: 'The server is not reachable.', reason: String(error), steps: 'Start the backend API and try again.' };
}

type Message = { message: string };

export const component5Api = {
  me: () => send<Session>('/auth/me'),
  login: (body: { email: string; password: string }) => send<Session>('/auth/login', 'POST', body),
  registerAdmin: (body: {
    fullName: string;
    universityIDNo: string;
    email: string;
    password: string;
    phone: string | null;
    academicRank: string | null;
    employmentStatus: string | null;
    facultyID: number | null;
    adminLevel: string;
  }) => send<Session>('/auth/register-admin', 'POST', body),
  logout: () => send<{ message: string }>('/auth/logout', 'POST'),
  myActivity: () => send<ActivityRow[]>('/members/me/activity'),
  myProfile: () => send<MemberProfile>('/members/me/profile'),
  uploadProfilePicture: (file: File) => {
    const body = new FormData();
    body.append('file', file);
    return sendFormData<{ profilePictureUrl: string }>('/auth/profile-picture', body);
  },
  members: () => send<MemberSummary[]>('/members'),
  member: (memberId: number) => send<MemberProfile>(`/members/${memberId}`),
  faculties: () => send<{ FacultyID: number; Name: string }[]>('/members/faculties'),
  instructors: () => send<{ MemberID: number; FullName: string }[]>('/members/instructors'),
  addMember: (body: {
    fullName: string;
    universityIDNo: string;
    email: string;
    phone: string | null;
    academicRank: string | null;
    employmentStatus: string | null;
    accountStatus: string;
    facultyID: number | null;
    password: string;
  }) => send<{ memberId: number; message: string }>('/members', 'POST', body),
  updateAccountStatus: (memberId: number, accountStatus: string) =>
    send<{ memberId: number; accountStatus: string; message: string }>(`/members/${memberId}/status`, 'PATCH', { accountStatus }),
  assignInstructor: (memberId: number, body: { researchArea: string | null; officeLocation: string | null; teachingLoad: number | null }) =>
    send<{ memberId: number; role: string; message: string }>(`/members/${memberId}/roles/instructor`, 'POST', body),
  assignTa: (memberId: number, body: { assistantLevel: string | null; supervisorID: number }) =>
    send<{ memberId: number; role: string; message: string }>(`/members/${memberId}/roles/ta`, 'POST', body),

  assignDean: (memberId: number, body: { facultyID: number; approvalAuthorityScope: string | null }) =>
    send<{ memberId: number; role: string; message: string }>(`/members/${memberId}/roles/dean`, 'POST', body),
  assignManagement: (memberId: number, body: { managementTitle: string | null; decisionAuthorityLevel: string | null; governanceScope: string | null }) =>
    send<{ memberId: number; role: string; message: string }>(`/members/${memberId}/roles/management`, 'POST', body),
  assignReviewer: (memberId: number, body: { reviewDomain: string | null; reviewAuthorityLevel: string | null; committeeMembership: string | null }) =>
    send<{ memberId: number; role: string; message: string }>(`/members/${memberId}/roles/reviewer`, 'POST', body),

  notifications: (unreadOnly: boolean) => send<SqlRow[]>(`/notifications?unreadOnly=${unreadOnly}`),
  unreadCount: () => send<{ unreadCount: number }>('/notifications/unread-count'),
  markRead: (notificationId: number) => send<Message>(`/notifications/${notificationId}/read`, 'POST'),
  broadcast: (body: { messageContent: string; urgency: string; category: string; targetRole: string }) =>
    send<Message>('/notifications/broadcast', 'POST', body),

  programs: () => send<SqlRow[]>('/accreditation/programs'),
  reviews: () => send<SqlRow[]>('/accreditation/reviews'),
  openReview: (body: {
    programID: number;
    accreditingBody: string;
    reviewType: string;
    reviewCycle: string;
    nextReviewDue: string | null;
  }) => send<Message>('/accreditation/reviews', 'POST', body),
  updateReview: (reviewId: number, body: { status: string; decision: string | null; submissionDate: string | null }) =>
    send<Message>(`/accreditation/reviews/${reviewId}`, 'PUT', body),

  semesters: () => send<SqlRow[]>('/dashboards/semesters'),
  facultyDashboard: (semesterId: number) => send<SqlRow>(`/dashboards/faculty?semesterId=${semesterId}`),
  universityDashboard: (semesterId: number) => send<SqlRow[]>(`/dashboards/university?semesterId=${semesterId}`),
  toolAdoption: () => send<SqlRow[]>('/dashboards/tool-adoption'),
};
