import { apiDelete, apiGet, apiPost, apiPostForm } from './client';

export interface TopicOutlineItem {
  pageOrSlideNo: number;
  topic: string;
  summary: string;
}

export interface CourseMaterial {
  materialId: number;
  courseCode: string;
  semesterId: number | null;
  uploadedByMemberId: number;
  category: string;
  title: string;
  lectureNumber: number;
  fileName: string;
  contentType: string;
  pageOrSlideCount: number;
  outline: TopicOutlineItem[];
  chunkCount: number;
  vectorSyncStatus: string;
  uploadedAt: string;
}

export interface RagCitation {
  chunkId: number;
  materialId: number;
  materialTitle: string;
  category: string;
  lectureNumber: number;
  pageOrSlideNo: number | null;
  sectionTitle: string | null;
  score: number;
  excerpt: string;
}

export interface TopicOrderFinding {
  lectureNumber: number;
  materialTitle: string;
  issueType: string;
  severity: string;
  description: string;
  recommendation: string;
  citations: RagCitation[];
}

export interface GapFinding {
  area: string;
  severity: string;
  description: string;
  recommendation: string;
  citations: RagCitation[];
}

export interface IloCoverageItem {
  iloCode: string;
  statement: string;
  coverageStatus: string;
  evidenceSummary: string;
  citations: RagCitation[];
}

export interface ExamFacetFinding {
  partId: string;
  requiredConcepts: string[];
  status: string;
  evidenceQuote: string;
  explanation: string;
  citations: RagCitation[];
}

export interface ExamQuestionFinding {
  questionNumber: number;
  questionSummary: string;
  status: string;
  explanation: string;
  suggestedAction: string;
  citations: RagCitation[];
  previouslyAssessedCitations: RagCitation[];
  facetFindings?: ExamFacetFinding[];
}

export interface SlidesAndOrderingResult {
  score: number;
  summary: string;
  topicOrderFindings: TopicOrderFinding[];
  slideGaps: GapFinding[];
  assignmentGaps: GapFinding[];
  iloCoverage: IloCoverageItem[];
}

export interface ExamReadinessResult {
  examMaterialId: number;
  examTitle: string;
  upToLectureNumber: number;
  score: number;
  summary: string;
  questionFindings: ExamQuestionFinding[];
  isPartial: boolean;
  uncoveredParts: { questionNumber: number; partId: string; reason: string }[];
}

export interface CurriculumEvaluation {
  evaluationId: number;
  courseCode: string;
  semesterId: number | null;
  requestedByMemberId: number;
  evaluationType: string;
  status: string;
  overallScore: number | null;
  summary: string | null;
  findings: {
    slidesAndOrdering: SlidesAndOrderingResult | null;
    examReadiness: ExamReadinessResult[];
  } | null;
  createdAt: string;
}

export interface RunEvaluationRequest {
  evaluationType: string;
  semesterId?: number;
  examMaterialId?: number;
  materialIds?: number[];
}

export const curriculumRagApi = {
  getMaterials: (courseCode: string) =>
    apiGet<CourseMaterial[]>(`/curriculum-rag/${encodeURIComponent(courseCode)}/materials`),
  uploadMaterial: (courseCode: string, form: FormData) =>
    apiPostForm<CourseMaterial>(`/curriculum-rag/${encodeURIComponent(courseCode)}/materials`, form),
  deleteMaterial: (materialId: number) =>
    apiDelete(`/curriculum-rag/materials/${materialId}`),
  getEvaluations: (courseCode: string) =>
    apiGet<CurriculumEvaluation[]>(`/curriculum-rag/${encodeURIComponent(courseCode)}/evaluations`),
  runEvaluation: (courseCode: string, body: RunEvaluationRequest) =>
    apiPost<CurriculumEvaluation, RunEvaluationRequest>(
      `/curriculum-rag/${encodeURIComponent(courseCode)}/evaluate`,
      body,
    ),
};
