import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MyTrainingRow, ToolRow, TrainingSessionRow } from '../../types/component4';
import { TrainingView } from './TrainingView';

const TOOLS: ToolRow[] = [
  { ToolID: 5, Name: 'AutoGrader AI', Description: null, Category: 'Assessment', Status: 'Suspended' },
  { ToolID: 1, Name: 'ChatGPT Edu', Description: 'Generative AI assistant', Category: 'Generative AI', Status: 'Approved' },
  { ToolID: 2, Name: 'GitHub Copilot', Description: null, Category: 'Code Assistant', Status: 'Approved' },
];

function session(overrides: Partial<TrainingSessionRow>): TrainingSessionRow {
  return {
    SessionID: 5,
    Title: 'ChatGPT Edu Advanced',
    SessionDate: '2027-01-10T00:00:00',
    Mode: 'Online',
    Trainer: 'Dr. Sara Hamdy',
    RemainingSeats: 15,
    Topic: 'Assessment with AI',
    DurationMinutes: 90,
    Capacity: 15,
    Platform: 'Zoom',
    MeetingLink: null,
    Venue: null,
    Campus: null,
    IsRegistered: 0,
    ...overrides,
  };
}

const FULL = session({ SessionID: 6, Title: 'ChatGPT Edu Basics', RemainingSeats: 0, Capacity: 3 });

function json(status: number, body: unknown) {
  return { ok: status < 300, status, json: async () => body } as Response;
}

/**
 * A tiny fake server: registering for session 5 succeeds (or fails with `registerError`) and
 * flips it to registered; cancelling flips it back.
 */
function mockApi(options: { registerError?: unknown } = {}) {
  let registered = false;
  const calls: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      calls.push(`${method} ${url.replace(/^.*\/api/, '')}`);
      if (url.endsWith('/innovation/tools')) return json(200, TOOLS);
      if (url.endsWith('/innovation/tools/1/sessions')) {
        return json(200, [
          registered ? session({ IsRegistered: 1, RemainingSeats: 14, MeetingLink: 'https://zoom.us/j/5555555555' }) : session({}),
          FULL,
        ]);
      }
      if (url.endsWith('/innovation/tools/2/sessions')) return json(200, []);
      if (url.endsWith('/innovation/training/mine')) {
        const mine: MyTrainingRow[] = registered
          ? [{ SessionID: 5, Title: 'ChatGPT Edu Advanced', ToolName: 'ChatGPT Edu', SessionDate: '2027-01-10T00:00:00', Mode: 'Online', Status: 'Scheduled', CanCancel: 1 }]
          : [];
        return json(200, mine);
      }
      if (url.endsWith('/training/sessions/5/register') && method === 'POST') {
        if (options.registerError) return json(400, options.registerError);
        registered = true;
        return json(200, { sessionId: 5, message: 'Member 3 registered for session 5. Remaining seats: 14.' });
      }
      if (url.endsWith('/training/sessions/5/register') && method === 'DELETE') {
        registered = false;
        return json(200, { sessionId: 5, message: 'Registration of member 3 in session 5 cancelled.' });
      }
      return json(404, null);
    }),
  );
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('TrainingView', () => {
  it('starts on the first approved tool and shows its upcoming sessions', async () => {
    mockApi();
    render(<TrainingView />);

    expect(await screen.findByText('ChatGPT Edu Advanced')).toBeInTheDocument();
    expect(screen.getByLabelText('Tool')).toHaveValue('1');
    expect(screen.getByRole('option', { name: 'AutoGrader AI (Suspended)' })).toBeInTheDocument();

    const open = screen.getByRole('row', { name: /ChatGPT Edu Advanced/ });
    expect(within(open).getByText('Online · Zoom')).toBeInTheDocument();
    expect(within(open).getByText('15 of 15')).toBeInTheDocument();
    // Not registered yet, so no meeting link.
    expect(within(open).queryByRole('link')).not.toBeInTheDocument();

    const full = screen.getByRole('row', { name: /ChatGPT Edu Basics/ });
    expect(within(full).getByText('Full')).toBeInTheDocument();
    expect(within(full).queryByRole('button')).not.toBeInTheDocument();
  });

  it('registers, then shows the session as registered with its meeting link, and can cancel', async () => {
    const calls = mockApi();
    render(<TrainingView />);

    await userEvent.click(await screen.findByRole('button', { name: 'Register for ChatGPT Edu Advanced' }));

    expect(await screen.findByText(/registered for session 5. Remaining seats: 14/)).toBeInTheDocument();
    expect(calls).toContain('POST /innovation/training/sessions/5/register');
    const row = await screen.findByRole('row', { name: /ChatGPT Edu Advanced.*Registered/ });
    expect(within(row).getByRole('link', { name: 'Meeting link' })).toHaveAttribute('href', 'https://zoom.us/j/5555555555');

    await userEvent.click(await screen.findByRole('button', { name: 'Cancel registration for ChatGPT Edu Advanced' }));

    expect(await screen.findByText(/session 5 cancelled/)).toBeInTheDocument();
    expect(calls).toContain('DELETE /innovation/training/sessions/5/register');
    await waitFor(() => expect(screen.getByText('You have not registered for any training yet.')).toBeInTheDocument());
  });

  it('opens on the tool it is given, for example after a dean schedules a session', async () => {
    mockApi();
    render(<TrainingView initialToolId={2} />);

    expect(await screen.findByText(/No upcoming sessions for GitHub Copilot/)).toBeInTheDocument();
    expect(screen.getByLabelText('Tool')).toHaveValue('2');
  });

  it('loads the sessions of another tool when it is chosen', async () => {
    mockApi();
    render(<TrainingView />);
    await screen.findByText('ChatGPT Edu Advanced');

    await userEvent.selectOptions(screen.getByLabelText('Tool'), '2');

    expect(await screen.findByText(/No upcoming sessions for GitHub Copilot/)).toBeInTheDocument();
  });

  it("shows the server's reason when registration fails", async () => {
    mockApi({
      registerError: {
        message: 'Registration failed.',
        reason: 'Session 5 is full.',
        steps: 'Refresh the sessions and pick an upcoming session that still has free seats.',
      },
    });
    render(<TrainingView />);

    await userEvent.click(await screen.findByRole('button', { name: 'Register for ChatGPT Edu Advanced' }));

    expect(await screen.findByText('Registration failed.')).toBeInTheDocument();
    expect(screen.getByText('Session 5 is full.')).toBeInTheDocument();
  });
});
