import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ROLES, type Session } from '../api/component5';
import { ApiError } from '../api/client';
import { OfferingsPage } from './OfferingsPage';

const mocks = vi.hoisted(() => ({
  getSemesters: vi.fn(),
  faculties: vi.fn(),
  getMyInstructorOfferings: vi.fn(),
  getMyTeachingAssistantOfferings: vi.fn(),
}));

vi.mock('../api/component5', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api/component5')>();
  return {
    ...actual,
    component5Api: {
      ...actual.component5Api,
      faculties: mocks.faculties,
    },
  };
});

vi.mock('../api/gcaimp', () => ({
  gcaimpApi: {
    getSemesters: mocks.getSemesters,
    getOfferingCourses: vi.fn(),
    getOfferingInstructors: vi.fn(),
    getOfferingTeachingAssistants: vi.fn(),
    getMyInstructorOfferings: mocks.getMyInstructorOfferings,
    getMyTeachingAssistantOfferings: mocks.getMyTeachingAssistantOfferings,
  },
}));

const DUAL_SESSION: Session = {
  memberId: 9,
  fullName: 'Nadia Adel',
  universityIdNo: 'GIU-090',
  email: 'nadia@giu-uni.de',
  phone: null,
  academicRank: 'Lecturer',
  employmentStatus: 'Full-Time',
  accountStatus: 'Active',
  facultyId: 1,
  facultyName: 'Informatics',
  profilePictureUrl: null,
  roles: [ROLES.instructor, ROLES.ta],
};

describe('OfferingsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSemesters.mockResolvedValue([
      { SemesterID: 2, Name: 'Spring', AcademicYear: '2025-2026' },
    ]);
    mocks.faculties.mockResolvedValue([{ FacultyID: 1, Name: 'Informatics' }]);
  });

  it('shows separate Instructor and TA offering sections and structured errors', async () => {
    mocks.getMyInstructorOfferings.mockResolvedValue([
      { CourseCode: 'CSEN301', CourseTitle: 'DSA', SectionID: 'S1', DeliveryMode: 'In-Person', EnrolledCount: 40, Status: 'Open' },
    ]);
    mocks.getMyTeachingAssistantOfferings.mockRejectedValue(
      new ApiError('Lookup failed', 403, {
        message: 'TA offerings could not be loaded.',
        reason: 'Your TA assignment list returned forbidden.',
        steps: 'Ask a System Admin to verify your TA role.',
      }),
    );

    const user = userEvent.setup();
    render(<OfferingsPage session={DUAL_SESSION} />);

    const instructorHeading = await screen.findByRole('heading', { name: 'My course offerings' });
    const taHeading = screen.getByRole('heading', { name: 'Supported course offerings' });

    const instructorSection = instructorHeading.closest('section')!;
    await user.selectOptions(within(instructorSection).getByRole('combobox'), '2');

    expect(await within(instructorSection).findByText('CSEN301 — DSA')).toBeInTheDocument();
    expect(within(instructorSection).getByText('Spring 2025-2026', { selector: 'td' })).toBeInTheDocument();

    const taSection = taHeading.closest('section')!;
    expect(await within(taSection).findByText('Your TA assignment list returned forbidden.')).toBeInTheDocument();
    expect(within(taSection).getByText('Ask a System Admin to verify your TA role.')).toBeInTheDocument();
  });
});
