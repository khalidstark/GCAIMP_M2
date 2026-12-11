using System.Data;
using System.Security.Claims;
using Gcaimp.Api.Auth;
using Gcaimp.Api.Data;
using Gcaimp.Api.Models;
using Gcaimp.Api.Rag.Evaluation;
using Gcaimp.Api.Rag.Ingestion;
using Gcaimp.Api.Rag.Models;
using Gcaimp.Api.Rag.VectorStore;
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
    VectorSyncOutboxService outboxService,
    ISqlExecutor sqlExecutor) : ControllerBase
{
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
    }

    [Authorize(Roles = $"{AppRoles.AcademicInstructor},{AppRoles.CurriculumReviewer},{AppRoles.SystemAdmin}")]
    [HttpDelete("materials/{materialId:int}")]
    public async Task<IActionResult> DeleteMaterial(int materialId, CancellationToken cancellationToken)
    {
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
        catch (ArgumentException ex)
        {
            return BadRequest(new ApiErrorResponse(
                "Invalid evaluation request.",
                ex.Message,
                "Use EvaluationType SlidesAndOrdering, ExamReadiness, or FullCourse."));
        }
    }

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

        var result = await sqlExecutor.QueryAsync(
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

        var proposalId = result.FirstOrDefault()?.GetValueOrDefault("ProposalID");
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

    [Authorize(Roles = AppRoles.SystemAdmin)]
    [HttpPost("outbox/sync")]
    public async Task<IActionResult> SyncOutbox(CancellationToken cancellationToken)
    {
        var processed = await outboxService.ProcessPendingAsync(cancellationToken);
        return Ok(new { processed });
    }

    private bool TryGetCurrentMemberId(out int memberId)
    {
        var raw = User.FindFirstValue(ClaimTypes.NameIdentifier);
        return int.TryParse(raw, out memberId);
    }
}
