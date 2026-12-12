using System.Data;
using System.Security.Claims;
using System.Text.RegularExpressions;
using Gcaimp.Api.Auth;
using Gcaimp.Api.Data;
using Gcaimp.Api.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.SqlClient;

namespace Gcaimp.Api.Controllers;

/// <summary>
/// Component 4: Innovation Initiatives & Training.
/// </summary>
[Authorize]
[ApiController]
[Route("api/[controller]")]
public sealed partial class InnovationController(ISqlExecutor sqlExecutor) : ControllerBase
{
    // ---------------------------------------------------------------------------------------------
    // Instructor: course offerings, my initiatives, register an initiative (spec: Initiatives a, e)
    // ---------------------------------------------------------------------------------------------

    /// <summary>The offerings the signed-in instructor teaches in one semester, to pick from when registering.</summary>
    [Authorize(Roles = AppRoles.AcademicInstructor)]
    [HttpGet("offerings/mine")]
    public async Task<IActionResult> GetMyOfferings(
        [FromQuery] int semesterId,
        CancellationToken cancellationToken)
    {
        if (!TryGetCurrentMemberId(out var memberId))
        {
            return Unauthorized();
        }

        if (semesterId <= 0)
        {
            return BadRequest(new ApiErrorResponse(
                "Offerings not loaded.",
                "No semester was chosen.",
                "Choose a semester from the list."));
        }

        var rows = await sqlExecutor.QueryAsync(
            "SELECT * FROM dbo.ViewMyCourseOfferings(@InstructorID, @SemesterID) ORDER BY CourseCode, SectionID",
            [
                new SqlParameter("@InstructorID", memberId),
                new SqlParameter("@SemesterID", semesterId)
            ],
            cancellationToken: cancellationToken);

        return Ok(rows);
    }

    /// <summary>
    /// The initiatives the signed-in instructor submitted or is a member of, with their completion.
    /// ViewMyInitiatives returns one row per role, so a submitter who is also the "Lead" appears
    /// twice; the CTE merges those rows into one and joins their roles ("Submitter, Lead").
    /// </summary>
    [Authorize(Roles = AppRoles.AcademicInstructor)]
    [HttpGet("initiatives/mine")]
    public async Task<IActionResult> GetMyInitiatives(CancellationToken cancellationToken)
    {
        if (!TryGetCurrentMemberId(out var memberId))
        {
            return Unauthorized();
        }

        var rows = await sqlExecutor.QueryAsync(
            """
            WITH mine AS (
                SELECT InitiativeID, STRING_AGG(MyRole, ', ') AS MyRoles
                FROM dbo.ViewMyInitiatives(@MemberID)
                GROUP BY InitiativeID
            )
            SELECT i.InitiativeID,
                   i.Title,
                   i.Status,
                   i.RegistrationDate,
                   i.ImplementationDeadline,
                   i.CourseCode,
                   c.Title AS CourseTitle,
                   i.SectionID,
                   s.Name + ' ' + s.AcademicYear AS Semester,
                   mine.MyRoles,
                   dbo.CalculateInitiativeCompletion(i.InitiativeID) AS CompletionPct
            FROM mine
            JOIN dbo.Innovation_Initiative i ON i.InitiativeID = mine.InitiativeID
            JOIN dbo.Course c ON c.CourseCode = i.CourseCode
            JOIN dbo.Semester s ON s.SemesterID = i.SemesterID
            ORDER BY i.RegistrationDate DESC, i.InitiativeID DESC
            """,
            [new SqlParameter("@MemberID", memberId)],
            cancellationToken: cancellationToken);

        return Ok(rows);
    }

