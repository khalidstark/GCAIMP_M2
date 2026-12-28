import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Session } from '../../api/component5';
import { CardStack } from './CardStack';

describe('CardStack', () => {
  it('shows a dean the role card from the session, before the full profile has loaded', () => {
    const session = {
      memberId: 7, fullName: 'Test Dean', universityIdNo: 'T-7', phone: null, facultyId: 3, email: 'dean@example.org', roles: ['Dean'], accessScopes: [],
      facultyName: 'Design', academicRank: 'Professor', employmentStatus: 'Full-Time', accountStatus: 'Active',
    } as unknown as Session;
    render(<CardStack member={session} uploading={false} onUpload={() => undefined} onFace={() => undefined} />);
    expect(screen.getAllByText('Test Dean').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Dean').length).toBeGreaterThan(0);
  });
});
