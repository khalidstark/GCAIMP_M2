using System.Data;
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

    [HttpPost("semesters")]
    public async Task<IActionResult> AddSemester(
        [FromBody] AddSemesterRequest request,
        CancellationToken cancellationToken)
    {
        await sqlExecutor.ExecuteAsync(
            "dbo.AddSemester",
            [
                new SqlParameter("@Name", request.Name),
                new SqlParameter("@AcademicYear", request.AcademicYear),
                new SqlParameter("@StartDate", request.StartDate.ToDateTime(TimeOnly.MinValue)),
                new SqlParameter("@EndDate", request.EndDate.ToDateTime(TimeOnly.MinValue))
            ],
            CommandType.StoredProcedure,
            cancellationToken);

        return Created(string.Empty, new { request.Name, request.AcademicYear });
    }

    [HttpGet("instructors/{instructorId:int}/unmet-assessments")]
    public async Task<IActionResult> GetUnmetAssessments(int instructorId, CancellationToken cancellationToken)
    {
        var rows = await sqlExecutor.QueryAsync(
            "SELECT * FROM dbo.ViewUnmetAssessments(@InstructorID)",
            [new SqlParameter("@InstructorID", instructorId)],
            cancellationToken: cancellationToken);
        return Ok(rows);
    }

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

    [HttpGet("accreditation/overview")]
    public async Task<IActionResult> GetAccreditationOverview(CancellationToken cancellationToken)
    {
        var rows = await sqlExecutor.QueryAsync(
            "SELECT * FROM dbo.GetAccreditationOverview()",
            cancellationToken: cancellationToken);
        return Ok(rows);
    }
}
