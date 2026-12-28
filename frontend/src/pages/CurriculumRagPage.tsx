import { Fragment, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { problemOf, ROLES, type Session } from '../api/component5';
import { gcaimpApi } from '../api/gcaimp';
import { AI_RATE_LIMIT_MESSAGE, ApiError } from '../api/client';
import { flyToTrash } from '../lib/flyToTrash';
import { useTrash } from '../lib/trash';
import {
  curriculumRagApi,
  type CourseMaterial,
  type CurriculumEvaluation,
  type ExamFacetFinding,
  type ExamQuestionFinding,
  type GapFinding,
  type IloCoverageItem,
  type RagCitation,
  type TopicOrderFinding,
} from '../api/curriculumRag';
import type { SqlRow } from '../types/gcaimp';

interface CourseChoice {
  code: string;
  title: string;
}

interface SemesterChoice {
  id: number;
  name: string;
  academicYear: string;
}

type UploadFileStatus = 'pending' | 'uploading' | 'indexed' | 'failed' | 'unknown' | 'not-attempted';

const UPLOAD_STATUS_LABELS: Record<UploadFileStatus, string> = {
  pending: 'Pending',
  uploading: 'Uploading',
  indexed: 'Indexed',
  failed: 'Failed',
  unknown: 'Outcome unknown',
  'not-attempted': 'Not attempted',
};

interface UploadFileResult {
  fileName: string;
  status: UploadFileStatus;
  detail?: string;
}

interface RagToast {
  kind: 'error' | 'success';
  title: string;
  message: string;
  reason?: string;
  steps?: string;
}

interface CurriculumRagPageProps {
  session?: Session;
}

const EVALUATION_TYPES = [
  { value: 'SlidesAndOrdering', label: 'Slides & ordering' },
  { value: 'ExamReadiness', label: 'Exam readiness' },
  { value: 'FullCourse', label: 'Full course' },
];

function rowValue(row: SqlRow, ...keys: string[]): string {
  const key = keys.find((candidate) => row[candidate] !== undefined);
  return key ? String(row[key] ?? '') : '';
}

function materialCategoryLabel(category: string): string {
  return category.toLowerCase() === 'pastexam' ? 'Past exam' : category;
}

function userErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError && error.status === 429) return AI_RATE_LIMIT_MESSAGE;
  return error instanceof Error ? error.message : fallback;
}

function evaluationErrorDetails(error: unknown): { message: string; reason: string; steps: string } {
  if (error instanceof ApiError && error.status >= 500) {
    return {
      message: 'An error occurred. Check the server logs for details.',
      reason: 'The evaluation service returned a server error.',
      steps: 'Wait a moment and run the evaluation again, or inspect the server logs for details.',
    };
  }
  const problem = problemOf(error);
  if (error instanceof ApiError && error.status === 429) {
    return {
      message: AI_RATE_LIMIT_MESSAGE,
      reason: problem.reason,
      steps: problem.steps,
    };
  }
  return error instanceof ApiError
    ? problem
    : {
        message: userErrorMessage(error, 'Evaluation could not be completed.'),
        reason: problem.reason,
        steps: problem.steps,
      };
}

function CitationList({ citations }: { citations: RagCitation[] }) {
  if (citations.length === 0) {
    return <p className="rag-empty-inline">No source excerpts were attached.</p>;
  }

  return (
    <div className="rag-citations">
      {citations.map((citation) => (
        <article className="rag-citation" key={citation.chunkId}>
          <div className="rag-citation-heading">
            <strong>{citation.materialTitle}</strong>
            <span className="rag-pill">{materialCategoryLabel(citation.category)}</span>
            {citation.category.toLowerCase() === 'pastexam' && citation.score > 0 && (
              <span className="rag-pill rag-pill-match">{Math.round(citation.score * 100)}% match</span>
            )}
            {citation.category.toLowerCase() === 'pastexam' && citation.score >= 0.88 && (
              <span className="rag-pill rag-pill-repeat">Near-exact repeat</span>
            )}
          </div>
          <p className="rag-citation-location">
            {citation.category.toLowerCase() === 'pastexam' ? 'Past exam' : `Lecture ${citation.lectureNumber}`}
            {citation.pageOrSlideNo !== null ? ` · Page/slide ${citation.pageOrSlideNo}` : ''}
            {citation.sectionTitle ? ` · ${citation.sectionTitle}` : ''}
          </p>
          <blockquote>{citation.excerpt}</blockquote>
        </article>
      ))}
    </div>
  );
}

function ScoreRing({ score }: { score: number }) {
  return (
    <div className="score-ring" role="img" aria-label={`Overall score: ${score}`}>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r="44" />
        <circle className="go" cx="50" cy="50" r="44" pathLength="1" style={{ strokeDasharray: `${Math.min(100, Math.max(0, score)) / 100} 2` }} />
      </svg>
      <strong>{score.toFixed(1)}<small>of 100</small></strong>
    </div>
  );
}

function statusPillClass(status: string): string {
  const normalized = status.toLowerCase();
  if (normalized === 'covered') return 'rag-status-covered';
  if (normalized === 'missingpiece' || normalized === 'missing') return 'rag-status-missingpiece';
  if (normalized === 'difficultymismatch') return 'rag-status-difficultymismatch';
  return 'rag-status-partiallycovered';
}

