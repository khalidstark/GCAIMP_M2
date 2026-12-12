using System.ComponentModel.DataAnnotations;

namespace Gcaimp.Api.Models;

// Request bodies for InnovationController (Component 4: Innovation Initiatives & Training).
// The lengths mirror the column sizes in Tables.sql, so a too-long value is refused before it
// reaches the database.

/// <summary>
/// Body of POST /api/innovation/initiatives. The submitter and faculty are not here on purpose:
/// the controller takes them from the signed-in member, so nobody can register in someone else's name.
/// </summary>
public sealed record RegisterInitiativeRequest(
    [Required, MaxLength(150)] string Title,
    [MaxLength(1000)] string? Description,
    [MaxLength(1000)] string? Motivation,
    [Required, MaxLength(20)] string CourseCode,
    [Range(1, int.MaxValue)] int SemesterID,
    [Required, MaxLength(20)] string SectionID,
    [Range(1, int.MaxValue)] int TargetStartSemesterID,
    DateOnly? ImplementationDeadline,
    int? AssessmentID);

/// <summary>Body of POST /api/innovation/initiatives/{id}/milestones.</summary>
public sealed record AddMilestoneRequest(
    [Required, MaxLength(150)] string Title,
    [MaxLength(1000)] string? Description,
    [Required] DateOnly? DueDate);

/// <summary>
/// Body of POST /api/innovation/initiatives/{id}/milestones/{seqNo}/complete.
/// Leave CompletionDate empty to use today's date.
/// </summary>
public sealed record CompleteMilestoneRequest(DateOnly? CompletionDate);

/// <summary>
/// Body of POST /api/innovation/initiatives/{id}/evidence, sent as a form (multipart/form-data)
/// because it can carry a file. Give either File or Url, not both.
/// </summary>
public sealed record UploadEvidenceRequest(
    [Required, MaxLength(150)] string Title,
    [MaxLength(50)] string? ArtifactType,
    [MaxLength(1000)] string? Description,
    int? MilestoneSeqNo,
    [MaxLength(1000)] string? Url,
    IFormFile? File);

/// <summary>
/// Body of POST /api/innovation/initiatives/{id}/decide (dean only).
/// Decision is Approved, Rejected, Returned or Escalated.
/// </summary>
public sealed record InitiativeDecisionRequest(
    [Required, MaxLength(50)] string Decision,
    [MaxLength(1000)] string? Comments);

/// <summary>
/// Body of POST /api/innovation/training/sessions (dean only). Mode is "Online" or "In Person":
/// an online session needs a Platform, an in-person session needs a Venue.
/// </summary>
public sealed record ScheduleTrainingRequest(
    [Range(1, int.MaxValue)] int ToolID,
    [Required, MaxLength(150)] string Title,
    [MaxLength(150)] string? Topic,
    [MaxLength(1000)] string? Description,
    [Required] DateOnly? SessionDate,
    [Range(1, 1440)] int? DurationMinutes,
    [MaxLength(150)] string? Trainer,
    [Range(1, 10000)] int Capacity,
    [Required, MaxLength(20)] string Mode,
    [MaxLength(50)] string? Platform,
    [MaxLength(1000)] string? MeetingLink,
    bool RecordingAvailable,
    [MaxLength(150)] string? Venue,
    [MaxLength(50)] string? Campus,
    [MaxLength(1000)] string? RequiredEquipment);
