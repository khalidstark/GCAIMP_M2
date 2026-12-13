using System.Data;
using System.Security.Claims;
using Gcaimp.Api.Auth;
using Gcaimp.Api.Data;
using Gcaimp.Api.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.SqlClient;

namespace Gcaimp.Api.Controllers;

[Authorize]
[ApiController]
[Route("api/[controller]")]
public sealed class OfferingsController(ISqlExecutor sqlExecutor) : ControllerBase
{
    [HttpGet("semesters")]
    public async Task<IActionResult> GetSemesters(CancellationToken cancellationToken)
    {
        var rows = await sqlExecutor.QueryAsync(
            "SELECT SemesterID, Name, AcademicYear, StartDate, EndDate FROM dbo.Semester ORDER BY StartDate DESC",
            cancellationToken: cancellationToken);
        return Ok(rows);
    }

    [Authorize(Roles = AppRoles.SystemAdmin)]
    [HttpGet("courses")]
    public async Task<IActionResult> GetCourses(CancellationToken cancellationToken)
    {
        var rows = await sqlExecutor.QueryAsync(
            "SELECT CourseCode, Title, CreditHours, Level FROM dbo.Course ORDER BY CourseCode",
            cancellationToken: cancellationToken);
        return Ok(rows);
    }

    [Authorize(Roles = AppRoles.SystemAdmin)]
    [HttpGet("instructors")]
    public async Task<IActionResult> GetInstructors(CancellationToken cancellationToken)
    {
        var rows = await sqlExecutor.QueryAsync(
            """
            SELECT ai.MemberID, m.FullName
            FROM dbo.Academic_Instructor ai
            JOIN dbo.Academic_Member m ON m.MemberID = ai.MemberID
            WHERE m.AccountStatus = 'Active'
            ORDER BY m.FullName
            """,
            cancellationToken: cancellationToken);
        return Ok(rows);
    }

    [Authorize(Roles = AppRoles.SystemAdmin)]
    [HttpGet("teaching-assistants")]
    public async Task<IActionResult> GetTeachingAssistants(CancellationToken cancellationToken)
    {
        var rows = await sqlExecutor.QueryAsync(
            """
            SELECT ta.MemberID, m.FullName
            FROM dbo.Teaching_Assistant ta
            JOIN dbo.Academic_Member m ON m.MemberID = ta.MemberID
            WHERE m.AccountStatus = 'Active'
            ORDER BY m.FullName
            """,
            cancellationToken: cancellationToken);
        return Ok(rows);
    }

    [Authorize(Roles = AppRoles.SystemAdmin)]
    [HttpPost("semesters")]
    public async Task<IActionResult> AddSemester(
        [FromBody] AddSemesterRequest request,
        CancellationToken cancellationToken)
    {
        var name = request.Name.Trim();
        var academicYear = request.AcademicYear.Trim();
        if (string.IsNullOrEmpty(name) || string.IsNullOrEmpty(academicYear))
        {
            return BadRequest(new ApiErrorResponse(
                "Semester not added.",
                "Semester name and academic year are required.",
                "Enter a valid name and academic year, then try again."));
        }

        if (request.EndDate <= request.StartDate)
        {
            return BadRequest(new ApiErrorResponse(
                "Semester not added.",
                "End date must be after start date.",
                "Adjust the semester start and end dates and try again."));
        }

        var result = await sqlExecutor.ExecuteWithResultAsync(
            "dbo.AddSemester",
            [
                new SqlParameter("@Name", name),
                new SqlParameter("@AcademicYear", academicYear),
                new SqlParameter("@StartDate", request.StartDate.ToDateTime(TimeOnly.MinValue)),
                new SqlParameter("@EndDate", request.EndDate.ToDateTime(TimeOnly.MinValue))
            ],
            CommandType.StoredProcedure,
            cancellationToken);

        if (result.ErrorMessage is not null)
        {
            return BadRequest(new ApiErrorResponse(
                "Semester not added.",
                result.ErrorMessage,
                "Use a different name/year or correct the semester date range."));
        }

        return Created(string.Empty, new
        {
            message = result.Messages.FirstOrDefault() ?? "Semester added.",
            Name = name,
            AcademicYear = academicYear
        });
    }