const STATUS_LABELS: Record<string, string> = {
  covered: 'Covered',
  partiallycovered: 'Partly covered',
  missingpiece: 'Missing',
  missing: 'Missing',
  difficultymismatch: 'Different difficulty',
};

const statusLabel = (status: string) => STATUS_LABELS[status.toLowerCase()] ?? status;

function FindingCard({
  title,
  status,
  description,
  recommendation,
  citations,
  previouslyAssessedCitations,
  facetFindings,
  severity,
}: {
  title: string;
  status?: string;
  description: string;
  recommendation: string;
  citations: RagCitation[];
  previouslyAssessedCitations?: RagCitation[];
  facetFindings?: ExamFacetFinding[];
  severity?: string;
}) {
  return (
    <article className="rag-finding">
      <div className="rag-finding-heading">
        <h4>{title}</h4>
        {status && <span className={`rag-pill ${statusPillClass(status)}`}>{statusLabel(status)}</span>}
        {severity && <span className={`rag-pill rag-severity-${severity.toLowerCase()}`}>{severity}</span>}
      </div>
      <p>{description}</p>
      {facetFindings && facetFindings.length > 0 && (
        <div className="rag-facets">
          {facetFindings.map((facet) => (
            <div className="rag-facet" key={facet.partId}>
              <div className="rag-facet-heading">
                <strong>Part {facet.partId}</strong>
                <span className={`rag-pill ${statusPillClass(facet.status)}`}>{statusLabel(facet.status)}</span>
              </div>
              {facet.requiredConcepts.length > 0 && (
                <p className="rag-facet-concepts">
                  <strong>Required concepts:</strong> {facet.requiredConcepts.join(', ')}
                </p>
              )}
              {facet.explanation && <p className="rag-facet-explanation">{facet.explanation}</p>}
              {facet.evidenceQuote && (
                <p className="rag-facet-quote">
                  <strong>Evidence note:</strong> {facet.evidenceQuote}
                </p>
              )}
            </div>
          ))}
        </div>
      )}
      {recommendation && <p className="rag-recommendation"><strong>Suggested action:</strong> {recommendation}</p>}
      {citations.length > 0 && <details className="rag-evidence">
        <summary>View {citations.length} source {citations.length === 1 ? 'excerpt' : 'excerpts'}</summary>
        <CitationList citations={citations} />
      </details>}
      {previouslyAssessedCitations && previouslyAssessedCitations.length > 0 && (
        <details className="rag-evidence">
          <summary>Previously assessed · {previouslyAssessedCitations.length} past-exam {previouslyAssessedCitations.length === 1 ? 'excerpt' : 'excerpts'}</summary>
          <p className="muted">Historical assessment references only; they do not show whether course instruction covered this topic.</p>
          <CitationList citations={previouslyAssessedCitations} />
        </details>
      )}
    </article>
  );
}

