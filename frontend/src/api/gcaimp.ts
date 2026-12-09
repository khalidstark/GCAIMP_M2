import { apiGet } from './client';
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
};
