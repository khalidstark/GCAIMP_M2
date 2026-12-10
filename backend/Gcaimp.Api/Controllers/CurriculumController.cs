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
public sealed class CurriculumController(ISqlExecutor sqlExecutor) : ControllerBase
{
    [HttpGet("programs")]
    public async Task<IActionResult> GetPrograms(CancellationToken cancellationToken)
    {
        var rows = await sqlExecutor.QueryAsync(
            "SELECT ProgramID, Name, DegreeLevel, TotalCreditHours, StandardDuration, Description, FacultyID FROM dbo.Program ORDER BY ProgramID",
            cancellationToken: cancellationToken);
        return Ok(rows);
    }

    [HttpPost("programs")]
    public async Task<IActionResult> AddProgram(
        [FromBody] AddProgramRequest request,
        CancellationToken cancellationToken)
    {
        await sqlExecutor.ExecuteAsync(
            "dbo.AddProgram",
            [
                new SqlParameter("@Name", request.Name),
                new SqlParameter("@DegreeLevel", (object?)request.DegreeLevel ?? DBNull.Value),
                new SqlParameter("@TotalCreditHours", (object?)request.TotalCreditHours ?? DBNull.Value),
                new SqlParameter("@StandardDuration", (object?)request.StandardDuration ?? DBNull.Value),
                new SqlParameter("@Description", (object?)request.Description ?? DBNull.Value),
                new SqlParameter("@FacultyID", request.FacultyID)
            ],
            CommandType.StoredProcedure,
            cancellationToken);

        return Created(string.Empty, new { request.Name, request.FacultyID });
    }

    [HttpGet("programs/{programId:int}/map")]
    public async Task<IActionResult> GetProgramMap(int programId, CancellationToken cancellationToken)
    {
        var rows = await sqlExecutor.QueryAsync(
            "SELECT * FROM dbo.ViewProgramCurriculumMap(@ProgramID)",
            [new SqlParameter("@ProgramID", programId)],
            cancellationToken: cancellationToken);
        return Ok(rows);
    }

    [HttpGet("programs/{programId:int}/plo-coverage")]
    public async Task<IActionResult> GetPloCoverage(int programId, CancellationToken cancellationToken)
    {
        var rows = await sqlExecutor.QueryAsync(
            "SELECT * FROM dbo.GetPLOCoverageSummary(@ProgramID)",
            [new SqlParameter("@ProgramID", programId)],
            cancellationToken: cancellationToken);
        return Ok(rows);
    }

    [HttpGet("programs/{programId:int}/pending-proposals")]
    public async Task<IActionResult> GetPendingProposals(int programId, CancellationToken cancellationToken)
    {
        var rows = await sqlExecutor.QueryAsync(
            "SELECT * FROM dbo.ViewPendingProposals(@ProgramID)",
            [new SqlParameter("@ProgramID", programId)],
            cancellationToken: cancellationToken);
        return Ok(rows);
    }

    [HttpGet("courses")]
    public async Task<IActionResult> GetCourses(CancellationToken cancellationToken)
    {
        var rows = await sqlExecutor.QueryAsync(
            "SELECT CourseCode, Title, Description, CreditHours, Level FROM dbo.Course ORDER BY CourseCode",
            cancellationToken: cancellationToken);
        return Ok(rows);
    }

    [HttpPost("courses")]
    public async Task<IActionResult> AddCourse(
        [FromBody] AddCourseRequest request,
        CancellationToken cancellationToken)
    {
        await sqlExecutor.ExecuteAsync(
            "dbo.AddCourse",
            [
                new SqlParameter("@CourseCode", request.CourseCode),
                new SqlParameter("@Title", request.Title),
                new SqlParameter("@Description", (object?)request.Description ?? DBNull.Value),
                new SqlParameter("@CreditHours", request.CreditHours),
                new SqlParameter("@Level", (object?)request.Level ?? DBNull.Value),
                new SqlParameter("@CourseType", request.CourseType),
                new SqlParameter("@DefaultStudySemester", (object?)request.DefaultStudySemester ?? DBNull.Value),
                new SqlParameter("@RequiredForProgram", (object?)request.RequiredForProgram ?? DBNull.Value),
                new SqlParameter("@ElectivePool", (object?)request.ElectivePool ?? DBNull.Value),
                new SqlParameter("@MinSelectionRule", (object?)request.MinSelectionRule ?? DBNull.Value)
            ],
            CommandType.StoredProcedure,
            cancellationToken);

        return Created(string.Empty, new { request.CourseCode, request.Title });
    }

    [HttpGet("courses/{courseCode}/ilos")]
    public async Task<IActionResult> GetCourseIlos(string courseCode, CancellationToken cancellationToken)
    {
        var rows = await sqlExecutor.QueryAsync(
            "SELECT * FROM dbo.ViewCourseILOs(@CourseCode)",
            [new SqlParameter("@CourseCode", courseCode)],
            cancellationToken: cancellationToken);
        return Ok(rows);
    }
}
