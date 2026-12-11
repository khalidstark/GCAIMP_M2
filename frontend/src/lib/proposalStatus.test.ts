import { describe, expect, it } from 'vitest';
import { bucketOf, deriveStatus, type ProposalStatus, type StatusInput } from './proposalStatus';

// Dates mirror the seeded data in Insertions.sql (proposals 1 to 5 and their approval records).
const SUBMITTED_OCT_5 = '2026-10-05T10:15:00';
const RETURNED_OCT_12 = '2026-10-12T14:30:00';

describe('deriveStatus', () => {
  const cases: [string, StatusInput, Pick<ProposalStatus, 'key' | 'label' | 'tone'>][] = [
    [
      'no decision yet is awaiting review',
      { decision: null, level: null, submissionDate: SUBMITTED_OCT_5 },
      { key: 'awaiting', label: 'Awaiting review', tone: 'lav' },
    ],
    [
      'reviewer approval waits for the dean',
      { decision: 'Approved', level: 'Reviewer', decisionDate: '2026-10-01T10:00:00', submissionDate: '2026-09-25T12:00:00' },
      { key: 'reviewed', label: 'Reviewed, awaiting Dean', tone: 'lav' },
    ],
    [
      'dean approval is final',
      { decision: 'Approved', level: 'Dean', decisionDate: '2026-03-20T11:00:00', submissionDate: '2026-02-01T09:00:00' },
      { key: 'approved', label: 'Approved', tone: 'green' },
    ],
    [
      'university approval is final',
      { decision: 'Approved', level: 'University', decisionDate: '2026-11-01T09:00:00', submissionDate: '2026-10-01T09:00:00' },
      { key: 'approved', label: 'Approved by University', tone: 'green' },
    ],
    [
      'reviewer rejection',
      { decision: 'Rejected', level: 'Reviewer', decisionDate: '2026-10-01T10:00:00', submissionDate: '2026-09-01T10:00:00' },
      { key: 'rejected', label: 'Rejected by reviewer', tone: 'red' },
    ],
    [
      'dean rejection',
      { decision: 'Rejected', level: 'Dean', decisionDate: '2026-09-15T09:00:00', submissionDate: '2026-08-01T10:00:00' },
      { key: 'rejected', label: 'Rejected by Dean', tone: 'red' },
    ],
    [
      'university rejection',
      { decision: 'Rejected', level: 'University', decisionDate: '2026-11-01T09:00:00', submissionDate: '2026-10-01T09:00:00' },
      { key: 'rejected', label: 'Rejected by University', tone: 'red' },
    ],
    [
      'escalation goes up to the university',
      { decision: 'Escalated', level: 'Dean', decisionDate: '2026-10-20T12:00:00', submissionDate: '2026-09-25T12:00:00' },
      { key: 'escalated', label: 'Escalated to University', tone: 'lav' },
    ],
    [
      'a return with no later submission needs revision',
      { decision: 'Returned', level: 'Reviewer', decisionDate: RETURNED_OCT_12, submissionDate: SUBMITTED_OCT_5 },
      { key: 'returned', label: 'Returned for revision', tone: 'amber' },
    ],
    [
      'a return followed by a newer submission is resubmitted',
      { decision: 'Returned', level: 'Reviewer', decisionDate: RETURNED_OCT_12, submissionDate: '2026-10-20T08:00:00' },
      { key: 'resubmitted', label: 'Resubmitted', tone: 'lav' },
    ],
    [
      'a return with no decision date (reviewer queue) cannot prove a resubmission',
      { decision: 'Returned', level: 'Reviewer', submissionDate: '2026-10-20T08:00:00' },
      { key: 'returned', label: 'Returned for revision', tone: 'amber' },
    ],
    [
      'a return with an unparseable submission date stays returned',
      { decision: 'Returned', level: 'Reviewer', decisionDate: RETURNED_OCT_12, submissionDate: 'not a date' },
      { key: 'returned', label: 'Returned for revision', tone: 'amber' },
    ],
  ];

  it.each(cases)('%s', (_name, input, expected) => {
    expect(deriveStatus(input)).toMatchObject(expected);
  });

  it('matches the seeded proposals in Insertions.sql', () => {
    // #1 reviewer approval then dean approval (the dean's latest is the one that counts).
    expect(
      deriveStatus({ decision: 'Approved', level: 'Dean', decisionDate: '2026-03-20T11:00:00', submissionDate: '2026-03-01T09:30:00' }).key,
    ).toBe('approved');
    // #2 returned by the reviewer, not yet revised.
    expect(
      deriveStatus({ decision: 'Returned', level: 'Reviewer', decisionDate: RETURNED_OCT_12, submissionDate: SUBMITTED_OCT_5 }).key,
    ).toBe('returned');
    // #4 approved by the reviewer, waiting for the dean.
    expect(
      deriveStatus({ decision: 'Approved', level: 'Reviewer', decisionDate: '2026-10-01T10:00:00', submissionDate: '2026-09-25T12:00:00' }).key,
    ).toBe('reviewed');
    // #5 rejected by the dean.
    expect(
      deriveStatus({ decision: 'Rejected', level: 'Dean', decisionDate: '2026-09-15T09:00:00', submissionDate: '2026-09-01T08:00:00' }).key,
    ).toBe('rejected');
  });
});

describe('bucketOf', () => {
  it.each<[StatusInput, ReturnType<typeof bucketOf>]>([
    [{ decision: null, level: null }, 'open'],
    [{ decision: 'Approved', level: 'Reviewer' }, 'open'],
    [{ decision: 'Escalated', level: 'Dean' }, 'open'],
    [{ decision: 'Returned', level: 'Reviewer', decisionDate: RETURNED_OCT_12, submissionDate: '2026-10-20T08:00:00' }, 'open'],
    [{ decision: 'Returned', level: 'Reviewer', decisionDate: RETURNED_OCT_12, submissionDate: SUBMITTED_OCT_5 }, 'returned'],
    [{ decision: 'Approved', level: 'Dean' }, 'decided'],
    [{ decision: 'Rejected', level: 'University' }, 'decided'],
  ])('%j goes to %s', (input, bucket) => {
    expect(bucketOf(deriveStatus(input))).toBe(bucket);
  });
});
