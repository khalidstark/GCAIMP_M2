using System.ComponentModel.DataAnnotations;

namespace Gcaimp.Api.Rag.Models;

public static class MaterialCategories
{
    public const string Textbook = "Textbook";
    public const string Slide = "Slide";
    public const string Assignment = "Assignment";
    public const string Exam = "Exam";
    public const string PastExam = "PastExam";

    public static readonly HashSet<string> All = new(StringComparer.OrdinalIgnoreCase)
    {
        Textbook, Slide, Assignment, Exam, PastExam
    };
}

public static class EvaluationTypes
{
    public const string SlidesAndOrdering = "SlidesAndOrdering";
    public const string ExamReadiness = "ExamReadiness";
    public const string FullCourse = "FullCourse";

    public static readonly HashSet<string> All = new(StringComparer.OrdinalIgnoreCase)
    {
        SlidesAndOrdering, ExamReadiness, FullCourse
    };
}

public sealed record ExtractedImage(
    byte[] Bytes,
    string MimeType,
    string Label);

public sealed record ExtractedSegment(
    int PageOrSlideNo,
    string? Heading,
    string Text,
    IReadOnlyList<ExtractedImage> Images);

public sealed record EmbeddingInput(
    string Text,
    string? Title = null,
    IReadOnlyList<ExtractedImage>? Images = null);

public sealed record TextChunk(
    int ChunkIndex,
    int? PageOrSlideNo,
    string? SectionTitle,
    string TextContent,
    int TokenEstimate,
    IReadOnlyList<ExtractedImage>? Images = null);

public sealed record TopicOutlineItem(
    int PageOrSlideNo,
    string Topic,
    string Summary);

public sealed record IndexedChunkPoint(
    long ChunkId,
    int MaterialId,
    string CourseCode,
    string Category,
    int LectureNumber,
    int? PageOrSlideNo,
    string? SectionTitle,
    float[] Vector);

public sealed record VectorSearchHit(
    long ChunkId,
    int MaterialId,
    string CourseCode,
    string Category,
    int LectureNumber,
    int? PageOrSlideNo,
    string? SectionTitle,
    float Score,
    string TextContent);

public sealed record CourseMaterialDto(
    int MaterialId,
    string CourseCode,
    int? SemesterId,
    int UploadedByMemberId,
    string Category,
    string Title,
    int LectureNumber,
    string FileName,
    string ContentType,
    int PageOrSlideCount,
    IReadOnlyList<TopicOutlineItem> Outline,
    int ChunkCount,
    string VectorSyncStatus,
    DateTime UploadedAt);

public sealed record RagCitation(
    long ChunkId,
    int MaterialId,
    string MaterialTitle,
    string Category,
    int LectureNumber,
    int? PageOrSlideNo,
    string? SectionTitle,
    float Score,
    string Excerpt);

public sealed record TopicOrderFinding(
    int LectureNumber,
    string MaterialTitle,
    string IssueType,
    string Severity,
    string Description,
    string Recommendation,
    IReadOnlyList<RagCitation> Citations);

public sealed record GapFinding(
    string Area,
    string Severity,
    string Description,
    string Recommendation,
    IReadOnlyList<RagCitation> Citations);

public sealed record IloCoverageItem(
    string IloCode,
    string Statement,
    string CoverageStatus,
    string EvidenceSummary,
    IReadOnlyList<RagCitation> Citations);

public sealed record ExamFacetFinding(
    string PartId,
    IReadOnlyList<string> RequiredConcepts,
    string Status,
    string EvidenceQuote,
    string Explanation,
    IReadOnlyList<RagCitation> Citations);

public sealed record ExamQuestionFinding(
    int QuestionNumber,
    string QuestionSummary,
    string Status,
    string Explanation,
    string SuggestedAction,
    IReadOnlyList<RagCitation> Citations)
{
    public IReadOnlyList<RagCitation> PreviouslyAssessedCitations { get; init; } = [];
    public IReadOnlyList<ExamFacetFinding> FacetFindings { get; init; } = [];
}

public sealed record SlidesAndOrderingResult(
    decimal Score,
    string Summary,
    IReadOnlyList<TopicOrderFinding> TopicOrderFindings,
    IReadOnlyList<GapFinding> SlideGaps,
    IReadOnlyList<GapFinding> AssignmentGaps,
    IReadOnlyList<IloCoverageItem> IloCoverage);

public sealed record ExamReadinessResult(
    int ExamMaterialId,
    string ExamTitle,
    int UpToLectureNumber,
    decimal Score,
    string Summary,
    IReadOnlyList<ExamQuestionFinding> QuestionFindings,
    bool IsPartial = false)
{
    public IReadOnlyList<UncoveredExamPart> UncoveredParts { get; init; } = [];
}

public sealed record UncoveredExamPart(
    int QuestionNumber,
    string PartId,
    string Reason);

public sealed record FullEvaluationFindings(
    SlidesAndOrderingResult? SlidesAndOrdering,
    IReadOnlyList<ExamReadinessResult> ExamReadiness);

public sealed record CurriculumEvaluationDto(
    int EvaluationId,
    string CourseCode,
    int? SemesterId,
    int RequestedByMemberId,
    string EvaluationType,
    string Status,
    decimal? OverallScore,
    string? Summary,
    FullEvaluationFindings? Findings,
    DateTime CreatedAt)
{
    public bool IsPartial => Findings?.ExamReadiness.Any(exam => exam.IsPartial) == true;
}

public sealed record RunEvaluationRequest(
    [Required] string EvaluationType,
    int? SemesterId = null,
    int? ExamMaterialId = null,
    IReadOnlyList<int>? MaterialIds = null);

public sealed record CreateProposalFromEvaluationRequest(
    [Required, MaxLength(150)] string Title,
    [Required, MaxLength(1000)] string Rationale,
    [Required, MaxLength(50)] string ModificationType,
    [Required, MaxLength(1000)] string CurrentStateSummary,
    [Required, MaxLength(1000)] string ProposedStateSummary,
    [Required] int ProgramId,
    [Required, MaxLength(20)] string VersionLabel,
    [Required, MaxLength(50)] string AcademicYear,
    int? AssessmentId = null);
