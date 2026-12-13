using System.ComponentModel.DataAnnotations;

namespace Gcaimp.Api.Models;

public sealed record ApiErrorResponse(
    string Message,
    string Reason,
    string Steps);

public sealed record LoginRequest(
    [Required, EmailAddress] string Email,
    [Required] string Password);

public sealed record RegisterAdminRequest(
    [Required, MaxLength(150)] string FullName,
    [Required, MaxLength(50)] string UniversityIDNo,
    [Required, EmailAddress, MaxLength(150)] string Email,
    [Required, MinLength(6), MaxLength(200)] string Password,
    [MaxLength(50)] string? Phone,
    [MaxLength(50)] string? AcademicRank,
    [MaxLength(50)] string? EmploymentStatus,
    int? FacultyID,
    [MaxLength(50)] string? AdminLevel);

public sealed record AddAcademicMemberRequest(
    [Required, MaxLength(150)] string FullName,
    [Required, MaxLength(50)] string UniversityIDNo,
    [Required, EmailAddress, MaxLength(150)] string Email,
    [MaxLength(50)] string? Phone,
    [MaxLength(50)] string? AcademicRank,
    [MaxLength(50)] string? EmploymentStatus,
    string AccountStatus = "Active",
    int? FacultyID = null,
    [MinLength(6), MaxLength(200)] string? Password = null);

public sealed record UpdateContactInfoRequest(
    [EmailAddress, MaxLength(150)] string? Email,
    [MaxLength(50)] string? Phone);

public sealed record UpdateAccountStatusRequest(
    [Required, MaxLength(50)] string AccountStatus);

public sealed record AssignInstructorRoleRequest(
    [MaxLength(150)] string? ResearchArea,
    [MaxLength(50)] string? OfficeLocation,
    [Range(0, 100)] int? TeachingLoad);

public sealed record AssignTeachingAssistantRoleRequest(
    [MaxLength(50)] string? AssistantLevel,
    [Required] int SupervisorID);

public sealed record AddProgramRequest(
    string Name,
    string? DegreeLevel,
    int? TotalCreditHours,
    string? StandardDuration,
    string? Description,
    int FacultyID);

public sealed record AddCourseRequest(
    string CourseCode,
    string Title,
    string? Description,
    int CreditHours,
    string? Level,
    string CourseType,
    int? DefaultStudySemester,
    string? RequiredForProgram,
    string? ElectivePool,
    string? MinSelectionRule);

public sealed record AddSemesterRequest(
    string Name,
    string AcademicYear,
    DateOnly StartDate,
    DateOnly EndDate);

public sealed record CreateCourseOfferingRequest(
    [Required, MaxLength(20)] string CourseCode,
    [Range(1, int.MaxValue)] int SemesterID,
    [Required, MaxLength(20)] string SectionID,
    [Required, MaxLength(50)] string DeliveryMode,
    [Range(0, int.MaxValue)] int EnrolledCount,
    [Range(1, int.MaxValue)] int InstructorID);

public sealed record AssignTeachingAssistantRequest(
    [Required, MaxLength(20)] string CourseCode,
    [Range(1, int.MaxValue)] int SemesterID,
    [Required, MaxLength(20)] string SectionID,
    [Range(1, int.MaxValue)] int TAID);

public sealed record SubmitProposalRequest(
    [Required, MaxLength(150)] string Title,
    [Required, MaxLength(1000)] string Rationale,
    [Required, MaxLength(50)] string ModificationType,
    [MaxLength(1000)] string? CurrentStateSummary,
    [MaxLength(1000)] string? ProposedStateSummary,
    [Required, MaxLength(20)] string CourseCode,
    [Range(1, int.MaxValue)] int ProgramID,
    [Required, MaxLength(20)] string VersionLabel,
    [Required, MaxLength(50)] string AcademicYear,
    int? AssessmentID);

public sealed record ReviseProposalRequest(
    [MaxLength(1000)] string? Rationale,
    [MaxLength(1000)] string? ProposedStateSummary);

public sealed record ProposalDecisionRequest(
    [Required, MaxLength(50)] string Decision,
    [MaxLength(1000)] string? Comments);

public sealed record ApproveCurriculumVersionRequest(
    [Range(1, int.MaxValue)] int ProgramID,
    [Required, MaxLength(20)] string VersionLabel,
    [Required, MaxLength(50)] string AcademicYear);

public sealed record UniversityDecisionRequest(
    [Required, MaxLength(20)] string ItemType,
    [Range(1, int.MaxValue)] int ItemID,
    [Required, MaxLength(50)] string Decision,
    [MaxLength(1000)] string? Comments);
