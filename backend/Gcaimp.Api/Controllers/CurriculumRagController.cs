using System.Data;
using System.Globalization;
using System.Net;
using System.Net.Http;
using System.Security.Claims;
using System.Text.Json;
using Gcaimp.Api.Auth;
using Gcaimp.Api.Data;
using Gcaimp.Api.Models;
using Gcaimp.Api.Rag.Clients;
using Gcaimp.Api.Rag.Evaluation;
using Gcaimp.Api.Rag.Ingestion;
using Gcaimp.Api.Rag.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.SqlClient;

namespace Gcaimp.Api.Controllers;

[Authorize]
[ApiController]
[Route("api/curriculum-rag")]
public sealed class CurriculumRagController(
    MaterialIngestionService ingestionService,
    CurriculumRagEvaluator evaluator,
    ISqlExecutor sqlExecutor,
    ILogger<CurriculumRagController> logger) : ControllerBase
{
    [Authorize(Roles = $"{AppRoles.AcademicInstructor},{AppRoles.CurriculumReviewer},{AppRoles.Dean},{AppRoles.SystemAdmin}")]
    [HttpGet("{courseCode}/materials")]
    public async Task<IActionResult> ListMaterials(string courseCode, CancellationToken cancellationToken)
    {
        var items = await ingestionService.ListMaterialsAsync(courseCode, cancellationToken);
        return Ok(items);
    }

    [Authorize(Roles = $"{AppRoles.AcademicInstructor},{AppRoles.CurriculumReviewer},{AppRoles.SystemAdmin}")]
    [HttpPost("{courseCode}/materials")]
    [RequestSizeLimit(55 * 1024 * 1024)]
    public async Task<IActionResult> UploadMaterial(
        string courseCode,
        IFormFile? file,
        [FromForm] string category,
        [FromForm] string? title,
        [FromForm] int? lectureNumber,
        [FromForm] int? semesterId,
        CancellationToken cancellationToken)
    {
        if (!TryGetCurrentMemberId(out var memberId))
        {
            return Unauthorized();
        }

        if (file is null)
        {
            return BadRequest(new ApiErrorResponse(
                "Upload failed.",
                "No file was provided.",
                "Attach a .pdf, .pptx, .docx, .txt, or .md file and try again."));
        }

        try
        {
            var created = await ingestionService.IngestAsync(
                courseCode,
                memberId,
                file,
                category,
                title ?? string.Empty,
                lectureNumber,
                semesterId,
                cancellationToken);

            return Created($"/api/curriculum-rag/{courseCode}/materials", created);
        }
        catch (KeyNotFoundException ex)
        {
            return NotFound(new ApiErrorResponse(
                "Course not found.",
                ex.Message,
                "Verify the CourseCode and try again."));
        }
        catch (ArgumentException ex)
        {
            return BadRequest(new ApiErrorResponse(
                "Invalid material upload.",
                ex.Message,
                "Check category, file type, and lecture number and try again."));
        }
        catch (RagProviderException ex)
        {
            if (ex.StatusCode == HttpStatusCode.TooManyRequests)
            {
                if (ex.RetryAfter is { } retryAfter)
                {
                    Response.Headers["Retry-After"] = Math.Max(1, (int)Math.Ceiling(retryAfter.TotalSeconds))
                        .ToString(CultureInfo.InvariantCulture);
                }

                return StatusCode(StatusCodes.Status429TooManyRequests, new ApiErrorResponse(
                    "The AI provider limit was reached.",
                    "The AI provider temporarily limited this request.",
                    ex.RetryAfter is { } wait
                        ? $"Wait at least {Math.Max(1, (int)Math.Ceiling(wait.TotalSeconds))} seconds before retrying."
                        : "Wait a short time before retrying."));
            }

            return StatusCode(StatusCodes.Status502BadGateway, new ApiErrorResponse(
                "The embedding provider could not index this material.",
                ex.Message,
                "Check the provider status and retry the failed file."));
        }
        catch (InvalidOperationException ex)
        {
            return UnprocessableEntity(new ApiErrorResponse(
                "Material could not be indexed.",
                ex.Message,
                "Check that the file contains readable text or supported images, then retry."));
        }
        catch (HttpRequestException ex)
        {
            return StatusCode(StatusCodes.Status502BadGateway, new ApiErrorResponse(
                "The embedding provider could not be reached.",
                ex.Message,
                "Check the network and provider availability, then retry the failed file."));
        }
        catch (SqlException ex)
        {
            return StatusCode(StatusCodes.Status500InternalServerError, new ApiErrorResponse(
                "The database could not save the material.",
                ex.Message,
                "Check the database connection and RAG schema, then retry the failed file."));
        }
    }

    [Authorize(Roles = $"{AppRoles.AcademicInstructor},{AppRoles.CurriculumReviewer},{AppRoles.SystemAdmin}")]
    [HttpDelete("materials/{materialId:int}")]
    public async Task<IActionResult> DeleteMaterial(int materialId, CancellationToken cancellationToken)
    {
        if (!User.IsInRole(AppRoles.SystemAdmin) && !User.IsInRole(AppRoles.CurriculumReviewer))
        {
            if (!TryGetCurrentMemberId(out var memberId))
            {
                return Unauthorized();
            }

            var ownerRows = await sqlExecutor.QueryAsync(
                """
                SELECT m.UploadedByMemberID,
                       CASE WHEN EXISTS (
                           SELECT 1
                           FROM dbo.Course_Offering co
                           WHERE co.CourseCode = m.CourseCode
                             AND co.InstructorID = @MemberID
                       ) THEN 1 ELSE 0 END AS TeachesCourse
                FROM dbo.Course_Material m
                WHERE m.MaterialID = @MaterialID
                """,
                [
                    new SqlParameter("@MaterialID", materialId),
                    new SqlParameter("@MemberID", memberId)
                ],
                CommandType.Text,
                cancellationToken);

            if (ownerRows.Count == 0)
            {
                return NotFound(new ApiErrorResponse(
                    "Material not found.",
                    $"No Course_Material record exists with ID {materialId}.",
                    "Refresh the materials list and try again."));
            }

            var uploadedBy = Convert.ToInt32(ownerRows[0]["UploadedByMemberID"]);
            var teachesCourse = Convert.ToInt32(ownerRows[0]["TeachesCourse"]) == 1;
            if (uploadedBy != memberId && !teachesCourse)
            {
                return StatusCode(StatusCodes.Status403Forbidden, new ApiErrorResponse(
                    "Deletion denied.",
                    "You can only delete materials you uploaded or materials for courses you teach.",
                    "Select a material from one of your own courses and try again."));
            }
        }

        var deleted = await ingestionService.DeleteMaterialAsync(materialId, cancellationToken);
        if (!deleted)
        {
            return NotFound(new ApiErrorResponse(
                "Material not found.",
                $"No Course_Material record exists with ID {materialId}.",
                "Refresh the materials list and try again."));
        }

        return NoContent();
    }

    [Authorize(Roles = $"{AppRoles.AcademicInstructor},{AppRoles.CurriculumReviewer},{AppRoles.Dean},{AppRoles.SystemAdmin}")]
    [HttpPost("{courseCode}/evaluate")]
    public async Task<IActionResult> EvaluateCourse(
        string courseCode,
        [FromBody] RunEvaluationRequest request,
        CancellationToken cancellationToken)
    {
        if (!TryGetCurrentMemberId(out var memberId))
        {
            return Unauthorized();
        }

        try
        {
            var evaluation = await evaluator.EvaluateAsync(courseCode, memberId, request, cancellationToken);
            return Ok(evaluation);
        }
        catch (KeyNotFoundException ex)
        {
            return NotFound(new ApiErrorResponse(
                "Course not found.",
                ex.Message,
                "Verify the CourseCode and try again."));
        }
        catch (RagProviderException ex) when (ex.StatusCode == HttpStatusCode.TooManyRequests)
        {
            if (ex.RetryAfter is { } retryAfter)
            {
                Response.Headers["Retry-After"] = Math.Max(1, (int)Math.Ceiling(retryAfter.TotalSeconds))
                    .ToString(CultureInfo.InvariantCulture);
            }

            return StatusCode(StatusCodes.Status429TooManyRequests, new ApiErrorResponse(
                "The AI provider limit was reached.",
                "The AI provider temporarily limited this evaluation.",
                ex.RetryAfter is { } wait
                    ? $"Wait at least {Math.Max(1, (int)Math.Ceiling(wait.TotalSeconds))} seconds before retrying."
                    : "Wait a short time before retrying."));
        }
        catch (InvalidExamFacetPlanException ex)
        {
            logger.LogError(ex, "The AI provider returned an invalid exam facet plan for course {CourseCode}.", courseCode);
            return EvaluationFailed(StatusCodes.Status502BadGateway);
        }
        catch (JsonException ex)
        {
            logger.LogError(ex, "The AI provider returned invalid JSON while evaluating course {CourseCode}.", courseCode);
            return EvaluationFailed(StatusCodes.Status502BadGateway);
        }
        catch (RagProviderException ex)
        {
            logger.LogError(ex, "The AI provider failed while evaluating course {CourseCode}.", courseCode);
            return EvaluationFailed(StatusCodes.Status502BadGateway);
        }
        catch (ArgumentException ex)
        {
            return BadRequest(new ApiErrorResponse(
                "Invalid evaluation request.",
                ex.Message,
                "Use EvaluationType SlidesAndOrdering, ExamReadiness, or FullCourse."));
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            logger.LogError(ex, "Curriculum evaluation failed for course {CourseCode}.", courseCode);
            return EvaluationFailed(StatusCodes.Status500InternalServerError);
        }
    }

    private ObjectResult EvaluationFailed(int statusCode) =>
        StatusCode(statusCode, new ApiErrorResponse(
            "An error occurred while evaluating course materials.",
            "The evaluation could not be completed.",
            "Check the server logs for details and try again."));

    [Authorize(Roles = $"{AppRoles.AcademicInstructor},{AppRoles.CurriculumReviewer},{AppRoles.Dean},{AppRoles.SystemAdmin}")]
    [HttpGet("{courseCode}/evaluations")]
    public async Task<IActionResult> ListEvaluations(string courseCode, CancellationToken cancellationToken)
    {
        var evaluations = await evaluator.ListEvaluationsAsync(courseCode, cancellationToken);
        return Ok(evaluations);
    }

    [Authorize(Roles = AppRoles.AcademicInstructor)]
    [HttpPost("evaluations/{evaluationId:int}/create-proposal")]
    public async Task<IActionResult> CreateProposalFromEvaluation(
        int evaluationId,
        [FromBody] CreateProposalFromEvaluationRequest request,
        CancellationToken cancellationToken)
    {
        if (!TryGetCurrentMemberId(out var memberId))
        {
            return Unauthorized();
        }

        var evalRows = await sqlExecutor.QueryAsync(
            "SELECT CourseCode FROM dbo.Curriculum_Evaluation WHERE EvaluationID = @EvaluationID",
            [new SqlParameter("@EvaluationID", evaluationId)],
            CommandType.Text,
            cancellationToken);

        if (evalRows.Count == 0)
        {
            return NotFound(new ApiErrorResponse(
                "Evaluation not found.",
                $"No Curriculum_Evaluation exists with ID {evaluationId}.",
                "Select an existing evaluation report and try again."));
        }

        var courseCode = Convert.ToString(evalRows[0]["CourseCode"]) ?? string.Empty;

        var result = await sqlExecutor.QueryWithResultAsync(
            "dbo.SubmitModificationProposal",
            [
                new SqlParameter("@ProposerID", memberId),
                new SqlParameter("@Title", request.Title.Trim()),
                new SqlParameter("@Rationale", request.Rationale.Trim()),
                new SqlParameter("@ModificationType", request.ModificationType.Trim()),
                new SqlParameter("@CurrentStateSummary", request.CurrentStateSummary.Trim()),
                new SqlParameter("@ProposedStateSummary", request.ProposedStateSummary.Trim()),
                new SqlParameter("@CourseCode", courseCode),
                new SqlParameter("@ProgramID", request.ProgramId),
                new SqlParameter("@VersionLabel", request.VersionLabel.Trim()),
                new SqlParameter("@AcademicYear", request.AcademicYear.Trim()),
                new SqlParameter("@AssessmentID", (object?)request.AssessmentId ?? DBNull.Value)
            ],
            CommandType.StoredProcedure,
            cancellationToken);

        if (result.ErrorMessage is not null)
        {
            return BadRequest(new ApiErrorResponse(
                "Proposal creation failed.",
                result.ErrorMessage,
                "Verify the Curriculum Version, ProgramID, AssessmentID, and your Academic Instructor assignment, then try again."));
        }

        var proposalId = result.Rows.FirstOrDefault()?.GetValueOrDefault("ProposalID");
        if (proposalId is null)
        {
            return BadRequest(new ApiErrorResponse(
                "Proposal creation failed.",
                "dbo.SubmitModificationProposal did not create a proposal.",
                "Verify the Curriculum Version, ProgramID, AssessmentID, and that your account has an Academic_Instructor record."));
        }

        return Created(string.Empty, new
        {
            evaluationId,
            courseCode,
            proposalId = Convert.ToInt32(proposalId)
        });
    }

    private bool TryGetCurrentMemberId(out int memberId)
    {
        var raw = User.FindFirstValue(ClaimTypes.NameIdentifier);
        return int.TryParse(raw, out memberId);
    }
}
