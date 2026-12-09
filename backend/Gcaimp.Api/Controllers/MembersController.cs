using System.Data;
using Gcaimp.Api.Data;
using Gcaimp.Api.Models;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.SqlClient;

namespace Gcaimp.Api.Controllers;

[ApiController]
[Route("api/[controller]")]
public sealed class MembersController(ISqlExecutor sqlExecutor) : ControllerBase
{
    [HttpGet("{memberId:int}")]
    public async Task<IActionResult> GetMemberInfo(int memberId, CancellationToken cancellationToken)
    {
        var rows = await sqlExecutor.QueryAsync(
            "SELECT * FROM dbo.ViewMemberInfo(@MemberID)",
            [new SqlParameter("@MemberID", memberId)],
            cancellationToken: cancellationToken);
        return Ok(rows);
    }

    [HttpGet("faculty-stats")]
    public async Task<IActionResult> GetFacultyStats(CancellationToken cancellationToken)
    {
        var rows = await sqlExecutor.QueryAsync(
            "SELECT * FROM dbo.GetFacultyMemberStats()",
            cancellationToken: cancellationToken);
        return Ok(rows);
    }

    [HttpGet("{memberId:int}/notifications")]
    public async Task<IActionResult> GetNotifications(
        int memberId,
        [FromQuery] bool unreadOnly = false,
        CancellationToken cancellationToken = default)
    {
        var rows = await sqlExecutor.QueryAsync(
            "SELECT * FROM dbo.ViewMyNotifications(@MemberID, @UnreadOnly)",
            [
                new SqlParameter("@MemberID", memberId),
                new SqlParameter("@UnreadOnly", unreadOnly)
            ],
            cancellationToken: cancellationToken);
        return Ok(rows);
    }

    [HttpGet("{memberId:int}/notifications/unread-count")]
    public async Task<IActionResult> GetUnreadNotificationCount(int memberId, CancellationToken cancellationToken)
    {
        var count = await sqlExecutor.ExecuteScalarAsync<int>(
            "SELECT dbo.GetUnreadNotificationCount(@MemberID)",
            [new SqlParameter("@MemberID", memberId)],
            cancellationToken: cancellationToken);
        return Ok(new { memberId, unreadCount = count });
    }

    [HttpPost]
    public async Task<IActionResult> AddMember(
        [FromBody] AddAcademicMemberRequest request,
        CancellationToken cancellationToken)
    {
        await sqlExecutor.ExecuteAsync(
            "dbo.AddAcademicMember",
            [
                new SqlParameter("@FullName", request.FullName),
                new SqlParameter("@UniversityIDNo", request.UniversityIDNo),
                new SqlParameter("@Email", request.Email),
                new SqlParameter("@Phone", (object?)request.Phone ?? DBNull.Value),
                new SqlParameter("@AcademicRank", (object?)request.AcademicRank ?? DBNull.Value),
                new SqlParameter("@EmploymentStatus", (object?)request.EmploymentStatus ?? DBNull.Value),
                new SqlParameter("@AccountStatus", request.AccountStatus),
                new SqlParameter("@FacultyID", request.FacultyID)
            ],
            CommandType.StoredProcedure,
            cancellationToken);

        return Created(string.Empty, new { request.UniversityIDNo, request.FullName });
    }
}
