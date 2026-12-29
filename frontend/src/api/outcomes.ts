import { announceChange } from '../lib/changed';
import { ApiError, type ApiProblem } from './component5';
import type {
  AddIloRequest,
  AssessmentBelowTargetDto,
  AttainmentTrendDto,
  CorrectiveActionEffectDto,
  CourseIloDto,
  CourseSummaryDto,
  CurriculumMapEntryDto,
  InstructorOfferingDto,
  MapIloToPloRequest,
  MappingStatus,
  OfferingAssessmentDto,
  OutcomeActionMessage,
  OutcomeMappingDto,
  PloAttainmentDto,
  PloCoverageSummaryDto,
  PloDto,
  ProgramLookupRow,
  RecordOutcomeAssessmentRequest,
  RecordedAssessmentDto,
  ReviewMappingStatus,
  SemesterLookupRow,
  UncoveredPloDto,
  UnmetAssessmentDto,
  UpdateIloRequest,
} from '../types/outcomes';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '/api';

async function send<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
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

function toProblem(status: number, data: unknown): ApiProblem {
  const d = (data ?? {}) as Record<string, unknown>;

  if (typeof d.reason === 'string') {
    return {
      message: String(d.message ?? 'Request failed.'),
      reason: d.reason,
      steps: String(d.steps ?? ''),
    };
  }

  if (d.errors && typeof d.errors === 'object') {
    const first = Object.values(d.errors as Record<string, string[]>)[0]?.[0];
    return {
      message: 'Some fields are not valid.',
      reason: first ?? 'Invalid input.',
      steps: 'Fix the highlighted input and try again.',
    };
  }

  if (status === 401) {
    return {
      message: 'You are signed out.',
      reason: 'Your session ended or you have not signed in.',
      steps: 'Sign in again to continue.',
    };
  }

  if (status === 403) {
    return {
      message: 'Access denied.',
      reason: 'Your current role or course assignment does not allow this action.',
      steps: 'Sign in with an authorized account or select one of your own courses/offerings.',
    };
  }

  return {
    message: 'Something went wrong.',
    reason: `The server answered with status ${status}.`,
    steps: 'Check that the backend API is running and try again.',
  };
}

function buildQuery(params: Record<string, string | number | undefined | null>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') {
      search.set(key, String(value));
    }
  }
  const encoded = search.toString();
  return encoded ? `?${encoded}` : '';
}

export const outcomesApi = {
  getPrograms: () => send<ProgramLookupRow[]>('/curriculum/programs'),
  getSemesters: () => send<SemesterLookupRow[]>('/dashboards/semesters'),

  getMyCourses: () => send<CourseSummaryDto[]>('/outcomes/my-courses'),
  getCourseIlos: (courseCode: string) =>
    send<CourseIloDto[]>(`/curriculum/courses/${encodeURIComponent(courseCode)}/ilos`),
  addIlo: (courseCode: string, body: AddIloRequest) =>
    send<CourseIloDto>(`/outcomes/courses/${encodeURIComponent(courseCode)}/ilos`, 'POST', body),
  updateIlo: (courseCode: string, iloCode: string, body: UpdateIloRequest) =>
    send<CourseIloDto>(
      `/outcomes/courses/${encodeURIComponent(courseCode)}/ilos/${encodeURIComponent(iloCode)}`,
      'PUT',
      body,
    ),

  getProgramPlos: (programId: number) =>
    send<PloDto[]>(`/outcomes/programs/${programId}/plos`),
  getMappings: (filters?: { programId?: number; courseCode?: string; status?: MappingStatus | '' }) =>
    send<OutcomeMappingDto[]>(`/outcomes/mappings${buildQuery(filters ?? {})}`),
  mapIloToPlo: (body: MapIloToPloRequest) =>
    send<OutcomeMappingDto>('/outcomes/mappings', 'POST', body),
  reviewMapping: (mappingId: number, mappingStatus: ReviewMappingStatus) =>
    send<OutcomeMappingDto>(`/outcomes/mappings/${mappingId}/review`, 'PUT', { mappingStatus }),

  getProgramCurriculumMap: (programId: number) =>
    send<CurriculumMapEntryDto[]>(`/curriculum/programs/${programId}/map`),
  getPloCoverageSummary: (programId: number) =>
    send<PloCoverageSummaryDto[]>(`/curriculum/programs/${programId}/plo-coverage`),
  getUncoveredPlos: (programId: number) =>
    send<UncoveredPloDto[]>(`/outcomes/programs/${programId}/uncovered-plos`),

  getMyOfferings: (semesterId?: number) =>
    send<InstructorOfferingDto[]>(`/outcomes/my-offerings${buildQuery({ semesterId })}`),
  getOfferingAssessments: (courseCode: string, semesterId: number, sectionId: string) =>
    send<OfferingAssessmentDto[]>(
      `/outcomes/offerings/assessments${buildQuery({ courseCode, semesterId, sectionId })}`,
    ),
  recordAssessment: (body: RecordOutcomeAssessmentRequest) =>
    send<RecordedAssessmentDto>('/outcomes/assessments', 'POST', body),

  getUnmetAssessments: () => send<UnmetAssessmentDto[]>('/outcomes/assessments/unmet'),
  addCorrectiveAction: (assessmentId: number, correctiveAction: string) =>
    send<OutcomeActionMessage>(`/outcomes/assessments/${assessmentId}/corrective-action`, 'PUT', {
      correctiveAction,
    }),
  trackCorrectiveActionEffect: (courseCode: string, iloCode: string) =>
    send<CorrectiveActionEffectDto[]>(
      `/outcomes/courses/${encodeURIComponent(courseCode)}/ilos/${encodeURIComponent(iloCode)}/effect`,
    ),

  getPloAttainment: (programId: number, semesterId: number, ploCode?: string) =>
    send<PloAttainmentDto[]>(
      `/outcomes/programs/${programId}/attainment${buildQuery({ semesterId, ploCode })}`,
    ),
  getAssessmentsBelowTarget: (programId: number, semesterId: number) =>
    send<AssessmentBelowTargetDto[]>(
      `/outcomes/programs/${programId}/assessments-below-target${buildQuery({ semesterId })}`,
    ),
  getAttainmentTrend: (programId: number) =>
    send<AttainmentTrendDto[]>(`/outcomes/programs/${programId}/attainment-trend`),
};
