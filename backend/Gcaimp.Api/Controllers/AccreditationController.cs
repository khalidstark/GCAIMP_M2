using System.Data;
using Gcaimp.Api.Auth;
using Gcaimp.Api.Data;
using Gcaimp.Api.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.SqlClient;

namespace Gcaimp.Api.Controllers;

[Authorize(Roles = AppRoles.CurriculumReviewer)]
[ApiController]
[Route("api/[controller]")]
public sealed class AccreditationController(ISqlExecutor sqlExecutor) : ControllerBase
{
    private static readonly string[] Statuses = ["Open", "In Progress", "Submitted", "Closed"];

    [HttpGet("programs")]
    public async Task<IActionResult> GetPrograms(CancellationToken cancellationToken)
    {
        var rows = await sqlExecutor.QueryAsync(
            """
            SELECT p.ProgramID, p.Name, p.DegreeLevel, f.Name AS FacultyName
            FROM dbo.Program p
            JOIN dbo.Faculty f ON f.FacultyID = p.FacultyID
            ORDER BY f.Name, p.Name
            """,
            cancellationToken: cancellationToken);

        return Ok(rows);
    }

    [HttpGet("overview")]
    public async Task<IActionResult> GetOverview(CancellationToken cancellationToken)
    {
        var rows = await sqlExecutor.QueryAsync(
            "SELECT * FROM dbo.GetAccreditationOverview() ORDER BY FacultyName, ProgramName",
            cancellationToken: cancellationToken);

        return Ok(rows);
    }

    [HttpGet("reviews")]
    public async Task<IActionResult> GetReviews(CancellationToken cancellationToken)
    {
        var rows = await sqlExecutor.QueryAsync(
            """
            SELECT ar.ReviewID, ar.ProgramID, p.Name AS ProgramName, ar.AccreditingBody,
                   ar.ReviewType, ar.ReviewCycle, ar.Status, ar.Decision,
                   ar.SubmissionDate, ar.NextReviewDue
            FROM dbo.Accreditation_Review ar
            JOIN dbo.Program p ON p.ProgramID = ar.ProgramID
            ORDER BY ar.ReviewID DESC
            """,
            cancellationToken: cancellationToken);

        return Ok(rows);
    }

    [HttpPost("reviews")]
    public async Task<IActionResult> OpenReview(
        [FromBody] OpenAccreditationReviewRequest request,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(request.AccreditingBody))
        {
            return BadRequest(new ApiErrorResponse(
                "Review not opened.",
                "The accrediting body is missing.",
                "Type the name of the accrediting body (for example ABET or NAQAAE)."));
        }

        if (request.NextReviewDue is not null && request.NextReviewDue < DateOnly.FromDateTime(DateTime.Today))
        {
            return BadRequest(new ApiErrorResponse(
                "Review not opened.",
                "The next review due date is in the past.",
                "Pick a due date from today onwards, or leave it empty."));
        }

        var result = await sqlExecutor.ExecuteWithResultAsync(
            "dbo.CreateAccreditationReview",
            [
                new SqlParameter("@ProgramID", request.ProgramID),
                new SqlParameter("@AccreditingBody", request.AccreditingBody!.Trim()),
                new SqlParameter("@ReviewType", DbValue(request.ReviewType)),
                new SqlParameter("@ReviewCycle", DbValue(request.ReviewCycle)),
                new SqlParameter("@NextReviewDue", SqlDbType.Date) { Value = DbDate(request.NextReviewDue) }
            ],
            CommandType.StoredProcedure,
            cancellationToken);

        if (result.ErrorMessage is not null)
        {
            return BadRequest(new ApiErrorResponse(
                "Review not opened.",
                result.ErrorMessage,
                "Choose a program from the list and fill in the accrediting body."));
        }

        return Ok(new { message = LastMessage(result, "Accreditation review opened.") });
    }

    [HttpPut("reviews/{reviewId:int}")]
    public async Task<IActionResult> UpdateReview(
        int reviewId,
        [FromBody] UpdateAccreditationReviewRequest request,
        CancellationToken cancellationToken)
    {
        if (!Statuses.Contains(request.Status))
        {
            return BadRequest(new ApiErrorResponse(
                "Review not updated.",
                $"'{request.Status}' is not a valid status.",
                "Choose Open, In Progress, Submitted or Closed."));
        }

        var result = await sqlExecutor.ExecuteWithResultAsync(
            "dbo.UpdateAccreditationStatus",
            [
                new SqlParameter("@ReviewID", reviewId),
                new SqlParameter("@Status", request.Status),
                new SqlParameter("@Decision", DbValue(request.Decision)),
                new SqlParameter("@SubmissionDate", SqlDbType.Date) { Value = DbDate(request.SubmissionDate) }
            ],
            CommandType.StoredProcedure,
            cancellationToken);

        if (result.ErrorMessage is not null)
        {
            return BadRequest(new ApiErrorResponse(
                "Review not updated.",
                result.ErrorMessage,
                "Refresh the list and pick an existing review."));
        }

        return Ok(new { message = LastMessage(result, "Accreditation review updated.") });
    }

    private static object DbValue(string? value) =>
        string.IsNullOrWhiteSpace(value) ? DBNull.Value : value.Trim();

    private static object DbDate(DateOnly? value) =>
        value is null ? DBNull.Value : value.Value.ToDateTime(TimeOnly.MinValue);

    private static string LastMessage(SqlExecutionResult result, string fallback) =>
        result.Messages.Count > 0 ? result.Messages[^1] : fallback;
}
