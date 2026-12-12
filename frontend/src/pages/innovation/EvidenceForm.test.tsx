import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NoticeState } from '../../components/Notice';
import type { MilestoneRow } from '../../types/component4';
import { EvidenceForm } from './EvidenceForm';

const MILESTONES: MilestoneRow[] = [
  { SeqNo: 1, Title: 'Write prompts', DueDate: '2026-03-15T00:00:00', CompletionDate: null, Status: 'Pending', IsOverdue: 'No' },
  { SeqNo: 2, Title: 'Pilot in one lab', DueDate: '2026-10-01T00:00:00', CompletionDate: null, Status: 'Pending', IsOverdue: 'No' },
];

function json(status: number, body: unknown) {
  return { ok: status < 300, status, json: async () => body } as Response;
}

/** Captures the FormData of the upload and answers with `reply`. */
function mockUpload(reply: Response) {
  const sent: { url: string; form: FormData | null } = { url: '', form: null };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      sent.url = url;
      sent.form = init?.body instanceof FormData ? init.body : null;
      return reply;
    }),
  );
  return sent;
}

function renderForm() {
  const onNotice = vi.fn<(notice: NoticeState) => void>();
  const onUploaded = vi.fn();
  render(<EvidenceForm initiativeId={1} milestones={MILESTONES} onNotice={onNotice} onUploaded={onUploaded} />);
  return { onNotice, onUploaded };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('EvidenceForm', () => {
  it('uploads a file as a form, linked to the chosen milestone', async () => {
    const sent = mockUpload(json(201, { initiativeId: 1, evidenceId: 4, filePathOrUrl: '/uploads/evidence/x.pdf', message: 'Evidence Lab survey uploaded for initiative 1, new EvidenceID 4.' }));
    const { onUploaded, onNotice } = renderForm();

    const file = new File(['%PDF'], 'survey.pdf', { type: 'application/pdf' });
    await userEvent.upload(screen.getByLabelText(/^File/), file);
    await userEvent.type(screen.getByLabelText('Evidence title'), 'Lab survey');
    await userEvent.selectOptions(screen.getByLabelText(/^Type/), 'Survey');
    await userEvent.selectOptions(screen.getByLabelText(/^For milestone/), '2');
    await userEvent.click(screen.getByRole('button', { name: 'Add evidence' }));

    await waitFor(() => expect(onUploaded).toHaveBeenCalledWith('Evidence Lab survey uploaded for initiative 1, new EvidenceID 4.'));
    expect(onNotice).not.toHaveBeenCalled();
    expect(sent.url).toMatch(/\/innovation\/initiatives\/1\/evidence$/);
    expect(sent.form?.get('Title')).toBe('Lab survey');
    expect(sent.form?.get('ArtifactType')).toBe('Survey');
    expect(sent.form?.get('MilestoneSeqNo')).toBe('2');
    expect(sent.form?.get('File')).toHaveProperty('name', 'survey.pdf');
    expect(sent.form?.has('Url')).toBe(false);
    // The form empties itself for the next upload.
    expect(screen.getByLabelText('Evidence title')).toHaveValue('');
  });

  it('sends a link instead of a file in link mode', async () => {
    const sent = mockUpload(json(201, { initiativeId: 1, evidenceId: 5, filePathOrUrl: 'https://drive.example.edu/x', message: 'ok' }));
    const { onUploaded } = renderForm();

    await userEvent.click(screen.getByLabelText('Paste a link'));
    await userEvent.type(screen.getByLabelText('Link'), 'https://drive.example.edu/x');
    await userEvent.type(screen.getByLabelText('Evidence title'), 'Recording');
    await userEvent.click(screen.getByRole('button', { name: 'Add evidence' }));

    await waitFor(() => expect(onUploaded).toHaveBeenCalled());
    expect(sent.form?.get('Url')).toBe('https://drive.example.edu/x');
    expect(sent.form?.has('File')).toBe(false);
    expect(sent.form?.has('MilestoneSeqNo')).toBe(false);
  });

  it('stops before sending when no file is chosen', async () => {
    const sent = mockUpload(json(201, {}));
    const { onNotice } = renderForm();

    await userEvent.type(screen.getByLabelText('Evidence title'), 'Lab survey');
    await userEvent.click(screen.getByRole('button', { name: 'Add evidence' }));

    expect(onNotice).toHaveBeenCalledWith(
      expect.objectContaining({ problem: expect.objectContaining({ reason: 'No file is chosen.' }) }),
    );
    expect(sent.url).toBe('');
  });

  it("shows the server's reason when the upload is refused", async () => {
    mockUpload(json(403, {
      message: 'Evidence not uploaded.',
      reason: "Only the initiative's submitter and its assigned members can change it.",
      steps: 'Open one of your own initiatives under My initiatives.',
    }));
    const { onNotice, onUploaded } = renderForm();

    await userEvent.click(screen.getByLabelText('Paste a link'));
    await userEvent.type(screen.getByLabelText('Link'), 'https://drive.example.edu/x');
    await userEvent.type(screen.getByLabelText('Evidence title'), 'Recording');
    await userEvent.click(screen.getByRole('button', { name: 'Add evidence' }));

    await waitFor(() =>
      expect(onNotice).toHaveBeenCalledWith({
        kind: 'error',
        problem: {
          message: 'Evidence not uploaded.',
          reason: "Only the initiative's submitter and its assigned members can change it.",
          steps: 'Open one of your own initiatives under My initiatives.',
        },
      }),
    );
    expect(onUploaded).not.toHaveBeenCalled();
  });
});
