using System.ComponentModel.DataAnnotations;

namespace Gcaimp.Api.Models;

public sealed record BroadcastRequest(
    [MaxLength(1000)] string? MessageContent,
    [Required] string Urgency,
    [MaxLength(50)] string? Category,
    [Required] string TargetRole);

public sealed record OpenAccreditationReviewRequest(
    [Required] int ProgramID,
    [MaxLength(150)] string? AccreditingBody,
    [MaxLength(50)] string? ReviewType,
    [MaxLength(50)] string? ReviewCycle,
    DateOnly? NextReviewDue);

public sealed record UpdateAccreditationReviewRequest(
    [Required] string Status,
    [MaxLength(50)] string? Decision,
    DateOnly? SubmissionDate);
