import type {
  InitiativeDetail,
  InitiativeRegistered,
  MilestoneAdded,
  MyInitiativeRow,
  MyOfferingRow,
  SemesterRow,
  ToolRow,
} from '../types/component4';
import { send } from './component5';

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
};
