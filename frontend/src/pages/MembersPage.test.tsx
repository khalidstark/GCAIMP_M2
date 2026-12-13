import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ROLES, type MemberProfile, type MemberSummary, type Session } from '../api/component5';
import { MembersPage } from './MembersPage';

const SESSION: Session = {
  memberId: 1,
  fullName: 'System Admin',
  universityIdNo: 'GIU-0001',
  email: 'admin@giu.edu',
  phone: null,
  academicRank: 'Administrator',
  employmentStatus: 'Full-Time',
  accountStatus: 'Active',
  facultyId: null,
  roles: [ROLES.admin],
  facultyName: null,
  profilePictureUrl: null,
};

const TARGET: MemberSummary = {
  memberId: 2,
  fullName: 'New Member',
  universityIdNo: 'GIU-0002',
  email: 'new@giu.edu',
  phone: null,
  academicRank: 'Lecturer',
  employmentStatus: 'Full-Time',
  accountStatus: 'Active',
  facultyId: 4,
  facultyName: 'Engineering',
  profilePictureUrl: null,
  roles: [],
};

const PROFILE: MemberProfile = {
  ...TARGET,
  adminLevel: null,
  accessScopes: [],
  deanOfFaculties: [],
};

function response(data: unknown, status = 200) {
  return { ok: status < 300, status, json: async () => data } as Response;
}

describe('MembersPage', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('loads the signed-in member profile and uploads an accepted profile picture', async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request, _init?: RequestInit) => {
      if (String(url).endsWith('/members/me/profile')) return response(PROFILE);
      if (String(url).endsWith('/auth/profile-picture')) return response({ profilePictureUrl: '/uploads/avatars/new.png' });
      return response([]);
    });
    vi.stubGlobal('fetch', fetchMock);
    const onSessionChange = vi.fn<(session: Session) => void>();
    render(<MembersPage session={SESSION} onSessionChange={onSessionChange} />);
    expect(await screen.findByText('New Member')).toBeInTheDocument();

    const file = new File(['image'], 'avatar.png', { type: 'image/png' });
    await userEvent.upload(screen.getByLabelText('Upload picture'), file);

    await waitFor(() => expect(onSessionChange).toHaveBeenCalledWith({
      ...SESSION,
      profilePictureUrl: '/uploads/avatars/new.png',
    }));
    const uploadCall = fetchMock.mock.calls.find(([url]) => String(url).endsWith('/auth/profile-picture'));
    expect(uploadCall?.[1]).toEqual(expect.objectContaining({ method: 'POST', credentials: 'include' }));
    expect(uploadCall?.[1]?.body).toBeInstanceOf(FormData);
  });

  it('keeps faculty-wide statistics available only to System Admins', async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      if (String(url).endsWith('/members/me/profile')) return response(PROFILE);
      return response([]);
    });
    vi.stubGlobal('fetch', fetchMock);
    const instructorSession = { ...SESSION, roles: [ROLES.instructor] };

    render(<MembersPage session={instructorSession} onSessionChange={vi.fn()} />);

    expect(await screen.findByText('New Member')).toBeInTheDocument();
    expect(screen.queryByText('Faculty Member Statistics')).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalledWith(
      '/api/members/faculty-stats',
      expect.anything(),
    );
  });

  it('lets System Admins inspect members and update account status', async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const path = String(url);
      if (path.endsWith('/members/me/profile')) return response({ ...PROFILE, ...SESSION });
      if (path.endsWith('/members/2') && init?.method !== 'PATCH') return response(PROFILE);
      if (path.endsWith('/members/2/status')) return response({ memberId: 2, accountStatus: 'Suspended', message: 'Account status updated.' });
      if (path.endsWith('/members/2/roles/instructor')) return response({ memberId: 2, role: ROLES.instructor, message: 'Academic Instructor role assigned.' });
      if (path.endsWith('/members')) return response([TARGET]);
      if (path.endsWith('/members/instructors')) return response([{ MemberID: 8, FullName: 'Instructor' }]);
      return response([]);
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<MembersPage session={SESSION} onSessionChange={vi.fn()} />);
    expect(await screen.findByText('Faculty Member Statistics')).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: /New Member/ }));

    await screen.findByRole('heading', { name: 'New Member' });
    await userEvent.selectOptions(screen.getByLabelText('Account status'), 'Suspended');
    await userEvent.click(screen.getByRole('button', { name: 'Update status' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/members/2/status', expect.objectContaining({
      method: 'PATCH',
      credentials: 'include',
      body: JSON.stringify({ accountStatus: 'Suspended' }),
    })));
    expect(await screen.findByText('Account status updated.')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Assign instructor role' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/members/2/roles/instructor', expect.objectContaining({
      method: 'POST',
      credentials: 'include',
      body: JSON.stringify({ researchArea: null, officeLocation: null, teachingLoad: null }),
    })));
    expect(await screen.findByText('Academic Instructor role assigned.')).toBeInTheDocument();
  });

  it('creates an academic member account from the System Admin directory', async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const path = String(url);
      if (path.endsWith('/members/me/profile')) return response({ ...PROFILE, ...SESSION });
      if (path.endsWith('/members/faculties')) return response([{ FacultyID: 4, Name: 'Engineering' }]);
      if (path.endsWith('/members') && init?.method === 'POST') return response({ memberId: 10, message: 'Academic member and user account created.' });
      if (path.endsWith('/members')) return response([TARGET]);
      if (path.endsWith('/members/instructors')) return response([]);
      return response([]);
    });
    vi.stubGlobal('fetch', fetchMock);
    render(<MembersPage session={SESSION} onSessionChange={vi.fn()} />);
    await userEvent.click(await screen.findByRole('tab', { name: 'Add member' }));

    await userEvent.type(screen.getByLabelText('Full name'), 'Grace Hopper');
    await userEvent.type(screen.getByLabelText('University ID'), 'GIU-0010');
    await userEvent.type(screen.getByLabelText('Email'), 'grace@giu.edu');
    await userEvent.type(screen.getByLabelText('Initial password'), 'welcome123');
    await userEvent.selectOptions(screen.getByLabelText('Faculty'), '4');
    await userEvent.click(screen.getByRole('button', { name: 'Create academic member' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/members', expect.objectContaining({
      method: 'POST',
      credentials: 'include',
      body: JSON.stringify({
        fullName: 'Grace Hopper',
        universityIDNo: 'GIU-0010',
        email: 'grace@giu.edu',
        phone: null,
        academicRank: null,
        employmentStatus: null,
        accountStatus: 'Active',
        facultyID: 4,
        password: 'welcome123',
      }),
    })));
    expect(await screen.findByText(/Share the entered password with Grace Hopper securely/)).toBeInTheDocument();
  });
});
