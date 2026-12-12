import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ROLES, type Session } from '../api/component5';
import type { CurriculumViewKey } from '../lib/curriculumViews';
import { CurriculumPage } from './CurriculumPage';

function session(roles: string[]): Session {
  return {
    memberId: 1,
    fullName: 'Test Member',
    universityIdNo: 'GIU-0001',
    email: 'test.member@giu-uni.de',
    phone: null,
    academicRank: null,
    employmentStatus: null,
    accountStatus: 'Active',
    facultyId: 1,
    roles,
    facultyName: 'Engineering',
    profilePictureUrl: null,
  };
}

function tabNames() {
  return screen.getAllByRole('tab').map((tab) => tab.textContent);
}

function selectedTab() {
  return screen.getByRole('tab', { selected: true }).textContent;
}

describe('CurriculumPage', () => {
  beforeEach(() => {
    // Every list the views load comes back empty; these tests only look at the navigation.
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, json: async () => [] }) as Response));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('asks for sign-in when there is no session', () => {
    render(<CurriculumPage session={null} />);
    expect(screen.getByText('Sign in to use the curriculum workflow.')).toBeInTheDocument();
    expect(screen.queryByRole('tab')).toBeNull();
  });

  it.each<[string, string[], string[]]>([
    ['an instructor', [ROLES.instructor], ['Catalog', 'My proposals']],
    ['a reviewer', [ROLES.reviewer], ['Catalog', 'Review queue']],
    ['a dean', [ROLES.dean], ['Catalog', 'Approvals', 'Versions']],
    ['university management', [ROLES.management], ['Catalog', 'Escalations']],
    ['a teaching assistant', [ROLES.ta], ['Catalog']],
    ['a system admin', [ROLES.admin], ['Catalog']],
  ])('shows only the tabs for %s', (_who, roles, expected) => {
    render(<CurriculumPage session={session(roles)} />);
    expect(tabNames()).toEqual(expected);
  });

  it('gives a member with two roles the tabs of both', () => {
    render(<CurriculumPage session={session([ROLES.instructor, ROLES.reviewer])} />);
    expect(tabNames()).toEqual(['Catalog', 'My proposals', 'Review queue']);
  });

  it('ignores a deep link to a view the member is not allowed to see', () => {
    render(<CurriculumPage session={session([ROLES.instructor])} initialView={'versions' as CurriculumViewKey} />);
    expect(selectedTab()).toBe('Catalog');
    expect(screen.queryByRole('tab', { name: 'Versions' })).toBeNull();
  });

  it('opens the view a deep link names when the member is allowed it', () => {
    render(<CurriculumPage session={session([ROLES.dean])} initialView="approvals" />);
    expect(selectedTab()).toBe('Approvals');
  });

  it('switches views when a tab is clicked and marks the active tab', async () => {
    render(<CurriculumPage session={session([ROLES.instructor, ROLES.reviewer])} />);
    expect(selectedTab()).toBe('Catalog');

    await userEvent.click(screen.getByRole('tab', { name: 'Review queue' }));
    expect(selectedTab()).toBe('Review queue');
    expect(screen.getByRole('heading', { name: 'Review queue' })).toBeInTheDocument();
  });
});
