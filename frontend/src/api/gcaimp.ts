import { apiGet, apiPost } from './client';
import type { HealthStatus, SqlRow } from '../types/gcaimp';

export const gcaimpApi = {
  getHealth: () => apiGet<HealthStatus>('/health'),
  getFacultyMemberStats: () => apiGet<SqlRow[]>('/members/faculty-stats'),
  getPrograms: () => apiGet<SqlRow[]>('/curriculum/programs'),
  getCourses: () => apiGet<SqlRow[]>('/curriculum/courses'),
  getSemesters: () => apiGet<SqlRow[]>('/offerings/semesters'),
  getAccreditationOverview: () => apiGet<SqlRow[]>('/offerings/accreditation/overview'),
  getTools: () => apiGet<SqlRow[]>('/innovation/tools'),
  getInitiativeStatsByType: () => apiGet<SqlRow[]>('/innovation/stats-by-type'),
  addSemester: (body: { name: string; academicYear: string; startDate: string; endDate: string }) =>
    apiPost<{ message?: string }, typeof body>('/offerings/semesters', body),
  getOfferingCourses: () => apiGet<SqlRow[]>('/offerings/courses'),
  getOfferingInstructors: () => apiGet<SqlRow[]>('/offerings/instructors'),
  getOfferingTeachingAssistants: () => apiGet<SqlRow[]>('/offerings/teaching-assistants'),
  listOfferings: (semesterId?: number) =>
    apiGet<SqlRow[]>(`/offerings${semesterId ? `?semesterId=${semesterId}` : ''}`),
  createOffering: (body: {
    courseCode: string;
    semesterID: number;
    sectionID: string;
    deliveryMode: string;
    enrolledCount: number;
    instructorID: number;
  }) => apiPost<{ message: string }, typeof body>('/offerings', body),
  assignTeachingAssistant: (body: {
    courseCode: string;
    semesterID: number;
    sectionID: string;
    taid: number;
  }) => apiPost<{ message: string }, typeof body>('/offerings/teaching-assistant', body),
  getMyInstructorOfferings: (semesterId: number) =>
    apiGet<SqlRow[]>(`/offerings/mine/instructor?semesterId=${semesterId}`),
  getMyTeachingAssistantOfferings: (semesterId?: number) =>
    apiGet<SqlRow[]>(`/offerings/mine/teaching-assistant${semesterId ? `?semesterId=${semesterId}` : ''}`),
  addProgram: (body: {
    name: string;
    degreeLevel: string | null;
    totalCreditHours: number | null;
    standardDuration: string | null;
    description: string | null;
    facultyID: number;
  }) => apiPost<{ message?: string }, typeof body>('/curriculum/programs', body),
  addCourse: (body: {
    courseCode: string;
    title: string;
    description: string | null;
    creditHours: number;
    level: string | null;
    courseType: string;
    defaultStudySemester: number | null;
    requiredForProgram: string | null;
    electivePool: string | null;
    minSelectionRule: string | null;
  }) => apiPost<{ message?: string }, typeof body>('/curriculum/courses', body),
};
