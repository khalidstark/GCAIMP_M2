import { component3Api } from '../api/component3';
import { component4Api } from '../api/component4';
import { component5Api, ROLES, type Session } from '../api/component5';
import { outcomesApi } from '../api/outcomes';
import type { TabKey } from '../App';

export interface WorkItem {
  id: string;
  title: string;
  sub: string;
  /** yyyy-mm-dd…, or null when the database holds no date for it. */
  date: string | null;
  /** A due date counts down. "since" is the day it reached this member: the schema has no review deadline. */
  kind: 'due' | 'since';
  action: string;
  tab: TabKey;
  view?: string;
  milestone?: { initiativeId: number; seqNo: number; done: number; total: number };
  measure?: { attained: number; target: number };
  /** Position on the Reviewer, Dean, University route. */
  step?: 0 | 1 | 2;
  /** Stays off the Done list when it disappears, because it can also be cancelled. */
  passing?: boolean;
}

export interface WorkCounts {
  members?: number;
  suspended?: number;
  courses?: number;
  reviews?: number;
  unread?: number;
}

export interface Work {
  items: WorkItem[];
  counts: WorkCounts;
  /** True when at least one source did not answer. */
  partial: boolean;
}

const DAY = 86_400_000;

/** Whole days from today, in local time. Negative is in the past. */
export function daysFromToday(value: string, now = new Date()): number {
  const day = new Date(value);
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return Math.round((new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime() - start) / DAY);
}

export function relativeDay(item: Pick<WorkItem, 'date' | 'kind'>, now = new Date()): string {
  if (!item.date) return 'No date set';
  const days = daysFromToday(item.date, now);
  if (item.kind === 'since') {
    if (days >= 0) return 'Arrived today';
    return days === -1 ? 'Waiting 1 day' : `Waiting ${-days} days`;
  }
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  if (days === -1) return '1 day late';
  return days < 0 ? `${-days} days late` : `In ${days} days`;
}

/** Oldest first; work without a date goes last. */
export function sortWork(items: WorkItem[]): WorkItem[] {
  const time = (item: WorkItem) => (item.date ? new Date(item.date).getTime() : Number.POSITIVE_INFINITY);
  return [...items].sort((a, b) => {
    const [x, y] = [time(a), time(b)];
    return x === y ? a.id.localeCompare(b.id) : x - y;
  });
}

async function instructorProposals(): Promise<WorkItem[]> {
  const rows = await component3Api.myProposals();
  return rows
    .filter((p) => p.LatestDecision === 'Returned' && !(new Date(p.SubmissionDate) > new Date(p.LatestDecisionDate ?? 0)))
    .map((p) => ({
      id: `proposal-${p.ProposalID}`,
      title: p.Title,
      sub: p.LatestApprover ? `Returned by ${p.LatestApprover}` : 'Returned for changes',
      date: p.LatestDecisionDate,
      kind: 'since',
      action: 'Revise',
      tab: 'curriculum',
      view: 'my-proposals',
      step: p.LatestDecisionLevel === 'Reviewer' ? 0 : p.LatestDecisionLevel === 'University' ? 2 : 1,
    }));
}

async function instructorMilestones(): Promise<WorkItem[]> {
  const rows = await component4Api.myInitiatives();
  const active = rows.filter((r) => r.Status !== 'Completed' && r.Status !== 'Rejected').slice(0, 8);
  const details = await Promise.all(active.map((r) => component4Api.initiative(r.InitiativeID)));
  return details.flatMap((detail): WorkItem[] => {
    const next = detail.milestones.find((m) => m.Status !== 'Completed');
    if (!next || !detail.canEdit) return [];
    return [{
      id: `milestone-${detail.initiative.InitiativeID}-${next.SeqNo}`,
      title: next.Title,
      sub: detail.initiative.Title,
      date: next.DueDate,
      kind: 'due',
      action: 'Mark as done',
      tab: 'innovation',
      view: 'my-initiatives',
      milestone: {
        initiativeId: detail.initiative.InitiativeID,
        seqNo: next.SeqNo,
        done: detail.milestones.filter((m) => m.Status === 'Completed').length,
        total: detail.milestones.length,
      },
    }];
  });
}

async function instructorResults(): Promise<WorkItem[]> {
  const rows = await outcomesApi.getUnmetAssessments();
  return rows.filter((a) => !a.correctiveAction).map((a) => ({
    id: `result-${a.assessmentID}`,
    title: `Write the action for ${a.iloCode}`,
    sub: `${a.courseCode} ${a.sectionID}, ${a.instrument}`,
    date: null,
    kind: 'due',
    action: 'Write',
    tab: 'outcomes',
    view: 'instructor-assessments',
    measure: { attained: a.attainedValue, target: a.targetThreshold },
  }));
}

async function reviewerProposals(): Promise<WorkItem[]> {
  const programs = await component3Api.programs();
  const lists = await Promise.all(programs.map((p) => component3Api.pendingProposals(p.ProgramID)));
  return lists.flat().filter((p) => p.LatestDecision === null).map((p) => ({
    id: `proposal-${p.ProposalID}`,
    title: p.Title,
    sub: `From ${p.Proposer}`,
    date: p.SubmissionDate,
    kind: 'since',
    action: 'Review',
    tab: 'curriculum',
    view: 'review',
    step: 0,
  }));
}

async function reviewerMappings(): Promise<WorkItem[]> {
  const rows = await outcomesApi.getMappings({ status: 'Pending' });
  if (rows.length === 0) return [];
  return [{
    id: `mappings-${rows.map((m) => m.mappingID).join('-')}`,
    title: rows.length === 1 ? 'Check a new mapping' : `Check ${rows.length} new mappings`,
    sub: [...new Set(rows.map((m) => m.courseCode))].join(', '),
    date: null,
    kind: 'due',
    action: 'Check',
    tab: 'outcomes',
    view: 'reviewer-mappings',
  }];
}

