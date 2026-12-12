using System.ComponentModel.DataAnnotations;

namespace Gcaimp.Api.Models;

public sealed record AddIloRequest(
    [Required, MaxLength(20)] string ILOCode,
    [Required, MaxLength(1000)] string Statement,
    [MaxLength(50)] string? CognitiveLevel);

public sealed record UpdateIloRequest(
    [MaxLength(1000)] string? Statement,
    [MaxLength(50)] string? CognitiveLevel);

public sealed record MapIloToPloRequest(
    [Required, MaxLength(20)] string CourseCode,
    [Required, MaxLength(20)] string ILOCode,
    [Range(1, int.MaxValue)] int ProgramID,
    [Required, MaxLength(20)] string PLOCode,
    [Required, MaxLength(50)] string CoverageLevel,
    bool IsAssessmentPoint);

public sealed record ReviewOutcomeMappingRequest(
    [Required, MaxLength(50)] string MappingStatus);

public sealed record RecordOutcomeAssessmentRequest(
    [Required, MaxLength(20)] string CourseCode,
    [Required, MaxLength(20)] string ILOCode,
    [Range(1, int.MaxValue)] int SemesterID,
    [Required, MaxLength(20)] string SectionID,
    [Range(1, int.MaxValue)] int MappingID,
    [Required, MaxLength(150)] string Instrument,
    [MaxLength(1000)] string? Description,
    [Range(typeof(decimal), "0", "99999999.99")] decimal TargetThreshold,
    [Range(typeof(decimal), "0", "99999999.99")] decimal AttainedValue,
    [Range(1, int.MaxValue)] int? SampleSize,
    [MaxLength(1000)] string? AnalysisNotes);

public sealed record AddCorrectiveActionRequest(
    [Required, MaxLength(1000)] string CorrectiveAction);

public sealed record CourseSummaryDto(
    string CourseCode,
    string Title,
    string? Description,
    int CreditHours,
    string? Level);

public sealed record CourseIloDto(
    string ILOCode,
    string Statement,
    string? CognitiveLevel);

public sealed record PloDto(
    int ProgramID,
    string PLOCode,
    string Statement,
    string? Category);

public sealed record OutcomeMappingDto(
    int MappingID,
    int ProgramID,
    string ProgramName,
    string PLOCode,
    string PLOStatement,
    string CourseCode,
    string CourseTitle,
    string ILOCode,
    string ILOStatement,
    string CoverageLevel,
    bool IsAssessmentPoint,
    string MappingStatus);

public sealed record CurriculumMapEntryDto(
    string PLOCode,
    string PLOStatement,
    string CourseCode,
    string ILOCode,
    string ILOStatement,
    string CoverageLevel,
    bool IsAssessmentPoint,
    string MappingStatus);

public sealed record PloCoverageSummaryDto(
    string PLOCode,
    string Statement,
    int IntroducedCourses,
    int ReinforcedCourses,
    int MasteredCourses,
    int AssessmentPoints);

public sealed record UncoveredPloDto(
    string PLOCode,
    string Statement);

public sealed record InstructorOfferingDto(
    int SemesterID,
    string Semester,
    string CourseCode,
    string CourseTitle,
    string SectionID,
    string? DeliveryMode,
    int EnrolledCount,
    string? Status);

public sealed record OfferingAssessmentDto(
    int AssessmentID,
    string ILOCode,
    string Instrument,
    decimal TargetThreshold,
    decimal AttainedValue,
    string Result);

public sealed record RecordedAssessmentDto(
    int AssessmentID,
    string CourseCode,
    string ILOCode,
    int SemesterID,
    string SectionID,
    int MappingID,
    string Instrument,
    decimal TargetThreshold,
    decimal AttainedValue,
    bool TargetMet,
    string Message);

public sealed record UnmetAssessmentDto(
    int AssessmentID,
    string CourseCode,
    string ILOCode,
    string ILOStatement,
    string Semester,
    string SectionID,
    string Instrument,
    decimal TargetThreshold,
    decimal AttainedValue,
    string? CorrectiveAction);

public sealed record CorrectiveActionEffectDto(
    int SemesterID,
    string Semester,
    DateOnly StartDate,
    string SectionID,
    string Instrument,
    decimal TargetThreshold,
    decimal AttainedValue,
    string Result,
    string? CorrectiveAction);

public sealed record PloAttainmentDto(
    int ProgramID,
    int SemesterID,
    string Semester,
    string PLOCode,
    string Statement,
    string? Category,
    decimal? AttainmentRate);

public sealed record AssessmentBelowTargetDto(
    int AssessmentID,
    string CourseCode,
    string CourseTitle,
    string ILOCode,
    string SectionID,
    string PLOCode,
    string Instrument,
    decimal TargetThreshold,
    decimal AttainedValue,
    string? CorrectiveAction);

public sealed record AttainmentTrendDto(
    int SemesterID,
    string Semester,
    DateOnly StartDate,
    int TotalAssessments,
    int MetAssessments,
    decimal MetPercentage);

public sealed record OutcomeActionMessage(
    string Message);

/// <summary>
/// Represents the result of a Component 2 service operation with HTTP status and actionable error details.
/// </summary>
public sealed record OutcomeResult<T>(
    T? Value,
    int StatusCode,
    ApiErrorResponse? Error)
{
    public bool Succeeded => Error is null;

    public static OutcomeResult<T> Ok(T value) =>
        new(value, StatusCodes.Status200OK, null);

    public static OutcomeResult<T> Created(T value) =>
        new(value, StatusCodes.Status201Created, null);

    public static OutcomeResult<T> BadRequest(string message, string reason, string steps) =>
        new(default, StatusCodes.Status400BadRequest, new ApiErrorResponse(message, reason, steps));

    public static OutcomeResult<T> Forbidden(string reason, string steps) =>
        new(default, StatusCodes.Status403Forbidden, new ApiErrorResponse("Access denied.", reason, steps));

    public static OutcomeResult<T> NotFound(string message, string reason, string steps) =>
        new(default, StatusCodes.Status404NotFound, new ApiErrorResponse(message, reason, steps));

    public static OutcomeResult<T> Conflict(string message, string reason, string steps) =>
        new(default, StatusCodes.Status409Conflict, new ApiErrorResponse(message, reason, steps));
}
