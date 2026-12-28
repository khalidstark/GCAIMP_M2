import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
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

function makeMaterial(materialId: number, courseCode: string, title: string) {
  return {
    materialId,
    courseCode,
    semesterId: null,
    uploadedByMemberId: 5,
    category: 'Textbook',
    title,
    lectureNumber: 1,
    fileName: `${title}.pdf`,
    contentType: 'application/pdf',
    pageOrSlideCount: 1,
    outline: [],
    chunkCount: 1,
    vectorSyncStatus: 'Synced',
    uploadedAt: '2026-12-01T10:00:00Z',
  };
}

const choose = (user: ReturnType<typeof userEvent.setup>, side: 'Course materials' | 'Curriculum evaluation') =>
  user.click(screen.getByRole('button', { name: new RegExp(`^${side}`) }));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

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

    await choose(user, 'Course materials');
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

  it('can evaluate straight after an exam is uploaded', async () => {
    mocks.uploadMaterial.mockResolvedValueOnce({ materialId: 14 });
    const material = (materialId: number, category: string) => ({
      materialId, courseCode: 'CS101', category, title: `${category} ${materialId}`, fileName: 'file.pdf',
      lectureNumber: 1, pageOrSlideCount: 1, chunkCount: 1, vectorSyncStatus: 'Done', outline: [],
    });
    mocks.getMaterials
      .mockResolvedValueOnce([material(3, 'Slide')])
      .mockResolvedValue([material(3, 'Slide'), material(14, 'Exam')]);
    mocks.runEvaluation.mockResolvedValue({ evaluationId: 1 });
    const user = userEvent.setup();
    render(<CurriculumRagPage />);

    await choose(user, 'Course materials');
    await screen.findByRole('button', { name: 'Upload & index' });
    await user.selectOptions(screen.getByLabelText('Category'), 'Exam');
    const fileInput = screen.getByLabelText('Material files') as HTMLInputElement;
    await user.upload(fileInput, new File(['exam'], 'final.pdf', { type: 'application/pdf' }));
    fireEvent.submit(fileInput.closest('form')!);

    await waitFor(() => expect(mocks.getMaterials).toHaveBeenCalledTimes(2));
    await choose(user, 'Curriculum evaluation');
    const run = screen.getByRole('button', { name: 'Run evaluation' });
    await waitFor(() => expect(run).toBeEnabled());
    await user.click(run);

    await waitFor(() => expect(mocks.runEvaluation).toHaveBeenCalled());
    expect(mocks.runEvaluation.mock.calls[0][1].materialIds).toEqual([3]);
  });

  it('uploads a past exam with the PastExam category', async () => {
    mocks.uploadMaterial.mockResolvedValueOnce({ materialId: 13 });
    const user = userEvent.setup();
    render(<CurriculumRagPage />);

    await choose(user, 'Course materials');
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
            previouslyAssessedCitations: [
              {
                chunkId: 301,
                materialId: 30,
                materialTitle: 'Previous Midterm',
                category: 'PastExam',
                lectureNumber: 0,
                pageOrSlideNo: 1,
                sectionTitle: 'Joins',
                score: 0.9,
                excerpt: 'A previous paper asked students to write a JOIN query.',
              },
              {
                chunkId: 302,
                materialId: 31,
                materialTitle: 'Earlier Quiz',
                category: 'PastExam',
                lectureNumber: 0,
                pageOrSlideNo: 2,
                sectionTitle: 'SQL',
                score: 0.79,
                excerpt: 'Write a SQL join across two tables.',
              },
            ],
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
    const previouslyAssessed = screen.getByText('Previously assessed · 2 past-exam excerpts');
    await user.click(previouslyAssessed);

    expect(await screen.findByText('Previous Midterm')).toBeInTheDocument();
    expect(screen.getByText('Earlier Quiz')).toBeInTheDocument();
    expect(screen.getAllByText('Past exam')).toHaveLength(3);
    expect(screen.getByText('90% match')).toBeInTheDocument();
    expect(screen.getByText('79% match')).toBeInTheDocument();
    expect(screen.getAllByText('Near-exact repeat')).toHaveLength(1);
    expect(screen.getByText('A previous paper asked students to write a JOIN query.')).toBeInTheDocument();
  });

  it('continues the batch after a file fails and reports partial success', async () => {
    mocks.uploadMaterial
      .mockRejectedValueOnce(new ApiError('Unsupported file', 422))
      .mockResolvedValueOnce({ materialId: 12 });
    const user = userEvent.setup();
    render(<CurriculumRagPage />);

    await choose(user, 'Course materials');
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

    await choose(user, 'Course materials');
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

  it('locks course switching during operations and submits only the active course material IDs', async () => {
    const pendingUpload = deferred<{ materialId: number }>();
    const pendingEvaluation = deferred<{ evaluationId: number }>();
    mocks.getCourses.mockResolvedValue([
      { courseCode: 'CS101', title: 'Databases' },
      { courseCode: 'CS102', title: 'Networks' },
    ]);
    mocks.getMaterials.mockImplementation((courseCode: string) => Promise.resolve(
      courseCode === 'CS101'
        ? [makeMaterial(11, 'CS101', 'Database notes')]
        : [makeMaterial(42, 'CS102', 'Network notes')],
    ));
    mocks.uploadMaterial.mockReturnValue(pendingUpload.promise);
    mocks.runEvaluation.mockReturnValue(pendingEvaluation.promise);

    const user = userEvent.setup();
    render(<CurriculumRagPage />);

    const courseSelect = await screen.findByLabelText('Select course');
    await choose(user, 'Course materials');
    await screen.findByRole('heading', { name: 'Database notes' });

    const file = new File(['old course upload'], 'extra-notes.pdf', { type: 'application/pdf' });
    const fileInput = screen.getByLabelText('Material files') as HTMLInputElement;
    await user.upload(fileInput, file);
    fireEvent.submit(fileInput.closest('form')!);

    await waitFor(() => expect(mocks.uploadMaterial).toHaveBeenCalledTimes(1));
    expect(courseSelect).toBeDisabled();
    await act(async () => pendingUpload.resolve({ materialId: 28 }));
    await waitFor(() => expect(courseSelect).toBeEnabled());

    await user.selectOptions(courseSelect, 'CS102');
    await choose(user, 'Curriculum evaluation');
    const networkMaterial = await screen.findByRole('checkbox', { name: /Network notes/ });
    expect(networkMaterial).toBeChecked();
    expect(screen.queryByRole('checkbox', { name: /Database notes/ })).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Run evaluation' }));
    await waitFor(() => expect(mocks.runEvaluation).toHaveBeenCalledTimes(1));
    expect(courseSelect).toBeDisabled();
    expect(mocks.runEvaluation).toHaveBeenCalledWith('CS102', expect.objectContaining({
      materialIds: [42],
    }));

    await act(async () => pendingEvaluation.resolve({ evaluationId: 99 }));
    await waitFor(() => expect(courseSelect).toBeEnabled());
  });

  it('hides server details for evaluation failures and directs users to logs', async () => {
    const internalError = 'JsonException: invalid escapable character in the evaluator summary.';
    mocks.getMaterials.mockResolvedValue([makeMaterial(11, 'CS101', 'Database notes')]);
    mocks.runEvaluation.mockRejectedValueOnce(new ApiError(internalError, 502));
    const user = userEvent.setup();
    render(<CurriculumRagPage />);

    await choose(user, 'Curriculum evaluation');
    await screen.findByRole('checkbox', { name: /Database notes/ });
    await user.click(screen.getByRole('button', { name: 'Run evaluation' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'An error occurred. Check the server logs for details.',
    );
    expect(screen.queryByText(internalError)).toBeNull();
  });

  it('renders per-facet exam verdicts and verified evidence quotes when present', async () => {
    mocks.getEvaluations.mockResolvedValueOnce([{
      evaluationId: 92,
      courseCode: 'CS101',
      semesterId: null,
      requestedByMemberId: 5,
      evaluationType: 'ExamReadiness',
      status: 'Completed',
      overallScore: 50,
      summary: 'Mixed coverage.',
      findings: {
        slidesAndOrdering: null,
        examReadiness: [{
          examMaterialId: 21,
          examTitle: 'Final 2024',
          upToLectureNumber: 6,
          score: 50,
          summary: 'Part b is missing.',
          questionFindings: [{
            questionNumber: 1,
            questionSummary: 'Stacks and BSTs.',
            status: 'PartiallyCovered',
            explanation: 'Stacks covered, BST missing.',
            suggestedAction: 'Add BST lectures.',
            citations: [],
            previouslyAssessedCitations: [],
            facetFindings: [
              {
                partId: 'a',
                requiredConcepts: ['Stack', 'LIFO'],
                status: 'Covered',
                evidenceQuote: 'A stack is a LIFO sequence',
                explanation: 'Covered in Lecture 3.',
                citations: [],
              },
              {
                partId: 'b',
                requiredConcepts: ['Binary Search Tree'],
                status: 'MissingPiece',
                evidenceQuote: '',
                explanation: 'No BST slides delivered.',
                citations: [],
              },
            ],
          }],
          isPartial: false,
          uncoveredParts: [],
        }],
      },
      createdAt: '2026-12-01T10:00:00Z',
    }]);

    render(<CurriculumRagPage />);

    await screen.findByText('Final 2024');
    expect(screen.getByText('Part a')).toBeInTheDocument();
    expect(screen.getByText('Part b')).toBeInTheDocument();
    expect(screen.getByText('Covered')).toBeInTheDocument();
    expect(screen.getByText('Missing')).toBeInTheDocument();
    expect(screen.getByText(/Stack, LIFO/)).toBeInTheDocument();
    expect(screen.getByText('Evidence note:')).toBeInTheDocument();
    expect(screen.getByText(/A stack is a LIFO sequence/)).toBeInTheDocument();
  });

  it('shows dismissible centered popups for evaluation updates and errors', async () => {
    mocks.getMaterials.mockResolvedValue([makeMaterial(11, 'CS101', 'Database notes')]);
    mocks.runEvaluation
      .mockResolvedValueOnce({ evaluationId: 95, overallScore: 87.5 })
      .mockRejectedValueOnce(new ApiError('Evaluation timed out.', 504));

    const user = userEvent.setup();
    render(<CurriculumRagPage />);

    await choose(user, 'Curriculum evaluation');
    await screen.findByRole('checkbox', { name: /Database notes/ });
    await user.click(screen.getByRole('button', { name: 'Run evaluation' }));

    const successPopup = await screen.findByRole('status');
    expect(successPopup.closest('.page-stack')).toBeNull();
    expect(successPopup.parentElement?.parentElement).toBe(document.body);
    expect(successPopup).toHaveTextContent('Evaluation ready');
    expect(successPopup).toHaveTextContent('Overall score: 87.5 / 100');
    await user.click(screen.getByRole('button', { name: 'Dismiss notification' }));
    expect(screen.queryByRole('status')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Run evaluation' }));
    const errorPopup = await screen.findByRole('alert');
    expect(errorPopup.closest('.page-stack')).toBeNull();
    expect(errorPopup.parentElement?.parentElement).toBe(document.body);
    expect(errorPopup).toHaveTextContent('Evaluation failed');
    expect(errorPopup).toHaveTextContent('Why:');
    expect(errorPopup).toHaveTextContent('How to fix:');
    await user.click(screen.getByRole('button', { name: 'Dismiss notification' }));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('hides upload and delete controls from Deans while allowing evaluations', async () => {
    mocks.getMaterials.mockResolvedValue([makeMaterial(11, 'CS101', 'Database notes')]);
    const user = userEvent.setup();
    render(
      <CurriculumRagPage
        session={{
          memberId: 8,
          fullName: 'Dean User',
          universityIdNo: 'D-100',
          email: 'dean@giu-uni.de',
          phone: null,
          academicRank: 'Professor',
          employmentStatus: 'Full-Time',
          accountStatus: 'Active',
          facultyId: 1,
          roles: ['Dean'],
          facultyName: 'Informatics',
          profilePictureUrl: null,
        }}
      />,
    );

    await choose(user, 'Course materials');
    await screen.findByRole('heading', { name: 'Database notes' });
    expect(screen.queryByRole('button', { name: 'Upload & index' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Remove Database notes' })).toBeNull();
    await choose(user, 'Curriculum evaluation');
    expect(screen.getByRole('button', { name: 'Run evaluation' })).toBeInTheDocument();
  });
});