    /// <summary>Registers a new initiative (status Draft) for one of the instructor's own course offerings.</summary>
    [Authorize(Roles = AppRoles.AcademicInstructor)]
    [HttpPost("initiatives")]
    public async Task<IActionResult> RegisterInitiative(
        [FromBody] RegisterInitiativeRequest request,
        CancellationToken cancellationToken)
    {
        if (!TryGetCurrentMemberId(out var memberId))
        {
            return Unauthorized();
        }

        var courseCode = request.CourseCode.Trim();
        var sectionId = request.SectionID.Trim();

        // The stored procedure checks that the offering exists, but not who teaches it.
        var offeringRows = await sqlExecutor.QueryAsync(
            """
            SELECT InstructorID
            FROM dbo.Course_Offering
            WHERE CourseCode = @CourseCode AND SemesterID = @SemesterID AND SectionID = @SectionID
            """,
            [
                new SqlParameter("@CourseCode", courseCode),
                new SqlParameter("@SemesterID", request.SemesterID),
                new SqlParameter("@SectionID", sectionId)
            ],
            cancellationToken: cancellationToken);

        if (offeringRows.Count == 0)
        {
            return BadRequest(new ApiErrorResponse(
                "Initiative not registered.",
                $"There is no offering of {courseCode}, section {sectionId}, in the chosen semester.",
                "Choose the semester first, then pick one of your offerings from the list."));
        }

        if (Convert.ToInt32(offeringRows[0]["InstructorID"]) != memberId)
        {
            return StatusCode(StatusCodes.Status403Forbidden, new ApiErrorResponse(
                "Initiative not registered.",
                $"You do not teach {courseCode}, section {sectionId}, in this semester.",
                "Register initiatives only for course offerings you teach."));
        }

        // The initiative belongs to the submitter's own faculty.
        var facultyId = await sqlExecutor.ExecuteScalarAsync<int?>(
            "SELECT FacultyID FROM dbo.Academic_Member WHERE MemberID = @MemberID",
            [new SqlParameter("@MemberID", memberId)],
            CommandType.Text,
            cancellationToken);

        if (facultyId is null)
        {
            return BadRequest(new ApiErrorResponse(
                "Initiative not registered.",
                "Your account is not linked to a faculty, so no dean could approve the initiative.",
                "Ask a System Admin to set your faculty, then try again."));
        }

        SqlExecutionResult result;
        try
        {
            result = await sqlExecutor.ExecuteWithResultAsync(
                "dbo.RegisterInnovationInitiative",
                [
                    new SqlParameter("@SubmitterID", memberId),
                    new SqlParameter("@FacultyID", facultyId.Value),
                    new SqlParameter("@Title", request.Title.Trim()),
                    new SqlParameter("@Description", ToDbNull(request.Description)),
                    new SqlParameter("@Motivation", ToDbNull(request.Motivation)),
                    new SqlParameter("@CourseCode", courseCode),
                    new SqlParameter("@SemesterID", request.SemesterID),
                    new SqlParameter("@SectionID", sectionId),
                    new SqlParameter("@TargetStartSemesterID", request.TargetStartSemesterID),
                    new SqlParameter("@ImplementationDeadline", SqlDbType.Date) { Value = ToDbDate(request.ImplementationDeadline) },
                    new SqlParameter("@AssessmentID", (object?)request.AssessmentID ?? DBNull.Value)
                ],
                CommandType.StoredProcedure,
                cancellationToken);
        }
        catch (SqlException ex)
        {
            return BadRequest(new ApiErrorResponse(
                "Initiative not registered.",
                ex.Message,
                "Check the values you entered and try again."));
        }

        if (result.ErrorMessage is not null)
        {
            return BadRequest(new ApiErrorResponse(
                "Initiative not registered.",
                result.ErrorMessage,
                "Fix the field named in the reason and submit again."));
        }

        // The procedure reports the new ID only in its message: "... New InitiativeID = 7".
        var message = result.Messages.LastOrDefault() ?? "Initiative registered as Draft.";
        var match = NewInitiativeIdPattern().Match(message);
        int? initiativeId = match.Success ? int.Parse(match.Groups[1].Value) : null;

        return Created(
            initiativeId is null ? string.Empty : $"/api/innovation/initiatives/{initiativeId}",
            new { initiativeId, message });
    }

    // ---------------------------------------------------------------------------------------------
    // Tools (used by the Training tab)
    // ---------------------------------------------------------------------------------------------

    [HttpGet("tools")]
    public async Task<IActionResult> GetTools(CancellationToken cancellationToken)
    {
        var rows = await sqlExecutor.QueryAsync(
            "SELECT ToolID, Name, Description, Category, Status FROM dbo.Tool ORDER BY ToolID",
            cancellationToken: cancellationToken);
        return Ok(rows);
    }

    // ---------------------------------------------------------------------------------------------
    // Older read-only endpoints. They show data owned by other components and are reviewed in step 9.
    // ---------------------------------------------------------------------------------------------

    [HttpGet("university-dashboard")]
    public async Task<IActionResult> GetUniversityDashboard(
        [FromQuery] int semesterId = 1,
        CancellationToken cancellationToken = default)
    {
        var rows = await sqlExecutor.QueryAsync(
            "SELECT * FROM dbo.GetUniversityDashboard(@SemesterID)",
            [new SqlParameter("@SemesterID", semesterId)],
            cancellationToken: cancellationToken);
        return Ok(rows);
    }

    [HttpGet("stats-by-type")]
    public async Task<IActionResult> GetStatsByType(CancellationToken cancellationToken)
    {
        var rows = await sqlExecutor.QueryAsync(
            "SELECT * FROM dbo.GetInitiativeStatsByType()",
            cancellationToken: cancellationToken);
        return Ok(rows);
    }

    [HttpGet("escalated")]
    public async Task<IActionResult> GetEscalatedItems(CancellationToken cancellationToken)
    {
        var rows = await sqlExecutor.QueryAsync(
            "SELECT * FROM dbo.ViewEscalatedItems()",
            cancellationToken: cancellationToken);
        return Ok(rows);
    }

    [HttpGet("tools/adoption-report")]
    public async Task<IActionResult> GetToolAdoptionReport(CancellationToken cancellationToken)
    {
        var rows = await sqlExecutor.QueryAsync(
            "SELECT * FROM dbo.GetToolAdoptionReport()",
            cancellationToken: cancellationToken);
        return Ok(rows);
    }

    // ---------------------------------------------------------------------------------------------
    // Helpers
    // ---------------------------------------------------------------------------------------------

    [GeneratedRegex(@"InitiativeID\s*=\s*(\d+)")]
    private static partial Regex NewInitiativeIdPattern();

    private bool TryGetCurrentMemberId(out int memberId) =>
        int.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out memberId);

    private static object ToDbNull(string? value) =>
        string.IsNullOrWhiteSpace(value) ? DBNull.Value : value.Trim();

    private static object ToDbDate(DateOnly? value) =>
        value is null ? DBNull.Value : value.Value.ToDateTime(TimeOnly.MinValue);
}
