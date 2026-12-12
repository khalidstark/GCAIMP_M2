import type {
  InitiativeRegistered,
  MyInitiativeRow,
  MyOfferingRow,
  SemesterRow,
  ToolRow,
} from '../types/component4';
import { send } from './component5';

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
};
