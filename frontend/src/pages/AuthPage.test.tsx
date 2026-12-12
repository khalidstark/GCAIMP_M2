import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Session } from '../api/component5';
import { AuthPage } from './AuthPage';

const SESSION: Session = {
  memberId: 7,
  fullName: 'Ada Admin',
  universityIdNo: 'GIU-0007',
  email: 'ada@giu.edu',
  phone: null,
  academicRank: null,
  employmentStatus: null,
  accountStatus: 'Active',
  facultyId: null,
  roles: ['System Admin'],
  facultyName: null,
  profilePictureUrl: null,
};

function response(data: unknown, status = 200) {
  return { ok: status < 300, status, json: async () => data } as Response;
}

describe('AuthPage', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('signs in with cookie credentials and returns the authenticated session', async () => {
    const fetchMock = vi.fn(async () => response(SESSION));
    vi.stubGlobal('fetch', fetchMock);
    const onAuthenticated = vi.fn<(session: Session) => void>();
    render(<AuthPage onAuthenticated={onAuthenticated} />);

    await userEvent.type(screen.getByLabelText('Email'), SESSION.email);
    await userEvent.type(screen.getByLabelText('Password'), 'secret123');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    await waitFor(() => expect(onAuthenticated).toHaveBeenCalledWith(SESSION));
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/login', expect.objectContaining({
      method: 'POST',
      credentials: 'include',
      body: JSON.stringify({ email: SESSION.email, password: 'secret123' }),
    }));
  });

  it('registers a System Admin with the profile fields and selected faculty', async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      if (String(url).endsWith('/members/faculties')) return response([{ FacultyID: 2, Name: 'Engineering' }]);
      return response(SESSION);
    });
    vi.stubGlobal('fetch', fetchMock);
    const onAuthenticated = vi.fn<(session: Session) => void>();
    render(<AuthPage onAuthenticated={onAuthenticated} />);
    await userEvent.click(screen.getByRole('button', { name: 'Register a System Admin account' }));
    await screen.findByRole('option', { name: 'Engineering' });

    await userEvent.type(screen.getByLabelText('Full name'), 'Ada Admin');
    await userEvent.type(screen.getByLabelText('University ID'), 'GIU-0007');
    await userEvent.type(screen.getByLabelText('Email'), 'ada@giu.edu');
    await userEvent.type(screen.getByLabelText('Password'), 'secret123');
    await userEvent.type(screen.getByLabelText('Confirm password'), 'secret123');
    await userEvent.selectOptions(screen.getByLabelText(/^Faculty/), '2');
    await userEvent.click(screen.getByRole('button', { name: 'Create System Admin account' }));

    await waitFor(() => expect(onAuthenticated).toHaveBeenCalledWith(SESSION));
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/register-admin', expect.objectContaining({
      method: 'POST',
      credentials: 'include',
      body: JSON.stringify({
        fullName: 'Ada Admin',
        universityIDNo: 'GIU-0007',
        email: 'ada@giu.edu',
        password: 'secret123',
        phone: null,
        academicRank: null,
        employmentStatus: null,
        facultyID: 2,
        adminLevel: 'Standard',
      }),
    }));
  });

  it('does not send registration when password confirmation differs', async () => {
    const fetchMock = vi.fn(async () => response([]));
    vi.stubGlobal('fetch', fetchMock);
    render(<AuthPage onAuthenticated={vi.fn()} />);
    await userEvent.click(screen.getByRole('button', { name: 'Register a System Admin account' }));
    await userEvent.type(screen.getByLabelText('Full name'), 'Ada Admin');
    await userEvent.type(screen.getByLabelText('University ID'), 'GIU-0007');
    await userEvent.type(screen.getByLabelText('Email'), 'ada@giu.edu');
    await userEvent.type(screen.getByLabelText('Password'), 'secret123');
    await userEvent.type(screen.getByLabelText('Confirm password'), 'otherpass');

    fireEvent.submit(screen.getByRole('button', { name: 'Create System Admin account' }).closest('form')!);

    expect(await screen.findByText('The passwords do not match.')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalledWith('/api/auth/register-admin', expect.anything());
  });
});
