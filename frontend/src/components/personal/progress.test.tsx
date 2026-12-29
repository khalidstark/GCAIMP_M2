import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ROLES } from '../../api/component5';
import { measure, NO_FACTS, ProgressContext } from '../../lib/progress';
import { FacePicker } from './FacePicker';
import { ProgressSection } from './ProgressSection';
import { RewardDialog } from './RewardDialog';

const now = measure({ ...NO_FACTS, proposals: 4 }, [ROLES.instructor]);

describe('progress on screen', () => {
  it('shows the level, how far the next one is and what a badge still needs', () => {
    render(<ProgressContext.Provider value={now}><ProgressSection /></ProgressContext.Provider>);
    expect(screen.getByText('Contributor')).toBeInTheDocument();
    expect(screen.getByText('90 to level 3')).toBeInTheDocument();
    expect(screen.getByText('0 of 5')).toBeInTheDocument();
  });

  it('keeps the characters of later levels closed', () => {
    render(<ProgressContext.Provider value={now}><FacePicker busy={false} current={null} onPick={vi.fn()} /></ProgressContext.Provider>);
    expect(screen.getByRole('button', { name: 'Professor' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Artist' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Astronaut, opens at level 6' })).toBeDisabled();
  });

  it('never takes away a character that is already in use', () => {
    render(<FacePicker busy={false} current="laureate" onPick={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Laureate' })).toBeEnabled();
  });

  it('names the new character and closes', async () => {
    const onClose = vi.fn();
    HTMLDialogElement.prototype.showModal = function showModal() { this.open = true; };
    HTMLDialogElement.prototype.close = function close() { this.open = false; this.dispatchEvent(new Event('close')); };
    render(<RewardDialog reward={{ points: 60, level: 2, badges: now.badges.filter((b) => b.earned) }} onUse={vi.fn()} onClose={onClose} />);
    expect(screen.getByText('Artist is now one of your characters.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Later' }));
    expect(onClose).toHaveBeenCalledOnce();
  });
});
