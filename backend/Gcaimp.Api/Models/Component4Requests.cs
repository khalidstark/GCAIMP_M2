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