    [Authorize(Roles = AppRoles.SystemAdmin)]
    [HttpPost]
    public async Task<IActionResult> CreateCourseOffering(
        [FromBody] CreateCourseOfferingRequest request,
        CancellationToken cancellationToken)
    {
        var result = await sqlExecutor.ExecuteWithResultAsync(
            "dbo.CreateCourseOffering",
            [
                new SqlParameter("@CourseCode", request.CourseCode.Trim()),
                new SqlParameter("@SemesterID", request.SemesterID),
                new SqlParameter("@SectionID", request.SectionID.Trim()),
                new SqlParameter("@DeliveryMode", request.DeliveryMode.Trim()),
                new SqlParameter("@EnrolledCount", request.EnrolledCount),
                new SqlParameter("@InstructorID", request.InstructorID)
            ],
            CommandType.StoredProcedure,
            cancellationToken);

        if (result.ErrorMessage is not null)
        {
            return BadRequest(new ApiErrorResponse(
                "Course offering not created.",
                result.ErrorMessage,
                "Choose an existing course, semester, and active instructor, then use a new section and valid delivery mode."));
        }

        return Created(string.Empty, new
        {
            message = result.Messages.FirstOrDefault() ?? "Course offering created.",
            request.CourseCode,
            request.SemesterID,
            request.SectionID
        });
    }

    [Authorize(Roles = AppRoles.SystemAdmin)]
    [HttpPost("teaching-assistant")]
    public async Task<IActionResult> AssignTeachingAssistant(
        [FromBody] AssignTeachingAssistantRequest request,
        CancellationToken cancellationToken)
    {
        var result = await sqlExecutor.ExecuteWithResultAsync(
            "dbo.AssignTAToOffering",
            [
                new SqlParameter("@CourseCode", request.CourseCode.Trim()),
                new SqlParameter("@SemesterID", request.SemesterID),
                new SqlParameter("@SectionID", request.SectionID.Trim()),
                new SqlParameter("@TAID", request.TAID)
            ],
            CommandType.StoredProcedure,
            cancellationToken);

        if (result.ErrorMessage is not null)
        {
            return BadRequest(new ApiErrorResponse(
                "Teaching Assistant not assigned.",
                result.ErrorMessage,
                "Choose an active Teaching Assistant and an existing course-offering section."));
        }

        return Ok(new { message = result.Messages.FirstOrDefault() ?? "Teaching Assistant assigned." });
    }

    [Authorize(Roles = AppRoles.SystemAdmin)]
    [HttpGet]
    public async Task<IActionResult> ListOfferings(
        [FromQuery] int? semesterId,
        CancellationToken cancellationToken)
    {
        var rows = await sqlExecutor.QueryAsync(
            """
            SELECT co.CourseCode, c.Title AS CourseTitle, co.SemesterID,
                   s.Name + ' ' + s.AcademicYear AS Semester,
                   co.SectionID, co.DeliveryMode, co.EnrolledCount, co.Status,
                   co.InstructorID, m.FullName AS InstructorName
            FROM dbo.Course_Offering co
            JOIN dbo.Course c ON c.CourseCode = co.CourseCode
            JOIN dbo.Semester s ON s.SemesterID = co.SemesterID
            JOIN dbo.Academic_Member m ON m.MemberID = co.InstructorID
            WHERE (@SemesterID IS NULL OR co.SemesterID = @SemesterID)
            ORDER BY s.StartDate DESC, co.CourseCode, co.SectionID
            """,
            [new SqlParameter("@SemesterID", (object?)semesterId ?? DBNull.Value)],
            cancellationToken: cancellationToken);
        return Ok(rows);
    }

