import { createContext } from 'react';
import { component3Api } from '../api/component3';
import { component4Api } from '../api/component4';
import { component5Api, ROLES, type ActivityRow, type Session } from '../api/component5';
import type { FaceKey } from '../components/personal/faces';

/** What a member has done, counted from the records the app already keeps. */
export interface Facts {
  proposals: number;
  accepted: number;
  initiatives: number;
  milestones: number;
  evidence: number;
  results: number;
  actions: number;
  decisions: number;
  training: number;
}

export type FactKey = keyof Facts;
export type BadgeTone = 'black' | 'red' | 'gold';

export const NO_FACTS: Facts = { proposals: 0, accepted: 0, initiatives: 0, milestones: 0, evidence: 0, results: 0, actions: 0, decisions: 0, training: 0 };

/** A decision earns the same whether it is a yes or a no. */
export const POINTS: Record<FactKey, { points: number; label: string }> = {
  proposals: { points: 15, label: 'Send a proposal' },
  accepted: { points: 50, label: 'Get a proposal approved' },
  initiatives: { points: 50, label: 'Get an initiative approved' },
  milestones: { points: 25, label: 'Finish a milestone' },
  evidence: { points: 15, label: 'Attach a document' },
  results: { points: 10, label: 'Record a result' },
  actions: { points: 20, label: 'Write an action for a low result' },
  decisions: { points: 15, label: 'Decide on a request' },
  training: { points: 30, label: 'Complete a training' },
};

export const LEVELS: { name: string; from: number; face?: FaceKey }[] = [
  { name: 'Newcomer', from: 0 },
  { name: 'Contributor', from: 50, face: 'artist' },
  { name: 'Builder', from: 150, face: 'explorer' },
  { name: 'Scholar', from: 300, face: 'scientist' },
  { name: 'Mentor', from: 500, face: 'graduate' },
  { name: 'Expert', from: 800, face: 'astronaut' },
  { name: 'Laureate', from: 1200, face: 'laureate' },
];

/** The level that opens a character, or 1 for the ones everybody has. */
export function levelOf(face: FaceKey): number {
  return Math.max(1, LEVELS.findIndex((level) => level.face === face) + 1);
}

interface BadgeRule { id: string; name: string; rule: string; done: string; fact: FactKey; need: number; tone: BadgeTone }

const BADGES: BadgeRule[] = [
  { id: 'proposal-1', name: 'First proposal', rule: 'Send a proposal', done: '1 proposal sent', fact: 'proposals', need: 1, tone: 'black' },
  { id: 'proposal-3', name: 'Three proposals', rule: 'Send 3 proposals', done: '3 proposals sent', fact: 'proposals', need: 3, tone: 'red' },
  { id: 'accepted-1', name: 'Accepted', rule: 'Get a proposal approved', done: '1 proposal approved', fact: 'accepted', need: 1, tone: 'red' },
  { id: 'accepted-3', name: 'Curriculum shaper', rule: 'Get 3 proposals approved', done: '3 proposals approved', fact: 'accepted', need: 3, tone: 'gold' },
  { id: 'initiative-1', name: 'Innovator', rule: 'Get an initiative approved', done: '1 initiative approved', fact: 'initiatives', need: 1, tone: 'red' },
  { id: 'milestone-1', name: 'First milestone', rule: 'Finish a milestone', done: '1 milestone finished', fact: 'milestones', need: 1, tone: 'black' },
  { id: 'milestone-5', name: 'Five milestones', rule: 'Finish 5 milestones', done: '5 milestones finished', fact: 'milestones', need: 5, tone: 'gold' },
  { id: 'evidence-3', name: 'Well documented', rule: 'Attach 3 documents', done: '3 documents attached', fact: 'evidence', need: 3, tone: 'red' },
  { id: 'result-3', name: 'On the record', rule: 'Record 3 results', done: '3 results recorded', fact: 'results', need: 3, tone: 'black' },
  { id: 'action-1', name: 'Turnaround', rule: 'Write an action for a low result', done: '1 low result answered', fact: 'actions', need: 1, tone: 'red' },
  { id: 'decision-1', name: 'First decision', rule: 'Decide on a request', done: '1 request decided', fact: 'decisions', need: 1, tone: 'black' },
  { id: 'decision-5', name: 'Five decisions', rule: 'Decide on 5 requests', done: '5 requests decided', fact: 'decisions', need: 5, tone: 'red' },
  { id: 'decision-20', name: 'Steady hand', rule: 'Decide on 20 requests', done: '20 requests decided', fact: 'decisions', need: 20, tone: 'gold' },
  { id: 'training-1', name: 'First training', rule: 'Complete a training', done: '1 training completed', fact: 'training', need: 1, tone: 'black' },
  { id: 'training-3', name: 'Always learning', rule: 'Complete 3 trainings', done: '3 trainings completed', fact: 'training', need: 3, tone: 'gold' },
];

