import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/client';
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
    mocks.uploadMaterial.mockRejectedValueOnce(
      new ApiError('Rate limited; retry in 30 seconds.', 429),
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
    expect(screen.getByText(/Rate limited; retry in 30 seconds/)).toBeInTheDocument();
  });
});
