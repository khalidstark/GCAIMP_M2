import { describe, expect, it } from 'vitest';
import { LIMITS, validateComments, validateProposal, validateRevision, type ProposalDraft } from './validation';

const valid: ProposalDraft = {
  courseCode: 'CSEN601',
  programId: 1,
  versionLabel: 'v3',
  academicYear: '2026-2027',
  modificationType: 'Add Course',
  title: 'Add Machine Learning as a core course',
  rationale: 'AI skills are required by the market',
  currentStateSummary: 'Machine Learning is only an elective',
  proposedStateSummary: 'Machine Learning is core in semester 7',
  assessmentId: null,
};

describe('validateProposal', () => {
  it('accepts a complete draft', () => {
    expect(validateProposal(valid)).toBeNull();
  });

  it('accepts a draft without the optional fields', () => {
    expect(validateProposal({ ...valid, currentStateSummary: '', proposedStateSummary: '', assessmentId: null })).toBeNull();
  });

  it.each<[Partial<ProposalDraft>, string]>([
    [{ courseCode: '' }, 'No course is selected.'],
    [{ programId: null }, 'No program is selected.'],
    [{ versionLabel: '' }, 'No curriculum version is selected.'],
    [{ academicYear: '' }, 'No curriculum version is selected.'],
    [{ modificationType: '' }, 'No modification type is selected.'],
    [{ title: '   ' }, 'The title is empty.'],
    [{ rationale: '\n  ' }, 'The rationale is empty.'],
  ])('rejects %j with a reason and a fix', (override, reason) => {
    const problem = validateProposal({ ...valid, ...override });
    expect(problem).not.toBeNull();
    expect(problem?.message).toBe('Proposal not submitted.');
    expect(problem?.reason).toBe(reason);
    expect(problem?.steps.length).toBeGreaterThan(0);
  });

  it('enforces the title limit of 150 characters', () => {
    expect(validateProposal({ ...valid, title: 'x'.repeat(LIMITS.title) })).toBeNull();
    const problem = validateProposal({ ...valid, title: 'x'.repeat(LIMITS.title + 1) });
    expect(problem?.reason).toBe(`Title is ${LIMITS.title + 1} characters; the limit is ${LIMITS.title}.`);
  });

  it('enforces the rationale limit of 1000 characters', () => {
    expect(validateProposal({ ...valid, rationale: 'r'.repeat(LIMITS.rationale) })).toBeNull();
    expect(validateProposal({ ...valid, rationale: 'r'.repeat(LIMITS.rationale + 1) })?.reason).toContain('Rationale is');
  });

  it('enforces the summary limits on both states', () => {
    expect(validateProposal({ ...valid, currentStateSummary: 's'.repeat(LIMITS.summary + 1) })?.reason).toContain('Current state summary is');
    expect(validateProposal({ ...valid, proposedStateSummary: 's'.repeat(LIMITS.summary + 1) })?.reason).toContain('Proposed state summary is');
  });

  it('trims whitespace before checking the title', () => {
    expect(validateProposal({ ...valid, title: `  ${'x'.repeat(LIMITS.title)}  ` })).toBeNull();
  });
});

describe('validateRevision', () => {
  it('accepts a change to either field', () => {
    expect(validateRevision({ rationale: 'Clearer reasons', proposedStateSummary: '' })).toBeNull();
    expect(validateRevision({ rationale: '', proposedStateSummary: 'New proposed state' })).toBeNull();
  });

  it('rejects a revision where both fields are empty', () => {
    const problem = validateRevision({ rationale: '  ', proposedStateSummary: '' });
    expect(problem?.reason).toBe('Both the rationale and the proposed state summary are empty.');
    expect(problem?.steps).toContain('Update at least one');
  });

  it('checks the length of each field', () => {
    expect(validateRevision({ rationale: 'r'.repeat(LIMITS.rationale + 1), proposedStateSummary: '' })?.reason).toContain('Rationale is');
    expect(validateRevision({ rationale: 'ok', proposedStateSummary: 's'.repeat(LIMITS.summary + 1) })?.reason).toContain('Proposed state summary is');
  });
});

describe('validateComments', () => {
  it('allows an empty comment and one at the limit', () => {
    expect(validateComments('')).toBeNull();
    expect(validateComments('c'.repeat(LIMITS.comments))).toBeNull();
  });

  it('rejects a comment over the limit', () => {
    const problem = validateComments('c'.repeat(LIMITS.comments + 1));
    expect(problem?.message).toBe('Decision not recorded.');
    expect(problem?.reason).toContain(`the limit is ${LIMITS.comments}`);
  });
});