export interface Badge extends BadgeRule { have: number; earned: boolean }

export interface Progress {
  points: number;
  level: number;
  name: string;
  /** Points still missing for the next level, or null at the top. */
  left: number | null;
  /** 0 to 1, from this level to the next. */
  part: number;
  badges: Badge[];
  /** Only the work this member's roles can do. */
  ways: FactKey[];
}

function waysFor(roles: readonly string[]): FactKey[] {
  const ways: FactKey[] = [];
  if (roles.includes(ROLES.instructor)) ways.push('proposals', 'accepted', 'initiatives', 'milestones', 'evidence', 'results', 'actions');
  if ([ROLES.reviewer, ROLES.dean, ROLES.management].some((role) => roles.includes(role))) ways.push('decisions');
  return [...ways, 'training'];
}

export function measure(facts: Facts, roles: readonly string[]): Progress {
  const ways = waysFor(roles);
  const points = ways.reduce((sum, key) => sum + facts[key] * POINTS[key].points, 0);
  const level = LEVELS.filter((l) => points >= l.from).length;
  const here = LEVELS[level - 1];
  const next = LEVELS[level];
  return {
    points,
    level,
    name: here.name,
    left: next ? next.from - points : null,
    part: next ? (points - here.from) / (next.from - here.from) : 1,
    badges: BADGES.filter((b) => ways.includes(b.fact)).map((b) => ({ ...b, have: Math.min(facts[b.fact], b.need), earned: facts[b.fact] >= b.need })),
    ways,
  };
}

export function readActivity(rows: ActivityRow[]): Pick<Facts, 'evidence' | 'results' | 'actions' | 'decisions'> {
  const count = (test: (row: ActivityRow) => boolean) => rows.filter(test).length;
  return {
    evidence: count((r) => r.itemType === 'Evidence'),
    results: count((r) => r.itemType === 'Assessment' && r.actionType === 'Create'),
    actions: count((r) => r.itemType === 'Assessment' && r.actionType === 'Update'),
    decisions: count((r) => r.itemType === 'Approval' || /^(Reviewer|Dean|University) decision/.test(r.changeSummary ?? '')),
  };
}

const RUNNING = ['Approved', 'In Progress', 'Completed'];

/** Reads everything again. It fails as a whole, so a missing source never looks like lost points. */
export async function loadProgress(session: Session): Promise<Progress> {
  const teaches = session.roles.includes(ROLES.instructor);
  const [activity, training, proposals, initiatives] = await Promise.all([
    component5Api.myActivity(),
    component4Api.myTraining(),
    teaches ? component3Api.myProposals() : [],
    teaches ? component4Api.myInitiatives() : [],
  ]);
  const details = await Promise.all(initiatives.map((row) => component4Api.initiative(row.InitiativeID)));
  return measure({
    ...readActivity(activity),
    proposals: proposals.length,
    accepted: proposals.filter((p) => p.LatestDecision === 'Approved' && p.LatestDecisionLevel !== 'Reviewer').length,
    initiatives: initiatives.filter((row) => RUNNING.includes(row.Status)).length,
    milestones: details.flatMap((d) => d.milestones).filter((m) => m.Status === 'Completed').length,
    training: training.filter((row) => row.Status === 'Completed').length,
  }, session.roles);
}

export interface Seen { points: number; level: number; badges: string[] }

export interface Reward { points: number; level: number | null; badges: Badge[] }

export const seenOf = (now: Progress): Seen => ({ points: now.points, level: now.level, badges: now.badges.filter((b) => b.earned).map((b) => b.id) });

/** What is new since the member last looked. Null when nothing was gained. */
export function rewardSince(seen: Seen, now: Progress): Reward | null {
  const badges = now.badges.filter((b) => b.earned && !seen.badges.includes(b.id));
  const points = Math.max(0, now.points - seen.points);
  const level = now.level > seen.level ? now.level : null;
  return points || level || badges.length ? { points, level, badges } : null;
}

export const ProgressContext = createContext<Progress | null>(null);
