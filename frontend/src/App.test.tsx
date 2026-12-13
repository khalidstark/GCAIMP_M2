import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';

const mocks = vi.hoisted(() => ({
  me: vi.fn(),
  logout: vi.fn(),
  unreadCount: vi.fn(),
  getHealth: vi.fn(),
}));

vi.mock('./api/component5', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./api/component5')>();
  return {
    ...actual,
    component5Api: {
      ...actual.component5Api,
      me: mocks.me,
      logout: mocks.logout,
      unreadCount: mocks.unreadCount,
    },
  };
});

vi.mock('./api/gcaimp', () => ({
  gcaimpApi: {
    getHealth: mocks.getHealth,
    getCourses: vi.fn().mockResolvedValue([]),
    getSemesters: vi.fn().mockResolvedValue([]),
  },
}));

function makeSession(profilePictureUrl: string | null) {
  return {
    memberID: 1,
    universityIdNo: '1001',
    fullName: 'Abdullah Saad',
    email: 'abdullah@giu.edu',
    phone: '0100000000',
    academicRank: 'Admin',
    employmentStatus: 'FullTime',
    accountStatus: 'Active',
    facultyID: 1,
    facultyName: 'Informatics',
    roles: ['System Admin'],
    accessScopes: ['ALL'],
    profilePictureUrl,
  };
}

describe('App topbar avatar and AI Evaluation navigation label', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.unreadCount.mockResolvedValue({ unreadCount: 0 });
    mocks.getHealth.mockResolvedValue({
      status: 'ok',
      service: 'GCAIMP',
      databaseConnected: true,
      databaseName: 'GCAIMP',
      databaseError: null,
    });
  });

  it('shows AI Evaluation in navigation and renders the profile picture in the top-right avatar', async () => {
    mocks.me.mockResolvedValue(makeSession('/uploads/avatars/member-27.jpg'));
    render(<App />);

    const nav = await screen.findByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('button', { name: 'AI Evaluation' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Curriculum RAG' })).toBeNull();

    const avatarImg = screen.getByRole('img', { name: 'Abdullah Saad profile' });
    expect(avatarImg).toHaveAttribute('src', '/uploads/avatars/member-27.jpg');

    fireEvent.error(avatarImg);
    expect(screen.queryByRole('img', { name: 'Abdullah Saad profile' })).toBeNull();
    expect(screen.getByText('AS')).toBeInTheDocument();
  });

  it('falls back to initials in the top-right avatar when no profile picture is set', async () => {
    mocks.me.mockResolvedValue(makeSession(null));
    render(<App />);

    const nav = await screen.findByRole('navigation', { name: 'Main' });
    expect(within(nav).getByRole('button', { name: 'AI Evaluation' })).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: 'Abdullah Saad profile' })).toBeNull();
    expect(screen.getByText('AS')).toBeInTheDocument();
  });

  it('supports role-scoped topbar search navigation and displays sign-out confirmation', async () => {
    mocks.me.mockResolvedValue(makeSession(null));
    mocks.logout.mockResolvedValue({ message: 'Signed out successfully.' });
    const user = userEvent.setup();
    render(<App />);

    const searchInput = await screen.findByLabelText('Search');
    await user.type(searchInput, 'AI');
    const results = await screen.findByRole('listbox', { name: 'Matching sections' });
    await user.click(within(results).getByRole('option', { name: 'AI Evaluation' }));

    expect(await screen.findByRole('heading', { name: 'Course materials & evidence' })).toBeInTheDocument();
    expect(searchInput).toHaveValue('');

    await user.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(await screen.findByText('Signed out successfully.')).toBeInTheDocument();
  });
});
