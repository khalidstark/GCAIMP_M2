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

public sealed record AssignDeanRoleRequest(
    [Range(1, int.MaxValue)] int FacultyID,
    [MaxLength(150)] string? ApprovalAuthorityScope);

public sealed record AssignManagementRoleRequest(
    [MaxLength(150)] string? ManagementTitle,
    [MaxLength(50)] string? DecisionAuthorityLevel,
    [MaxLength(150)] string? GovernanceScope);

public sealed record AssignReviewerRoleRequest(
    [MaxLength(150)] string? ReviewDomain,
    [MaxLength(50)] string? ReviewAuthorityLevel,
    [MaxLength(150)] string? CommitteeMembership);

public sealed record AddProgramRequest(
    [Required, MaxLength(150)] string Name,
    [MaxLength(50)] string? DegreeLevel,
    [Range(1, int.MaxValue)] int? TotalCreditHours,
    [MaxLength(50)] string? StandardDuration,
    [MaxLength(1000)] string? Description,
    [Range(1, int.MaxValue)] int FacultyID);

public sealed record AddCourseRequest(
    [Required, MaxLength(20)] string CourseCode,
    [Required, MaxLength(150)] string Title,
    [MaxLength(1000)] string? Description,
    [Range(1, int.MaxValue)] int CreditHours,
    [MaxLength(50)] string? Level,
    [Required, MaxLength(20)] string CourseType,
    [Range(1, int.MaxValue)] int? DefaultStudySemester,
    [MaxLength(150)] string? RequiredForProgram,
    [MaxLength(100)] string? ElectivePool,
    [MaxLength(300)] string? MinSelectionRule);

public sealed record AddSemesterRequest(
    [Required, MaxLength(50)] string Name,
    [Required, MaxLength(50)] string AcademicYear,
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
