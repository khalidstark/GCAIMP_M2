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
  email: string;
  roles: string[];
  facultyName: string | null;
}

export const ROLES = {
  admin: 'System Admin',
  instructor: 'Academic Instructor',
  ta: 'Teaching Assistant',
  dean: 'Dean',
  management: 'University Management',
  reviewer: 'Curriculum Reviewer',
} as const;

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
  return { message: 'The server is not reachable.', reason: String(error), steps: 'Start the backend API and try again.' };
}

type Message = { message: string };

export const component5Api = {
  me: () => send<Session>('/auth/me'),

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
