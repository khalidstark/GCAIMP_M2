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
public sealed class DashboardsController(ISqlExecutor sqlExecutor) : ControllerBase
{
    [HttpGet("semesters")]
    public async Task<IActionResult> GetSemesters(CancellationToken cancellationToken)
    {
        var rows = await sqlExecutor.QueryAsync(
            """
            SELECT SemesterID, Name + ' ' + AcademicYear AS Label, StartDate, EndDate,
                   CASE WHEN CAST(GETDATE() AS DATE) BETWEEN StartDate AND EndDate THEN 1 ELSE 0 END AS IsCurrent
            FROM dbo.Semester
            ORDER BY StartDate DESC
            """,
            cancellationToken: cancellationToken);

        return Ok(rows);
    }

    [Authorize(Roles = AppRoles.Dean)]
    [HttpGet("faculty")]
    public async Task<IActionResult> GetFacultyDashboard(
        [FromQuery] int semesterId,
        CancellationToken cancellationToken)
    {
        var deanId = int.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);

        var facultyId = await sqlExecutor.ExecuteScalarAsync<int?>(
            "SELECT FacultyID FROM dbo.Faculty WHERE DeanID = @DeanID",
            [new SqlParameter("@DeanID", deanId)],
            CommandType.Text,
            cancellationToken);

        if (facultyId is null)
        {
            return NotFound(new ApiErrorResponse(
                "No faculty dashboard.",
                "You are a Dean but no faculty lists you as its dean.",
                "Ask a System Admin to set you as the dean of your faculty."));
        }

        var rows = await sqlExecutor.QueryAsync(
            "SELECT * FROM dbo.GetFacultyDashboard(@FacultyID, @SemesterID)",
            [
                new SqlParameter("@FacultyID", facultyId.Value),
                new SqlParameter("@SemesterID", semesterId)
            ],
            cancellationToken: cancellationToken);

        if (rows.Count == 0)
        {
            return NotFound(new ApiErrorResponse(
                "No faculty dashboard.",
                $"Semester {semesterId} does not exist.",
                "Pick a semester from the list."));
        }

        return Ok(rows[0]);
    }

    [Authorize(Roles = AppRoles.UniversityManagement)]
    [HttpGet("university")]
    public async Task<IActionResult> GetUniversityDashboard(
        [FromQuery] int semesterId,
        CancellationToken cancellationToken)
    {
        var rows = await sqlExecutor.QueryAsync(
            "SELECT * FROM dbo.GetUniversityDashboard(@SemesterID) ORDER BY Faculty",
            [new SqlParameter("@SemesterID", semesterId)],
            cancellationToken: cancellationToken);

        if (rows.Count == 0)
        {
            return NotFound(new ApiErrorResponse(
                "No university dashboard.",
                $"Semester {semesterId} does not exist.",
                "Pick a semester from the list."));
        }

        return Ok(rows);
    }

    [Authorize(Roles = AppRoles.UniversityManagement)]
    [HttpGet("tool-adoption")]
    public async Task<IActionResult> GetToolAdoption(CancellationToken cancellationToken)
    {
        var rows = await sqlExecutor.QueryAsync(
            "SELECT * FROM dbo.GetToolAdoptionReport() ORDER BY NumberOfInitiatives DESC, NumberOfTrainedMembers DESC",
            cancellationToken: cancellationToken);

        return Ok(rows);
    }
}
