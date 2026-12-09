namespace Gcaimp.Api.Models;

public sealed record AddAcademicMemberRequest(
    string FullName,
    string UniversityIDNo,
    string Email,
    string? Phone,
    string? AcademicRank,
    string? EmploymentStatus,
    string AccountStatus,
    int FacultyID);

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
