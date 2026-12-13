import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AI_RATE_LIMIT_MESSAGE, ApiError } from '../api/client';
import { CurriculumRagPage } from './CurriculumRagPage';

const mocks = vi.hoisted(() => ({
  getCourses: vi.fn(),
  getSemesters: vi.fn(),
  getMaterials: vi.fn(),
  getEvaluations: vi.fn(),
  uploadMaterial: vi.fn(),
  deleteMaterial: vi.fn(),
  runEvaluation: vi.fn(),
}));

vi.mock('../api/gcaimp', () => ({
  gcaimpApi: {
    getCourses: mocks.getCourses,
    getSemesters: mocks.getSemesters,
  },
}));

vi.mock('../api/curriculumRag', () => ({
  curriculumRagApi: {
    getMaterials: mocks.getMaterials,
    getEvaluations: mocks.getEvaluations,
    uploadMaterial: mocks.uploadMaterial,
    deleteMaterial: mocks.deleteMaterial,
    runEvaluation: mocks.runEvaluation,
  },
}));

describe('CurriculumRagPage batch uploads', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getCourses.mockResolvedValue([{ courseCode: 'CS101', title: 'Databases' }]);
    mocks.getSemesters.mockResolvedValue([{ semesterID: 5, name: 'Fall', academicYear: '2026' }]);
    mocks.getMaterials.mockResolvedValue([]);
    mocks.getEvaluations.mockResolvedValue([]);
  });

  it('uploads each selected file with the shared metadata and filename-based titles', async () => {
    mocks.uploadMaterial
      .mockResolvedValueOnce({ materialId: 11 })
      .mockResolvedValueOnce({ materialId: 12 });
    const user = userEvent.setup();
    render(<CurriculumRagPage />);

    await screen.findByRole('button', { name: 'Upload & index' });
    await user.selectOptions(screen.getByLabelText('Category'), 'Textbook');
    await user.type(screen.getByLabelText('Lecture number'), '4');
    await user.selectOptions(screen.getByLabelText('Semester'), '5');

    const files = [
      new File(['first'], 'chapter-one.pdf', { type: 'application/pdf' }),
      new File(['second'], 'chapter-two.pdf', { type: 'application/pdf' }),
    ];
    const fileInput = screen.getByLabelText('Material files') as HTMLInputElement;
    await user.upload(fileInput, files);
    expect(fileInput.files).toHaveLength(2);
    fireEvent.submit(fileInput.closest('form')!);

    await waitFor(() => expect(mocks.uploadMaterial).toHaveBeenCalledTimes(2));
    for (const [index, file] of files.entries()) {
      const [courseCode, form] = mocks.uploadMaterial.mock.calls[index] as [string, FormData];
      expect(courseCode).toBe('CS101');
      expect(form.get('file')).toHaveProperty('name', file.name);
      expect(form.get('category')).toBe('Textbook');
      expect(form.get('lectureNumber')).toBe('4');
      expect(form.get('semesterId')).toBe('5');
      expect(form.get('title')).toBe('');
    }

    await waitFor(() => expect(mocks.getMaterials).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('uploads a past exam with the PastExam category', async () => {
    mocks.uploadMaterial.mockResolvedValueOnce({ materialId: 13 });
    const user = userEvent.setup();
    render(<CurriculumRagPage />);

    await screen.findByRole('button', { name: 'Upload & index' });
    await user.selectOptions(screen.getByLabelText('Category'), 'PastExam');
    const file = new File(['past paper'], 'previous-midterm.pdf', { type: 'application/pdf' });
    const fileInput = screen.getByLabelText('Material files') as HTMLInputElement;
    await user.upload(fileInput, file);
    fireEvent.submit(fileInput.closest('form')!);

    await waitFor(() => expect(mocks.uploadMaterial).toHaveBeenCalledTimes(1));
    const [, form] = mocks.uploadMaterial.mock.calls[0] as [string, FormData];
    expect(form.get('category')).toBe('PastExam');
    expect(form.get('file')).toHaveProperty('name', 'previous-midterm.pdf');
  });

  it('shows past-exam citations under a separate Previously assessed signal', async () => {
    mocks.getEvaluations.mockResolvedValueOnce([{
      evaluationId: 91,
      courseCode: 'CS101',
      semesterId: null,
      requestedByMemberId: 5,
      evaluationType: 'ExamReadiness',
      status: 'Completed',
      overallScore: 80,
      summary: 'The current exam is mostly covered.',
      findings: {
        slidesAndOrdering: null,
        examReadiness: [{
          examMaterialId: 20,
          examTitle: 'Current Midterm',
          upToLectureNumber: 4,
          score: 80,
          summary: 'Mostly covered.',
          questionFindings: [{
            questionNumber: 1,
            questionSummary: 'Write a JOIN query.',
            status: 'Covered',
            explanation: 'Covered in lecture material.',
            suggestedAction: 'None',
            citations: [],
            previouslyAssessedCitations: [{
              chunkId: 301,
              materialId: 30,
              materialTitle: 'Previous Midterm',
              category: 'PastExam',
              lectureNumber: 0,
              pageOrSlideNo: 1,
              sectionTitle: 'Joins',
              score: 0.9,
              excerpt: 'A previous paper asked students to write a JOIN query.',
            }],
          }],
          isPartial: false,
          uncoveredParts: [],
        }],
      },
      createdAt: '2026-12-01T10:00:00Z',
    }]);
    const user = userEvent.setup();
    render(<CurriculumRagPage />);

    await screen.findByText('Current Midterm');
    const previouslyAssessed = screen.getByText('Previously assessed · 1 past-exam excerpt');
    await user.click(previouslyAssessed);

    expect(await screen.findByText('Previous Midterm')).toBeInTheDocument();
    expect(screen.getAllByText('Past exam')).toHaveLength(2);
    expect(screen.getByText('A previous paper asked students to write a JOIN query.')).toBeInTheDocument();
  });

  it('continues the batch after a file fails and reports partial success', async () => {
    mocks.uploadMaterial
      .mockRejectedValueOnce(new ApiError('Unsupported file', 422))
      .mockResolvedValueOnce({ materialId: 12 });
    const user = userEvent.setup();
    render(<CurriculumRagPage />);

    await screen.findByRole('button', { name: 'Upload & index' });
    const files = [
      new File(['bad'], 'unreadable.pdf', { type: 'application/pdf' }),
      new File(['good'], 'readable.pdf', { type: 'application/pdf' }),
    ];
    const fileInput = screen.getByLabelText('Material files') as HTMLInputElement;
    await user.upload(fileInput, files);
    expect(fileInput.files).toHaveLength(2);
    fireEvent.submit(fileInput.closest('form')!);

    expect(await screen.findByRole('alert')).toHaveTextContent('Indexed 1 of 2 files. 1 failed');
    expect(mocks.uploadMaterial).toHaveBeenCalledTimes(2);
    expect(mocks.getMaterials).toHaveBeenCalledTimes(2);
    expect(screen.getByText('unreadable.pdf')).toBeInTheDocument();
    expect(screen.getByText('Unsupported file')).toBeInTheDocument();
    expect(screen.getByText('Indexed', { selector: 'strong' })).toBeInTheDocument();
  });

  it('stops the batch after a rate limit and marks remaining files not attempted', async () => {
    const rawProviderDetails = 'Quota exceeded for metric generate_content_free_tier_requests; retry in 31 seconds.';
    mocks.uploadMaterial.mockRejectedValueOnce(
      new ApiError(rawProviderDetails, 429),
    );
    const user = userEvent.setup();
    render(<CurriculumRagPage />);

    await screen.findByRole('button', { name: 'Upload & index' });
    const files = [
      new File(['one'], 'lecture-one.pdf', { type: 'application/pdf' }),
      new File(['two'], 'lecture-two.pdf', { type: 'application/pdf' }),
      new File(['three'], 'lecture-three.pdf', { type: 'application/pdf' }),
    ];
    const fileInput = screen.getByLabelText('Material files') as HTMLInputElement;
    await user.upload(fileInput, files);
    fireEvent.submit(fileInput.closest('form')!);

    expect(await screen.findByRole('alert')).toHaveTextContent('2 not attempted');
    expect(mocks.uploadMaterial).toHaveBeenCalledTimes(1);
    expect(screen.getAllByText('Not attempted')).toHaveLength(2);
    expect(screen.getByText(AI_RATE_LIMIT_MESSAGE)).toBeInTheDocument();
    expect(screen.queryByText(rawProviderDetails)).toBeNull();
  });
});
