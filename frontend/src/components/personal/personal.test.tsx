import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useTrash } from '../../lib/trash';
import { Letters } from './Letters';
import { liveFace } from './faces';
import { ReminderTab } from './ReminderTab';
import { TrashDialog } from './TrashDialog';

const mocks = vi.hoisted(() => ({ notifications: vi.fn(), deleteMaterial: vi.fn() }));
vi.mock('../../api/component5', async (original) => ({ ...(await original<object>()), component5Api: { notifications: mocks.notifications } }));
vi.mock('../../api/curriculumRag', () => ({ curriculumRagApi: { deleteMaterial: mocks.deleteMaterial } }));

beforeEach(() => {
  vi.clearAllMocks();
  HTMLDialogElement.prototype.showModal = function showModal() { this.open = true; };
});
afterEach(() => vi.useRealTimers());

describe('Letters', () => {
  it('reads as one name and keeps joined scripts whole', () => {
    const { container, rerender } = render(<Letters text="Sara Hamdy" />);
    expect(screen.getByText('Sara Hamdy')).toBeInTheDocument();
    expect(container.querySelectorAll('i')).toHaveLength(9);
    rerender(<Letters text="سارة حمدي" />);
    expect(container.querySelectorAll('i')).toHaveLength(2);
  });
});

describe('liveFace', () => {
  it('stops when the picture was replaced by another one', () => {
    const read = () => ({ face: 'professor', url: '/a.png' });
    expect(liveFace('1', '/a.png', read)).toBe('professor');
    expect(liveFace('1', '/photo.jpg', read)).toBeNull();
  });
});

describe('ReminderTab', () => {
  it('greets, folds away, then comes back for something urgent', async () => {
    vi.useFakeTimers();
    mocks.notifications.mockResolvedValue([{ NotificationID: 4, Urgency: 'High', MessageContent: 'Proposals close today.' }]);
    const { container } = render(<ReminderTab unread={2} quiet={false} onOpen={() => undefined} />);
    const tab = () => container.querySelector('.remind');
    await act(async () => vi.advanceTimersByTimeAsync(10));
    await act(async () => vi.advanceTimersByTimeAsync(600));
    expect(tab()).toHaveClass('in');
    await act(async () => vi.advanceTimersByTimeAsync(9000));
    expect(tab()).not.toHaveClass('in');
    await act(async () => vi.advanceTimersByTimeAsync(55_000));
    expect(tab()).toHaveClass('in');
    expect(tab()).toHaveTextContent('Still urgentProposals close today.');
  });
});

function Shelf({ member }: { member: number }) {
  const trash = useTrash(member);
  return (
    <>
      <button type="button" onClick={() => trash.put({ kind: 'material', id: 3, title: 'Old slides', detail: 'CS101' })}>throw</button>
      <p>{trash.has('material', 3) ? 'hidden' : 'on the shelf'}</p>
      <TrashDialog member={member} onClose={() => undefined} />
    </>
  );
}

describe('Trash', () => {
  it('puts things back without touching the server', async () => {
    const user = userEvent.setup();
    render(<Shelf member={901} />);
    await user.click(screen.getByText('throw'));
    expect(screen.getByText('hidden')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Put back' }));
    expect(screen.getByText('on the shelf')).toBeInTheDocument();
    expect(mocks.deleteMaterial).not.toHaveBeenCalled();
  });

  it('asks once more before deleting, and keeps the item when the server refuses', async () => {
    const user = userEvent.setup();
    mocks.deleteMaterial.mockRejectedValueOnce(new Error('no')).mockResolvedValue(undefined);
    render(<Shelf member={902} />);
    await user.click(screen.getByText('throw'));
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    expect(mocks.deleteMaterial).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Delete for good?' }));
    expect(screen.getByText('Old slides')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await user.click(screen.getByRole('button', { name: 'Delete for good?' }));
    expect(screen.getByText('The trash is empty.')).toBeInTheDocument();
    expect(screen.getByText('hidden')).toBeInTheDocument();
  });
});