function FindingsView({ evaluation }: { evaluation: CurriculumEvaluation }) {
  const findings = evaluation.findings;
  if (!findings) {
    return <p className="rag-empty-inline">This evaluation has no detailed findings.</p>;
  }

  const slides = findings.slidesAndOrdering;
  const hasContent = Boolean(
    slides?.topicOrderFindings.length ||
    slides?.slideGaps.length ||
    slides?.assignmentGaps.length ||
    slides?.iloCoverage.length ||
    findings.examReadiness.length,
  );

  if (!hasContent) {
    return <p className="rag-empty-inline">No findings were produced. Add course materials and run the evaluation again.</p>;
  }

  return (
    <div className="rag-findings">
      {slides && (
        <section className="rag-finding-section">
          <div className="rag-section-heading">
            <h4>Slides &amp; course ordering</h4>
            <span className="rag-score">{slides.score.toFixed(1)}<small> / 100</small></span>
          </div>
          <p className="muted">{slides.summary}</p>
          {slides.topicOrderFindings.map((item: TopicOrderFinding, index) => (
            <FindingCard
              key={`order-${index}`}
              title={`${item.issueType} · Lecture ${item.lectureNumber}`}
              description={item.description}
              recommendation={item.recommendation}
              severity={item.severity}
              citations={item.citations}
            />
          ))}
          {slides.slideGaps.map((item: GapFinding, index) => (
            <FindingCard
              key={`slide-${index}`}
              title={`Slide gap · ${item.area}`}
              description={item.description}
              recommendation={item.recommendation}
              severity={item.severity}
              citations={item.citations}
            />
          ))}
          {slides.assignmentGaps.map((item: GapFinding, index) => (
            <FindingCard
              key={`assignment-${index}`}
              title={`Assignment gap · ${item.area}`}
              description={item.description}
              recommendation={item.recommendation}
              severity={item.severity}
              citations={item.citations}
            />
          ))}
          {slides.iloCoverage.length > 0 && (
            <div className="rag-ilo-list">
              <h5>Learning outcome coverage</h5>
              {slides.iloCoverage.map((item: IloCoverageItem) => (
                <article className="rag-ilo" key={item.iloCode}>
                  <div className="rag-finding-heading">
                    <strong>{item.iloCode}</strong>
                    <span className={`rag-pill ${statusPillClass(item.coverageStatus)}`}>{statusLabel(item.coverageStatus)}</span>
                  </div>
                  <p>{item.statement}</p>
                  <p className="muted">{item.evidenceSummary}</p>
                  <details className="rag-evidence">
                    <summary>View {item.citations.length} evidence sources</summary>
                    <CitationList citations={item.citations} />
                  </details>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {findings.examReadiness.map((exam) => (
        <section className="rag-finding-section" key={exam.examMaterialId}>
          <div className="rag-section-heading">
            <h4>{exam.examTitle}</h4>
            <span className="rag-score">{exam.score.toFixed(1)}<small> / 100</small></span>
          </div>
          {!evaluation.summary?.includes(exam.summary) && <p className="muted">{exam.summary}</p>}
          {exam.isPartial && <p className="rag-notice">Partial report — some exam parts could not be evaluated.</p>}
          {exam.questionFindings.map((item: ExamQuestionFinding) => (
            <FindingCard
              key={item.questionNumber}
              title={`Question ${item.questionNumber}`}
              status={item.status}
              description={`${item.questionSummary} ${item.explanation}`}
              recommendation={item.suggestedAction}
              citations={item.citations}
              previouslyAssessedCitations={item.previouslyAssessedCitations}
              facetFindings={item.facetFindings}
            />
          ))}
          {exam.uncoveredParts.length > 0 && (
            <div className="rag-uncovered">
              <strong>Uncovered exam parts</strong>
              {exam.uncoveredParts.map((part) => (
                <p key={`${part.questionNumber}-${part.partId}`}>
                  Q{part.questionNumber} · {part.partId}: {part.reason}
                </p>
              ))}
            </div>
          )}
        </section>
      ))}
    </div>
  );
}

type Side = 'materials' | 'evaluation';
type Order = 'lecture' | 'type' | 'newest';
const ORDERS: [Order, string][] = [['lecture', 'By lecture'], ['type', 'By type'], ['newest', 'Newest']];

export function CurriculumRagPage({ session }: CurriculumRagPageProps) {
  const roles = session?.roles ?? [ROLES.admin];
  const canManageMaterials =
    roles.includes(ROLES.admin) || roles.includes(ROLES.instructor) || roles.includes(ROLES.reviewer);
  const canEvaluate = canManageMaterials || roles.includes(ROLES.dean);
  const [side, setSide] = useState<Side | null>(null);
  const [order, setOrder] = useState<Order>('lecture');
  const [query, setQuery] = useState('');
  const trash = useTrash(session?.memberId);
  const [courses, setCourses] = useState<CourseChoice[]>([]);
  const [semesters, setSemesters] = useState<SemesterChoice[]>([]);
  const [courseCode, setCourseCode] = useState('');
  const [materials, setMaterials] = useState<CourseMaterial[]>([]);
  const [evaluations, setEvaluations] = useState<CurriculumEvaluation[]>([]);
  const [selectedEvaluationId, setSelectedEvaluationId] = useState<number | null>(null);
  const [evaluationType, setEvaluationType] = useState('FullCourse');
  const [uploadSemester, setUploadSemester] = useState('');
  const [evaluationSemester, setEvaluationSemester] = useState('');
  const [examMaterialId, setExamMaterialId] = useState('');
  const [materialSelection, setMaterialSelection] = useState<{ courseCode: string; ids: number[] }>({
    courseCode: '',
    ids: [],
  });
  const [toast, setToast] = useState<RagToast | null>(null);
  const [dataLoaded, setDataLoaded] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<string | null>(null);
  const [uploadResults, setUploadResults] = useState<UploadFileResult[]>([]);
  const [isEvaluating, setIsEvaluating] = useState(false);
  const activeCourseCodeRef = useRef(courseCode);
  const isLoading = Boolean(courseCode) && !dataLoaded;
  const kept = materials.filter((material) => !trash.has('material', material.materialId));
  const selectedMaterialIds = (materialSelection.courseCode === courseCode ? materialSelection.ids : [])
    .filter((id) => !trash.has('material', id));

  const selectedEvaluation = useMemo(
    () => evaluations.find((evaluation) => evaluation.evaluationId === selectedEvaluationId) ?? null,
    [evaluations, selectedEvaluationId],
  );
  const examMaterials = kept.filter((material) => material.category.toLowerCase() === 'exam');
  const trashedExam = materials.some((material) => material.category.toLowerCase() === 'exam' && trash.has('material', material.materialId));
  const sourceMaterials = kept.filter((material) => material.category.toLowerCase() !== 'exam');
  const selectedMaterialIdSet = new Set(selectedMaterialIds);
  const wanted = query.trim().toLowerCase();
  const groupOf = (material: CourseMaterial) => {
    if (order === 'type') return materialCategoryLabel(material.category);
    if (order === 'newest') return '';
    return /exam/i.test(material.category) ? 'Exams' : `Lecture ${material.lectureNumber}`;
  };
  const library = kept
    .filter((material) => !wanted || `${material.title} ${material.fileName}`.toLowerCase().includes(wanted))
    .sort((a, b) => (order === 'newest'
      ? b.uploadedAt.localeCompare(a.uploadedAt)
      : groupOf(a).localeCompare(groupOf(b), undefined, { numeric: true }) * (order === 'lecture' && (groupOf(a) === 'Exams') !== (groupOf(b) === 'Exams') ? -1 : 1)
        || a.title.localeCompare(b.title)));

  useEffect(() => {
    activeCourseCodeRef.current = courseCode;
  }, [courseCode]);

  function showError(message: string, title = 'Action could not be completed', details?: { reason?: string; steps?: string }) {
    setToast({ kind: 'error', title, message, reason: details?.reason, steps: details?.steps });
  }

  function showErrorFrom(error: unknown, title: string, fallbackMessage: string) {
    const problem = problemOf(error);
    showError(
      error instanceof ApiError ? problem.message : fallbackMessage,
      title,
      { reason: problem.reason, steps: problem.steps },
    );
  }

  function showSuccess(message: string, title = 'Updated') {
    setToast({ kind: 'success', title, message });
  }

  useEffect(() => {
    if (!toast) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setToast(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);

    const timer = toast.kind === 'success'
      ? window.setTimeout(() => setToast(null), 4500)
      : undefined;

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (timer !== undefined) {
        window.clearTimeout(timer);
      }
    };
  }, [toast]);

  function updateSelectedMaterialIds(update: (current: number[]) => number[]) {
    setMaterialSelection((current) => ({
      courseCode,
      ids: update(current.courseCode === courseCode ? current.ids : []),
    }));
  }

  useEffect(() => {
    let active = true;
    Promise.all([gcaimpApi.getCourses(), gcaimpApi.getSemesters()])
      .then(([courseRows, semesterRows]) => {
        if (!active) return;
        const courseOptions = courseRows
          .map((row) => ({
            code: rowValue(row, 'courseCode', 'CourseCode'),
            title: rowValue(row, 'title', 'Title'),
          }))
          .filter((course) => course.code);
        const semesterOptions = semesterRows.map((row) => ({
          id: Number(rowValue(row, 'semesterID', 'SemesterID')),
          name: rowValue(row, 'name', 'Name'),
          academicYear: rowValue(row, 'academicYear', 'AcademicYear'),
        }));
        setCourses(courseOptions);
        setSemesters(semesterOptions);
        setCourseCode((current) => current || courseOptions[0]?.code || '');
      })
      .catch((error: unknown) => {
        if (active) showErrorFrom(error, 'Unable to load courses', 'Unable to load courses.');
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!courseCode) {
      return;
    }

    let active = true;
    Promise.all([
      curriculumRagApi.getMaterials(courseCode),
      curriculumRagApi.getEvaluations(courseCode),
    ])
      .then(([courseMaterials, courseEvaluations]) => {
        if (!active) return;
        setMaterials(courseMaterials);
        setMaterialSelection({
          courseCode,
          ids: courseMaterials
            .filter((material) => material.category.toLowerCase() !== 'exam')
            .map((material) => material.materialId),
        });
        setEvaluations(courseEvaluations);
        setSelectedEvaluationId((current) =>
          current && courseEvaluations.some((item) => item.evaluationId === current)
            ? current
            : courseEvaluations[0]?.evaluationId ?? null,
        );
      })
      .catch((error: unknown) => {
        if (active) showErrorFrom(error, 'Unable to load course materials', 'Unable to load course materials.');
      })
      .finally(() => {
        if (active) setDataLoaded(true);
      });

    return () => {
      active = false;
    };
  }, [courseCode]);

  async function refreshCourseData(requestedCourseCode: string): Promise<boolean> {
    if (!requestedCourseCode) return false;
    const [courseMaterials, courseEvaluations] = await Promise.all([
      curriculumRagApi.getMaterials(requestedCourseCode),
      curriculumRagApi.getEvaluations(requestedCourseCode),
    ]);
    if (activeCourseCodeRef.current !== requestedCourseCode) return false;

    setMaterials(courseMaterials);
    setEvaluations(courseEvaluations);
    const availableIds = new Set(
      courseMaterials
        .filter((material) => material.category.toLowerCase() !== 'exam')
        .map((material) => material.materialId),
    );
    setMaterialSelection((current) => ({
      courseCode: requestedCourseCode,
      ids: current.courseCode === requestedCourseCode
        ? current.ids.filter((id) => availableIds.has(id))
        : [],
    }));
    return true;
  }

  async function handleUpload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!courseCode) return;
    const uploadCourseCode = courseCode;

    const form = event.currentTarget;
    const fileInput = form.querySelector<HTMLInputElement>('input[name="file"]');
    const files = Array.from(fileInput?.files ?? []);
    if (files.length === 0) {
      showError(
        'Choose at least one material file to upload.',
        'No files selected',
        { reason: 'No files were attached to the upload form.', steps: 'Select one or more .pdf, .pptx, .docx, .txt, or .md files and submit again.' },
      );
      return;
    }

    const fields = new FormData(form);
    fields.delete('file');
    if (files.length > 1) fields.set('title', '');
    if (!fields.get('semesterId')) fields.delete('semesterId');

    const fileResults: UploadFileResult[] = files.map((file) => ({
      fileName: file.name,
      status: 'pending',
    }));
    setUploadResults(fileResults);
    setIsUploading(true);
    setToast(null);
    try {
      const uploadedMaterialIds: number[] = [];

      for (const [index, file] of files.entries()) {
        setUploadProgress(`Indexing file ${index + 1} of ${files.length}: ${file.name}`);
        fileResults[index] = { ...fileResults[index], status: 'uploading', detail: 'Uploading and indexing…' };
        setUploadResults([...fileResults]);
        const body = new FormData();
        fields.forEach((value, key) => body.append(key, value));
        body.append('file', file, file.name);
        try {
          const uploadedMaterial = await curriculumRagApi.uploadMaterial(uploadCourseCode, body);
          uploadedMaterialIds.push(uploadedMaterial.materialId);
          fileResults[index] = {
            ...fileResults[index],
            status: 'indexed',
            detail: `Indexed as material ${uploadedMaterial.materialId}.`,
          };
          setUploadResults([...fileResults]);
        } catch (error) {
          const errorMessage = userErrorMessage(error, 'Upload failed.');
          const isRateLimited = error instanceof ApiError && error.status === 429;
          const outcomeUnknown = !(error instanceof ApiError) || error.status >= 500;
          fileResults[index] = {
            ...fileResults[index],
            status: outcomeUnknown ? 'unknown' : 'failed',
            detail: outcomeUnknown
              ? `${errorMessage} Check the indexed library before retrying this file.`
              : errorMessage,
          };
          setUploadResults([...fileResults]);

          if (isRateLimited || outcomeUnknown) {
            const reason = isRateLimited
              ? 'Stopped because the model provider rate-limited the request.'
              : 'Stopped because the upload outcome could not be confirmed.';
            for (let remaining = index + 1; remaining < fileResults.length; remaining++) {
              fileResults[remaining] = {
                ...fileResults[remaining],
                status: 'not-attempted',
                detail: reason,
              };
            }
            setUploadResults([...fileResults]);
            break;
          }
        }
      }

      form.reset();
      setUploadSemester('');
      if (uploadedMaterialIds.length > 0) {
        try {
          const refreshed = await refreshCourseData(uploadCourseCode);
          // An exam is what gets evaluated, so it never joins the materials it is compared with.
          if (refreshed && String(fields.get('category')).toLowerCase() !== 'exam') {
            setMaterialSelection((current) => current.courseCode === uploadCourseCode
              ? { ...current, ids: [...new Set([...current.ids, ...uploadedMaterialIds])] }
              : current);
          }
        } catch (error) {
          showError(
            `Uploaded ${uploadedMaterialIds.length} of ${files.length} files, but could not refresh the material list: ${
              userErrorMessage(error, 'Refresh failed.')
            }`,
            'Refresh failed',
            {
              reason: problemOf(error).reason,
              steps: 'Switch courses or reload the page to inspect the newly uploaded materials.',
            },
          );
          return;
        }
      }

      const failedCount = fileResults.filter((result) => result.status === 'failed').length;
      const unknownCount = fileResults.filter((result) => result.status === 'unknown').length;
      const notAttemptedCount = fileResults.filter((result) => result.status === 'not-attempted').length;
      if (failedCount + unknownCount + notAttemptedCount > 0) {
        showError(
          `Indexed ${uploadedMaterialIds.length} of ${files.length} files. ${failedCount} failed, ${unknownCount} outcome(s) unknown, ${notAttemptedCount} not attempted. See batch results for details.`,
          'Upload partially completed',
          {
            reason: 'One or more files were rejected, rate-limited, or timed out during indexing.',
            steps: 'Inspect the Batch results list below, wait if rate-limited, and retry any failed or unattempted files.',
          },
        );
      } else if (uploadedMaterialIds.length > 0) {
        showSuccess(
          uploadedMaterialIds.length === 1
            ? 'Uploaded and indexed 1 course material.'
            : `Uploaded and indexed ${uploadedMaterialIds.length} course materials.`,
          'Materials indexed',
        );
      } else {
        setToast(null);
      }
    } catch (error) {
      showErrorFrom(error, 'Upload failed', 'Material upload failed.');
    } finally {
      setUploadProgress(null);
      setIsUploading(false);
    }
  }

  function putInTrash(material: CourseMaterial, button: HTMLElement) {
    flyToTrash(button.closest('article'));
    trash.put({ kind: 'material', id: material.materialId, title: material.title, detail: `${material.courseCode} · ${materialCategoryLabel(material.category)}` });
    if (examMaterialId === String(material.materialId)) setExamMaterialId('');
  }

  async function handleEvaluate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!courseCode) return;
    const requestedCourseCode = courseCode;
    if (!dataLoaded || materialSelection.courseCode !== requestedCourseCode) {
      showError(
        'Wait for the active course materials to finish loading before evaluating.',
        'Still loading',
        { reason: 'Course materials are still being loaded.', steps: 'Wait a moment until loading completes, then click Run evaluation again.' },
      );
      return;
    }
    if (selectedMaterialIds.length === 0) {
      showError(
        'Select at least one course material to use for evaluation.',
        'No materials selected',
        { reason: 'No indexed materials are selected for comparison.', steps: 'Check at least one course material in Course materials to compare and try again.' },
      );
      return;
    }
    const availableIds = new Set(sourceMaterials.map((material) => material.materialId));
    if (selectedMaterialIds.some((id) => !availableIds.has(id))) {
      showError(
        'The selected materials are out of date. Refresh the active course and try again.',
        'Materials out of date',
        { reason: 'The selected material list no longer matches the indexed course materials.', steps: 'Click Select all or reselect materials for the active course, then run again.' },
      );
      return;
    }

    setIsEvaluating(true);
    setToast(null);
    try {
      const request: {
        evaluationType: string;
        semesterId?: number;
        examMaterialId?: number;
        materialIds: number[];
      } = { evaluationType, materialIds: selectedMaterialIds };
      if (evaluationSemester) request.semesterId = Number(evaluationSemester);
      if (examMaterialId && evaluationType !== 'SlidesAndOrdering') {
        request.examMaterialId = Number(examMaterialId);
      }
      const created = await curriculumRagApi.runEvaluation(requestedCourseCode, request);
      const refreshed = await refreshCourseData(requestedCourseCode);
      if (refreshed) setSelectedEvaluationId(created.evaluationId);
      showSuccess(
        created.overallScore !== null && created.overallScore !== undefined
          ? `Evaluation completed (Overall score: ${created.overallScore.toFixed(1)} / 100).`
          : 'Evaluation completed and report selected.',
        'Evaluation ready',
      );
    } catch (error) {
      const details = evaluationErrorDetails(error);
      showError(details.message, 'Evaluation failed', { reason: details.reason, steps: details.steps });
    } finally {
      setIsEvaluating(false);
    }
  }

  return (
    <div className="page-stack rag-page">
      <section className="rag-hero">
        <div>
          <h2>Course materials &amp; evidence</h2>
        </div>
        <label className="rag-course-picker">
          <span>Active course</span>
          <select
            aria-label="Select course"
            value={courseCode}
            onChange={(event) => {
              const nextCourseCode = event.target.value;
              activeCourseCodeRef.current = nextCourseCode;
              setCourseCode(nextCourseCode);
              setDataLoaded(false);
              setToast(null);
              setMaterials([]);
              setMaterialSelection({ courseCode: nextCourseCode, ids: [] });
              setEvaluations([]);
              setSelectedEvaluationId(null);
              setExamMaterialId('');
            }}
            disabled={courses.length === 0 || isUploading || isEvaluating}
          >
            {courses.length === 0 && <option value="">Loading courses…</option>}
            {courses.map((course) => (
              <option key={course.code} value={course.code}>{course.code} · {course.title}</option>
            ))}
          </select>
        </label>
      </section>

      {toast && createPortal(
        <div className="rag-toast-layer">
          <div
            className={`rag-toast rag-toast-${toast.kind}`}
            role={toast.kind === 'error' ? 'alert' : 'status'}
            aria-live={toast.kind === 'error' ? 'assertive' : 'polite'}
          >
            <div className="rag-toast-body">
              <strong>{toast.title}</strong>
              <p>{toast.message}</p>
              {toast.kind === 'error' && toast.reason && toast.reason !== toast.message && (
                <p><span className="notice-label">Why:</span> {toast.reason}</p>
              )}
              {toast.kind === 'error' && toast.steps && (
                <p><span className="notice-label">How to fix:</span> {toast.steps}</p>
              )}
            </div>
            <button
              type="button"
              className="rag-toast-close"
              onClick={() => setToast(null)}
              aria-label="Dismiss notification"
            >
              ×
            </button>
          </div>
        </div>,
        document.body,
      )}

      {!courseCode && courses.length > 0 && (
        <p className="rag-alert">Choose a course to manage its materials and evaluations.</p>
      )}

      <div className={side ? 'rag-sides picked' : 'rag-sides'} role="group" aria-label="What do you want to do?">
        <button type="button" aria-pressed={side === 'materials'} onClick={() => setSide('materials')}>
          <i className="side-art files" aria-hidden="true"><b /><b /><b /></i>
          <span><strong>Course materials</strong><small>{isLoading ? 'Loading…' : `${kept.length} ${kept.length === 1 ? 'file' : 'files'}`}</small></span>
        </button>
        <button type="button" aria-pressed={side === 'evaluation'} onClick={() => setSide('evaluation')}>
          <i className="side-art score" aria-hidden="true"><b /></i>
          <span><strong>Curriculum evaluation</strong><small>{isLoading ? 'Loading…' : isEvaluating ? 'Running now' : `${evaluations.length} ${evaluations.length === 1 ? 'report' : 'reports'}`}</small></span>
        </button>
      </div>

      <div className="rag-workspace">
        <section className="panel rag-panel" hidden={side !== 'materials'}>
          <div className="panel-header rag-panel-header">
            <div>
              <h3>Course materials</h3>
              <p className="muted">PDF, PowerPoint, Word, text, and Markdown · up to 50 MB each</p>
            </div>
            <span className="rag-count">{kept.length} indexed</span>
          </div>

          {canManageMaterials && (
            <form className="rag-upload-form" onSubmit={handleUpload}>
            <div className="rag-form-heading">
              <strong>Add learning material</strong>
              <span>Upload the exam being evaluated as “Exam”; upload older papers as “Past exam” for historical context.</span>
            </div>
            <div className="rag-form-grid">
              <label>
                Category
                <select name="category" defaultValue="Slide">
                  <option value="Textbook">Textbook</option>
                  <option value="Slide">Slides</option>
                  <option value="Assignment">Assignment</option>
                  <option value="Exam">Exam</option>
                  <option value="PastExam">Past exam</option>
                </select>
              </label>
              <label>
                Display title
                <input name="title" type="text" placeholder="Uses the filename when blank" />
              </label>
              <label>
                Lecture number
                <input name="lectureNumber" type="number" min="1" placeholder="Auto-detect" />
              </label>
              <label>
                Semester
                <select
                  name="semesterId"
                  value={uploadSemester}
                  onChange={(event) => setUploadSemester(event.target.value)}
                >
                  <option value="">Not specified</option>
                  {semesters.map((semester) => (
                    <option key={semester.id} value={semester.id}>
                      {semester.name} · {semester.academicYear}
                    </option>
                  ))}
                </select>
              </label>
              <label className="rag-file-field">
                Material files
                <input
                  name="file"
                  type="file"
                  accept=".pdf,.pptx,.docx,.txt,.md"
                  multiple
                  required
                  disabled={isUploading}
                  onChange={() => setUploadResults([])}
                />
              </label>
            </div>
            <button
              className="rag-primary-button"
              type="submit"
              disabled={!courseCode || isUploading || isEvaluating}
            >
              {isUploading ? 'Indexing files…' : 'Upload & index'}
            </button>
            <p className="rag-upload-progress" aria-live="polite">
              {uploadProgress ?? 'Select multiple files to upload them together; each filename becomes its title.'}
            </p>
            {uploadResults.length > 0 && (
              <div className="rag-upload-results" role="region" aria-label="Batch upload results" aria-live="polite">
                <strong>Batch results</strong>
                <ul>
                  {uploadResults.map((result, index) => (
                    <li className={`rag-upload-result rag-upload-result-${result.status}`} key={`${index}-${result.fileName}`}>
                      <span>{result.fileName}</span>
                      <strong>{UPLOAD_STATUS_LABELS[result.status]}</strong>
                      {result.detail && <small>{result.detail}</small>}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            </form>
          )}

          <div className="rag-material-list">
            <div className="rag-list-heading">
              <strong>Indexed library</strong>
              <span>{isLoading ? 'Refreshing…' : `${kept.length} ${kept.length === 1 ? 'material' : 'materials'}`}</span>
            </div>
            {kept.length > 1 && (
              <div className="tidy">
                <div className="pick-row" role="group" aria-label="Organise">
                  {ORDERS.map(([key, label]) => <button key={key} type="button" aria-pressed={order === key} onClick={() => setOrder(key)}>{label}</button>)}
                </div>
                <input type="search" value={query} placeholder="Find a file" aria-label="Find a file" onChange={(event) => setQuery(event.target.value)} />
              </div>
            )}
            {kept.length > 0 && library.length === 0 && <p className="rag-empty-inline">No file matches.</p>}
            {!isLoading && kept.length === 0 && (
              <div className="rag-empty">
                <span className="rag-empty-mark">＋</span>
                <strong>No materials yet</strong>
                <p>Upload course materials and past exams to build the evidence and context used for evaluation.</p>
              </div>
            )}
            {library.map((material, index) => (
              <Fragment key={material.materialId}>
              {groupOf(material) && groupOf(material) !== (index ? groupOf(library[index - 1]) : null) && <h4 className="group-name">{groupOf(material)}</h4>}
              <article className="rag-material">
                <div className="rag-material-topline">
                  <span className="rag-pill">{materialCategoryLabel(material.category)}</span>
                  <span className="rag-material-status">{material.vectorSyncStatus}</span>
                </div>
                <div className="rag-material-title">
                  <div>
                    <h4>{material.title}</h4>
                    <p>{material.fileName}</p>
                  </div>
                  {canManageMaterials && (
                    <button
                      className="rag-text-button"
                      type="button"
                      onClick={(event) => putInTrash(material, event.currentTarget)}
                      aria-label={`Move ${material.title} to the trash`}
                    >
                      Move to trash
                    </button>
                  )}
                </div>
                <div className="rag-material-meta">
                  <span>
                    {material.category.toLowerCase() === 'exam'
                      ? material.lectureNumber > 0
                        ? `Cutoff: Lecture ${material.lectureNumber}`
                        : 'Cutoff: latest selected lecture'
                      : material.category.toLowerCase() === 'pastexam'
                        ? 'Historical assessment · no lecture cutoff'
                        : `Lecture ${material.lectureNumber}`}
                  </span>
                  <span>{material.pageOrSlideCount} pages/slides</span>
                  <span>{material.chunkCount} indexed chunks</span>
                </div>
                {material.outline.length > 0 && (
                  <details className="rag-outline">
                    <summary>View extracted outline ({material.outline.length} topics)</summary>
                    <ol>
                      {material.outline.map((item, index) => (
                        <li key={`${item.pageOrSlideNo}-${index}`}>
                          <span>{item.pageOrSlideNo ? `Page ${item.pageOrSlideNo} · ` : ''}{item.topic}</span>
                          {item.summary && <p>{item.summary}</p>}
                        </li>
                      ))}
                    </ol>
                  </details>
                )}
              </article>
              </Fragment>
            ))}
          </div>
        </section>

        <section className="panel rag-panel" hidden={side !== 'evaluation'}>
          <div className="panel-header rag-panel-header">
            <div>
              <h3>Curriculum evaluation</h3>
            </div>
            <span className="rag-count">{evaluations.length} {evaluations.length === 1 ? 'report' : 'reports'}</span>
          </div>

          {canEvaluate && (
            <form className="rag-evaluation-form" onSubmit={handleEvaluate}>
            <label>
              Evaluation scope
              <select value={evaluationType} onChange={(event) => setEvaluationType(event.target.value)}>
                {EVALUATION_TYPES.map((type) => (
                  <option key={type.value} value={type.value}>{type.label}</option>
                ))}
              </select>
            </label>
            <div className="rag-form-grid rag-eval-fields">
              <label>
                Semester context
                <select value={evaluationSemester} onChange={(event) => setEvaluationSemester(event.target.value)}>
                  <option value="">All available material</option>
                  {semesters.map((semester) => (
                    <option key={semester.id} value={semester.id}>
                      {semester.name} · {semester.academicYear}
                    </option>
                  ))}
                </select>
              </label>
              {evaluationType !== 'SlidesAndOrdering' && (
                <label>
                  Exam to evaluate (optional)
                  <select value={examMaterialId} onChange={(event) => setExamMaterialId(event.target.value)}>
                    <option value="">{trashedExam ? 'All course exams, also those in the trash' : 'All course exams'}</option>
                    {examMaterials.map((material) => (
                      <option key={material.materialId} value={material.materialId}>{material.title}</option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            {evaluationType !== 'SlidesAndOrdering' && examMaterials.length === 0 && (
              <p className="rag-empty-inline">No exam uploaded yet. Add it under Course materials with Category “Exam”.</p>
            )}
            <div className="rag-material-selection">
              <div className="rag-selection-heading">
                <div>
                  <strong>Course materials to compare</strong>
                  <span>{selectedMaterialIds.length} of {sourceMaterials.length} selected</span>
                </div>
                <div className="rag-selection-actions">
                  <button
                    className="rag-quiet-button"
                    type="button"
                    onClick={() => updateSelectedMaterialIds(() =>
                      sourceMaterials.map((material) => material.materialId),
                    )}
                    disabled={sourceMaterials.length === 0}
                  >
                    Select all
                  </button>
                  <button
                    className="rag-quiet-button"
                    type="button"
                    onClick={() => updateSelectedMaterialIds(() => [])}
                    disabled={selectedMaterialIds.length === 0}
                  >
                    Clear
                  </button>
                </div>
              </div>
              {sourceMaterials.length === 0 ? (
                <p className="rag-empty-inline">Upload textbooks, slides, assignments, or past exams for this course to use in evaluation.</p>
              ) : (
                <div className="rag-material-options" role="group" aria-label="Course materials to compare">
                  {sourceMaterials.map((material) => (
                    <label className="rag-material-option" key={material.materialId}>
                      <input
                        type="checkbox"
                        checked={selectedMaterialIdSet.has(material.materialId)}
                        onChange={(event) => {
                          updateSelectedMaterialIds((current) => event.target.checked
                            ? [...current, material.materialId]
                            : current.filter((id) => id !== material.materialId));
                        }}
                      />
                      <span>
                        <strong>{material.title}</strong>
                        <small>
                          {materialCategoryLabel(material.category)}
                          {material.category.toLowerCase() === 'pastexam' ? '' : ` · Lecture ${material.lectureNumber}`}
                          {` · ${material.chunkCount} chunks`}
                        </small>
                      </span>
                    </label>
                  ))}
                </div>
              )}
            </div>
            <button
              className="rag-primary-button"
              type="submit"
              disabled={
                !courseCode
                || isEvaluating
                || isUploading
                || isLoading
                || selectedMaterialIds.length === 0
              }
            >
              {isEvaluating ? 'Analyzing course evidence…' : 'Run evaluation'}
            </button>
            </form>
          )}

          <div className="rag-report-area">
            <div className="rag-list-heading">
              <strong>Evaluation reports</strong>
              <span>{evaluations.length ? 'Most recent first' : 'No reports yet'}</span>
            </div>
            {evaluations.length > 0 && (
              <label className="rag-report-picker">
                <span>Selected report</span>
                <select
                  value={selectedEvaluationId ?? ''}
                  onChange={(event) => setSelectedEvaluationId(Number(event.target.value))}
                >
                  {evaluations.map((evaluation) => (
                    <option key={evaluation.evaluationId} value={evaluation.evaluationId}>
                      {new Date(evaluation.createdAt).toLocaleString()} · {EVALUATION_TYPES.find((type) => type.value === evaluation.evaluationType)?.label ?? evaluation.evaluationType}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {selectedEvaluation && (
              <article className="rag-report">
                <div className="rag-report-summary">
                  <div>
                    <span className="rag-pill">{EVALUATION_TYPES.find((type) => type.value === selectedEvaluation.evaluationType)?.label ?? selectedEvaluation.evaluationType}</span>
                    <h4>{selectedEvaluation.summary || 'Evaluation report'}</h4>
                    <p>{new Date(selectedEvaluation.createdAt).toLocaleString()} · {selectedEvaluation.status}</p>
                  </div>
                  {selectedEvaluation.overallScore !== null && (
                    <ScoreRing key={selectedEvaluation.evaluationId} score={selectedEvaluation.overallScore} />
                  )}
                </div>
                <FindingsView evaluation={selectedEvaluation} />
              </article>
            )}
            {!isLoading && evaluations.length === 0 && (
              <div className="rag-empty rag-empty-report">
                <strong>Reports will appear here</strong>
                <p>Run a review to assess course sequence, learning outcomes, or exam readiness.</p>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
