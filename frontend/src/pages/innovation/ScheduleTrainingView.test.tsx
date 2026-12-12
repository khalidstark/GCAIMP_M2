import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ToolRow } from '../../types/component4';
import { ScheduleTrainingView } from './ScheduleTrainingView';

const TOOLS: ToolRow[] = [
  { ToolID: 1, Name: 'ChatGPT Edu', Description: null, Category: 'Generative AI', Status: 'Approved' },
  { ToolID: 2, Name: 'GitHub Copilot', Description: null, Category: 'Code Assistant', Status: 'Approved' },
  { ToolID: 5, Name: 'AutoGrader AI', Description: null, Category: 'Assessment', Status: 'Suspended' },
];

function json(status: number, body: unknown) {
  return { ok: status < 300, status, json: async () => body } as Response;
}

/** Tools come from the fixture; the schedule POST is answered by `onPost`. */
function mockApi(onPost: (body: unknown) => Response) {
  const posted: unknown[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        const body = JSON.parse(String(init.body));
        posted.push(body);
        return onPost(body);
      }
      if (url.endsWith('/innovation/tools')) return json(200, TOOLS);
      return json(404, null);
    }),
  );
  return posted;
}

async function renderView() {
  const onOpenTraining = vi.fn();
  render(<ScheduleTrainingView onOpenTraining={onOpenTraining} />);
  await screen.findByRole('option', { name: 'GitHub Copilot' });
  return { onOpenTraining };
}

async function fillCommon() {
  await userEvent.selectOptions(screen.getByLabelText('Tool'), '2');
  await userEvent.type(screen.getByLabelText('Date'), '2030-03-01');
  await userEvent.type(screen.getByLabelText('Title'), 'Copilot in Programming Labs');
  await userEvent.type(screen.getByLabelText('Capacity'), '20');
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('ScheduleTrainingView', () => {
  it('does not let a suspended tool be picked', async () => {
    mockApi(() => json(500, null));
    await renderView();
    expect(screen.getByRole('option', { name: 'AutoGrader AI (Suspended)' })).toBeDisabled();
  });

  it('schedules an online session, then offers to open it in Training', async () => {
    const posted = mockApi(() =>
      json(201, { sessionId: 6, toolId: 2, message: 'Training session Copilot in Programming Labs scheduled (Online), new SessionID 6.' }),
    );
    const { onOpenTraining } = await renderView();

    await fillCommon();
    await userEvent.type(screen.getByLabelText('Platform'), 'Zoom');
    await userEvent.type(screen.getByLabelText(/^Meeting link/), 'https://zoom.us/j/1');
    await userEvent.click(screen.getByLabelText('A recording will be available'));
    await userEvent.click(screen.getByRole('button', { name: 'Schedule session' }));

    expect(await screen.findByText(/new SessionID 6/)).toBeInTheDocument();
    expect(posted).toEqual([
      {
        toolID: 2,
        title: 'Copilot in Programming Labs',
        topic: null,
        description: null,
        sessionDate: '2030-03-01',
        durationMinutes: null,
        trainer: null,
        capacity: 20,
        mode: 'Online',
        platform: 'Zoom',
        meetingLink: 'https://zoom.us/j/1',
        recordingAvailable: true,
        venue: null,
        campus: null,
        requiredEquipment: null,
      },
    ]);
    // The form is emptied, but keeps the tool for the next session.
    expect(screen.getByLabelText('Title')).toHaveValue('');
    expect(screen.getByLabelText('Tool')).toHaveValue('2');

    await userEvent.click(screen.getByRole('button', { name: 'See it in Training' }));
    expect(onOpenTraining).toHaveBeenCalledWith(2);
  });

  it('asks for a venue instead of a platform in person, and sends only in-person fields', async () => {
    const posted = mockApi(() => json(201, { sessionId: 7, toolId: 2, message: 'Scheduled.' }));
    await renderView();

    await fillCommon();
    await userEvent.type(screen.getByLabelText('Platform'), 'Zoom');
    await userEvent.click(screen.getByLabelText('In person'));
    expect(screen.queryByLabelText('Platform')).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Venue'), 'Lab B2.05');
    await userEvent.click(screen.getByRole('button', { name: 'Schedule session' }));

    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({ mode: 'In Person', venue: 'Lab B2.05', platform: null, meetingLink: null, recordingAvailable: false });
  });

  it('stops before sending when an online session has no platform', async () => {
    const posted = mockApi(() => json(201, {}));
    await renderView();

    await fillCommon();
    await userEvent.click(screen.getByRole('button', { name: 'Schedule session' }));

    expect(await screen.findByText('An online session needs a platform.')).toBeInTheDocument();
    expect(posted).toHaveLength(0);
  });

  it("shows the server's reason when scheduling is refused", async () => {
    mockApi(() =>
      json(400, {
        message: 'Session not scheduled.',
        reason: 'Tool 2 is suspended, no training can be scheduled for it.',
        steps: 'Fix the field named in the reason and schedule the session again.',
      }),
    );
    await renderView();

    await fillCommon();
    await userEvent.type(screen.getByLabelText('Platform'), 'Zoom');
    await userEvent.click(screen.getByRole('button', { name: 'Schedule session' }));

    expect(await screen.findByText('Tool 2 is suspended, no training can be scheduled for it.')).toBeInTheDocument();
  });
});
