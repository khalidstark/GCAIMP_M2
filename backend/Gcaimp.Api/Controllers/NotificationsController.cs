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
public sealed class NotificationsController(ISqlExecutor sqlExecutor) : ControllerBase
{
    private static readonly string[] Urgencies = ["Low", "Medium", "High"];

    private static readonly string[] BroadcastRoles =
    [
        AppRoles.AcademicInstructor,
        AppRoles.TeachingAssistant,
        AppRoles.Dean,
        AppRoles.UniversityManagement,
        AppRoles.CurriculumReviewer
    ];

    [HttpGet]
    public async Task<IActionResult> GetMyNotifications(
        [FromQuery] bool unreadOnly = false,
        CancellationToken cancellationToken = default)
    {
        var memberId = CurrentMemberId();

        var rows = await sqlExecutor.QueryAsync(
            "SELECT * FROM dbo.ViewMyNotifications(@MemberID, @UnreadOnly) ORDER BY CreatedAt DESC, NotificationID DESC",
            [
                new SqlParameter("@MemberID", memberId),
                new SqlParameter("@UnreadOnly", unreadOnly)
            ],
            cancellationToken: cancellationToken);

        return Ok(rows);
    }

    [HttpGet("unread-count")]
    public async Task<IActionResult> GetUnreadCount(CancellationToken cancellationToken)
    {
        var memberId = CurrentMemberId();

        var count = await sqlExecutor.ExecuteScalarAsync<int?>(
            "SELECT dbo.GetUnreadNotificationCount(@MemberID)",
            [new SqlParameter("@MemberID", memberId)],
            cancellationToken: cancellationToken);

        return Ok(new { unreadCount = count ?? 0 });
    }

    [HttpPost("{notificationId:int}/read")]
    public async Task<IActionResult> MarkAsRead(int notificationId, CancellationToken cancellationToken)
    {
        var memberId = CurrentMemberId();

        var result = await sqlExecutor.ExecuteWithResultAsync(
            "dbo.MarkNotificationRead",
            [
                new SqlParameter("@NotificationID", notificationId),
                new SqlParameter("@MemberID", memberId)
            ],
            CommandType.StoredProcedure,
            cancellationToken);

        if (result.ErrorMessage is not null)
        {
            return BadRequest(new ApiErrorResponse(
                "Could not mark the notification as read.",
                result.ErrorMessage,
                "Refresh your notifications and pick one that is still unread."));
        }

        return Ok(new { message = LastMessage(result, "Notification marked as read.") });
    }

    [Authorize(Roles = AppRoles.UniversityManagement)]
    [HttpPost("broadcast")]
    public async Task<IActionResult> Broadcast(
        [FromBody] BroadcastRequest request,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(request.MessageContent))
        {
            return BadRequest(new ApiErrorResponse(
                "Announcement not sent.",
                "The message is empty.",
                "Write the announcement text, then send it again."));
        }

        if (!Urgencies.Contains(request.Urgency))
        {
            return BadRequest(new ApiErrorResponse(
                "Announcement not sent.",
                $"'{request.Urgency}' is not a valid urgency.",
                "Choose Low, Medium or High."));
        }

        if (!BroadcastRoles.Contains(request.TargetRole))
        {
            return BadRequest(new ApiErrorResponse(
                "Announcement not sent.",
                $"'{request.TargetRole}' is not a role you can broadcast to.",
                "Pick one of the roles in the list."));
        }

        var result = await sqlExecutor.ExecuteWithResultAsync(
            "dbo.BroadcastNotification",
            [
                new SqlParameter("@MessageContent", request.MessageContent!.Trim()),
                new SqlParameter("@Urgency", request.Urgency),
                new SqlParameter("@Category", string.IsNullOrWhiteSpace(request.Category) ? "Announcement" : request.Category.Trim()),
                new SqlParameter("@TargetRole", request.TargetRole)
            ],
            CommandType.StoredProcedure,
            cancellationToken);

        if (result.ErrorMessage is not null)
        {
            return BadRequest(new ApiErrorResponse(
                "Announcement not sent.",
                result.ErrorMessage,
                "Check the role has members, fix the field mentioned above, and send again."));
        }

        return Ok(new { message = LastMessage(result, "Announcement sent.") });
    }

    private int CurrentMemberId() => int.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);

    private static string LastMessage(SqlExecutionResult result, string fallback) =>
        result.Messages.Count > 0 ? result.Messages[^1] : fallback;
}