    [Authorize(Roles = AppRoles.AcademicInstructor)]
    [HttpGet("mine/instructor")]
    public async Task<IActionResult> GetMyInstructorOfferings(
        [FromQuery] int semesterId,
        CancellationToken cancellationToken)
    {
        if (!TryGetCurrentMemberId(out var memberId))
        {
            return Unauthorized();
        }

        var rows = await sqlExecutor.QueryAsync(
            "SELECT * FROM dbo.ViewMyCourseOfferings(@InstructorID, @SemesterID)",
            [
                new SqlParameter("@InstructorID", memberId),
                new SqlParameter("@SemesterID", semesterId)
            ],
            cancellationToken: cancellationToken);
        return Ok(rows);
    }

    [Authorize(Roles = AppRoles.TeachingAssistant)]
    [HttpGet("mine/teaching-assistant")]
    public async Task<IActionResult> GetMyTeachingAssistantOfferings(
        [FromQuery] int? semesterId,
        CancellationToken cancellationToken)
    {
        if (!TryGetCurrentMemberId(out var memberId))
        {
            return Unauthorized();
        }

        var rows = await sqlExecutor.QueryAsync(
            """
            SELECT so.CourseCode, so.CourseTitle, so.Semester, so.SectionID, so.InstructorName
            FROM dbo.ViewSupportedOfferings(@TAID) AS so
            WHERE (@SemesterID IS NULL OR so.Semester = (
                SELECT s.Name + ' ' + s.AcademicYear
                FROM dbo.Semester AS s
                WHERE s.SemesterID = @SemesterID
            ))
            ORDER BY so.CourseCode, so.SectionID
            """,
            [
                new SqlParameter("@TAID", memberId),
                new SqlParameter("@SemesterID", (object?)semesterId ?? DBNull.Value)
            ],
            cancellationToken: cancellationToken);
        return Ok(rows);
    }

    [Authorize(Roles = AppRoles.AcademicInstructor)]
    [HttpGet("instructors/{instructorId:int}/unmet-assessments")]
    public async Task<IActionResult> GetUnmetAssessments(int instructorId, CancellationToken cancellationToken)
    {
        if (!TryGetCurrentMemberId(out var memberId))
        {
            return Unauthorized();
        }

        if (memberId != instructorId)
        {
            return StatusCode(StatusCodes.Status403Forbidden, new ApiErrorResponse(
                "Access denied.",
                "You can only view unmet assessments for your own offerings.",
                "Request your own unmet assessments from the Learning Outcomes page."));
        }

        var rows = await sqlExecutor.QueryAsync(
            "SELECT * FROM dbo.ViewUnmetAssessments(@InstructorID)",
            [new SqlParameter("@InstructorID", instructorId)],
            cancellationToken: cancellationToken);
        return Ok(rows);
    }

    [Authorize(Roles = $"{AppRoles.CurriculumReviewer},{AppRoles.SystemAdmin}")]
    [HttpGet("accreditation/upcoming")]
    public async Task<IActionResult> GetUpcomingAccreditations(
        [FromQuery] int daysAhead = 90,
        CancellationToken cancellationToken = default)
    {
        var rows = await sqlExecutor.QueryAsync(
            "SELECT * FROM dbo.GetUpcomingAccreditations(@DaysAhead)",
            [new SqlParameter("@DaysAhead", daysAhead)],
            cancellationToken: cancellationToken);
        return Ok(rows);
    }

    [Authorize(Roles = $"{AppRoles.CurriculumReviewer},{AppRoles.SystemAdmin}")]
    [HttpGet("accreditation/overview")]
    public async Task<IActionResult> GetAccreditationOverview(CancellationToken cancellationToken)
    {
        var rows = await sqlExecutor.QueryAsync(
            "SELECT * FROM dbo.GetAccreditationOverview()",
            cancellationToken: cancellationToken);
        return Ok(rows);
    }

    private bool TryGetCurrentMemberId(out int memberId) =>
        int.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out memberId);
}
