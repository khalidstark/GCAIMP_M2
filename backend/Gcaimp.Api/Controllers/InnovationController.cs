using Gcaimp.Api.Data;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.SqlClient;

namespace Gcaimp.Api.Controllers;

[Authorize]
[ApiController]
[Route("api/[controller]")]
public sealed class InnovationController(ISqlExecutor sqlExecutor) : ControllerBase
{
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

    [HttpGet("tools")]
    public async Task<IActionResult> GetTools(CancellationToken cancellationToken)
    {
        var rows = await sqlExecutor.QueryAsync(
            "SELECT ToolID, Name, Description, Category, Status FROM dbo.Tool ORDER BY ToolID",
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
}