async function reviewerAccreditation(counts: WorkCounts): Promise<WorkItem[]> {
  const rows = (await component5Api.reviews()).filter((r) => r.Status === 'Open' || r.Status === 'In Progress');
  counts.reviews = rows.length;
  return rows.filter((r) => r.NextReviewDue).map((r) => ({
    id: `review-${r.ReviewID}`,
    title: `${r.ProgramName} accreditation`,
    sub: `${r.AccreditingBody}, ${String(r.Status).toLowerCase()}`,
    date: String(r.NextReviewDue),
    kind: 'due',
    action: 'Open',
    tab: 'accreditation',
  }));
}

async function deanApprovals(): Promise<WorkItem[]> {
  const rows = await component3Api.facultyPendingApprovals();
  return rows.map((r) => ({
    id: `${r.ItemType.toLowerCase()}-${r.ItemID}`,
    title: r.Title,
    sub: `${r.ItemType} from ${r.Submitter}`,
    date: r.SubmissionDate,
    kind: 'since',
    action: 'Review',
    tab: r.ItemType === 'Proposal' ? 'curriculum' : 'innovation',
    view: 'approvals',
    step: 1,
  }));
}

async function managementEscalations(): Promise<WorkItem[]> {
  const rows = await component3Api.escalated();
  return rows.map((r) => ({
    id: `${r.ItemType.toLowerCase()}-${r.ItemID}`,
    title: r.Title,
    sub: `${r.ItemType}, ${r.Faculty}`,
    date: r.EscalationDate,
    kind: 'since',
    action: 'Decide',
    tab: 'curriculum',
    view: 'escalations',
    step: 2,
  }));
}

async function adminAccounts(counts: WorkCounts): Promise<WorkItem[]> {
  const rows = await component5Api.members();
  const closed = rows.filter((m) => m.accountStatus !== 'Active');
  counts.members = rows.length;
  counts.suspended = closed.length;
  return closed.map((m) => ({
    id: `account-${m.memberId}`,
    title: `${m.accountStatus} account`,
    sub: m.fullName,
    date: null,
    kind: 'due',
    action: 'Open',
    tab: 'members',
    view: String(m.memberId),
  }));
}

async function training(): Promise<WorkItem[]> {
  const rows = await component4Api.myTraining();
  return rows
    .filter((s) => s.Status === 'Scheduled' && daysFromToday(s.SessionDate) >= 0)
    .map((s) => ({
      id: `session-${s.SessionID}`,
      title: s.Title,
      sub: s.Mode ? `Training, ${s.Mode.toLowerCase()}` : 'Training',
      date: s.SessionDate,
      kind: 'due',
      action: 'Open',
      tab: 'innovation',
      view: 'training',
      passing: true,
    }));
}

/** Everything that waits for this member, read from the endpoints their roles already have. */
export async function loadWork(session: Session): Promise<Work> {
  const has = (role: string) => session.roles.includes(role);
  const counts: WorkCounts = {};
  const sources: Promise<WorkItem[]>[] = [training()];

  if (has(ROLES.instructor)) sources.push(instructorProposals(), instructorMilestones(), instructorResults());
  if (has(ROLES.reviewer)) sources.push(reviewerProposals(), reviewerMappings(), reviewerAccreditation(counts));
  if (has(ROLES.dean)) sources.push(deanApprovals());
  if (has(ROLES.management)) sources.push(managementEscalations());
  if (has(ROLES.admin)) sources.push(adminAccounts(counts));

  const extra = Promise.allSettled([
    component5Api.unreadCount().then((r) => { counts.unread = r.unreadCount; }),
    component3Api.courses().then((rows) => { counts.courses = rows.length; }),
  ]);
  const settled = await Promise.allSettled(sources);
  await extra;

  return {
    items: sortWork(settled.flatMap((s) => (s.status === 'fulfilled' ? s.value : []))),
    counts,
    partial: settled.some((s) => s.status === 'rejected'),
  };
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** One live line per page for the Overview list. */
export function pageLine(tab: TabKey, roles: readonly string[], work: Work | null): string {
  const waiting = (work?.items ?? []).filter((i) => i.tab === tab && !i.passing).length;
  const counts = work?.counts ?? {};
  switch (tab) {
    case 'members':
      if (!roles.includes(ROLES.admin) || counts.members === undefined) return 'Your card and your work';
      return `${plural(counts.members, 'member')}, ${counts.suspended ? `${counts.suspended} not active` : 'all active'}`;
    case 'curriculum':
      if (waiting) return `${waiting} waiting for you`;
      return counts.courses ? `${plural(counts.courses, 'course')} on the shelf` : 'Programs and courses';
    case 'curriculum-rag':
      return 'Check an exam against its lectures';
    case 'offerings':
      return roles.includes(ROLES.admin) ? 'Semesters, sections and assistants' : 'Your sections by semester';
    case 'innovation': {
      const seats = (work?.items ?? []).filter((i) => i.passing).length;
      if (waiting) return `${waiting} waiting for you`;
      return seats ? `${plural(seats, 'training session')} booked` : 'Initiatives and training';
    }
    case 'outcomes':
      if (roles.includes(ROLES.instructor) && waiting) return `${plural(waiting, 'result')} without an action`;
      return waiting ? 'New mappings to check' : 'Targets and results';
    case 'dashboards':
      return 'Numbers and the full report';
    case 'notifications':
      return counts.unread ? `${counts.unread} unread` : 'All read';
    case 'accreditation':
      return counts.reviews ? `${plural(counts.reviews, 'review')} open` : 'Every review on record';
    default:
      return '';
  }
}
