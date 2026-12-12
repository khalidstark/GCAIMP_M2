using System.Security.Claims;
using Gcaimp.Api.Auth;
using Gcaimp.Api.Models;
using Gcaimp.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Gcaimp.Api.Controllers;

/// <summary>
/// API endpoints for Component 2 (Learning Outcomes &amp; Assessment).
/// </summary>
[Authorize]
[ApiController]
[Route("api/[controller]")]
public sealed class OutcomesController(OutcomeService outcomeService) : ControllerBase
{
    [Authorize(Roles = AppRoles.AcademicInstructor)]
    [HttpGet("my-courses")]
    public async Task<IActionResult> GetMyCourses(CancellationToken cancellationToken)
    {
        if (!TryGetCurrentMemberId(out var instructorId))
        {
            return Unauthorized();
        }

        var result = await outcomeService.GetMyCoursesAsync(instructorId, cancellationToken);
        return result.ToActionResult(this);
    }

    [Authorize(Roles = AppRoles.AcademicInstructor)]
    [HttpPost("courses/{courseCode}/ilos")]
    public async Task<IActionResult> AddIlo(
        string courseCode,
        [FromBody] AddIloRequest request,
        CancellationToken cancellationToken)
    {
        if (!TryGetCurrentMemberId(out var instructorId))
        {
            return Unauthorized();
        }

        var result = await outcomeService.AddIloAsync(courseCode, instructorId, request, cancellationToken);
        var location = result.Succeeded
            ? $"/api/curriculum/courses/{Uri.EscapeDataString(courseCode.Trim())}/ilos"
            : null;
        return result.ToActionResult(this, location);
    }

    [Authorize(Roles = AppRoles.AcademicInstructor)]
    [HttpPut("courses/{courseCode}/ilos/{iloCode}")]
    public async Task<IActionResult> UpdateIlo(
        string courseCode,
        string iloCode,
        [FromBody] UpdateIloRequest request,
        CancellationToken cancellationToken)
    {
        if (!TryGetCurrentMemberId(out var instructorId))
        {
            return Unauthorized();
        }

        var result = await outcomeService.UpdateIloAsync(courseCode, iloCode, instructorId, request, cancellationToken);
        return result.ToActionResult(this);
    }

    [Authorize(Roles = $"{AppRoles.AcademicInstructor},{AppRoles.CurriculumReviewer}")]
    [HttpGet("programs/{programId:int}/plos")]
    public async Task<IActionResult> GetProgramPlos(int programId, CancellationToken cancellationToken)
    {
        var result = await outcomeService.GetProgramPlosAsync(programId, cancellationToken);
        return result.ToActionResult(this);
    }

    [Authorize(Roles = $"{AppRoles.AcademicInstructor},{AppRoles.CurriculumReviewer}")]
    [HttpGet("mappings")]
    public async Task<IActionResult> GetMappings(
        [FromQuery] int? programId = null,
        [FromQuery] string? courseCode = null,
        [FromQuery] string? status = null,
        CancellationToken cancellationToken = default)
    {
        if (!TryGetCurrentMemberId(out var memberId))
        {
            return Unauthorized();
        }

        var isReviewer = User.IsInRole(AppRoles.CurriculumReviewer);
        var result = await outcomeService.GetMappingsAsync(
            programId, courseCode, status, memberId, isReviewer, cancellationToken);
        return result.ToActionResult(this);
    }

    [Authorize(Roles = AppRoles.AcademicInstructor)]
    [HttpPost("mappings")]
    public async Task<IActionResult> MapIloToPlo(
        [FromBody] MapIloToPloRequest request,
        CancellationToken cancellationToken)
    {
        if (!TryGetCurrentMemberId(out var instructorId))
        {
            return Unauthorized();
        }

        var result = await outcomeService.MapIloToPloAsync(instructorId, request, cancellationToken);
        var location = result.Succeeded && result.Value is not null
            ? $"/api/outcomes/mappings?programId={result.Value.ProgramID}"
            : null;
        return result.ToActionResult(this, location);
    }

    [Authorize(Roles = AppRoles.CurriculumReviewer)]
    [HttpPut("mappings/{mappingId:int}/review")]
    public async Task<IActionResult> ReviewOutcomeMapping(
        int mappingId,
        [FromBody] ReviewOutcomeMappingRequest request,
        CancellationToken cancellationToken)
    {
        var result = await outcomeService.ReviewOutcomeMappingAsync(mappingId, request, cancellationToken);
        return result.ToActionResult(this);
    }

    [Authorize(Roles = AppRoles.CurriculumReviewer)]
    [HttpGet("programs/{programId:int}/uncovered-plos")]
    public async Task<IActionResult> GetUncoveredPlos(int programId, CancellationToken cancellationToken)
    {
        var result = await outcomeService.GetUncoveredPlosAsync(programId, cancellationToken);
        return result.ToActionResult(this);
    }

    [Authorize(Roles = AppRoles.AcademicInstructor)]
    [HttpGet("my-offerings")]
    public async Task<IActionResult> GetMyOfferings(
        [FromQuery] int? semesterId = null,
        CancellationToken cancellationToken = default)
    {
        if (!TryGetCurrentMemberId(out var instructorId))
        {
            return Unauthorized();
        }

        var result = await outcomeService.GetMyOfferingsAsync(instructorId, semesterId, cancellationToken);
        return result.ToActionResult(this);
    }

    [Authorize(Roles = AppRoles.AcademicInstructor)]
    [HttpGet("offerings/assessments")]
    public async Task<IActionResult> GetOfferingAssessments(
        [FromQuery] string courseCode,
        [FromQuery] int semesterId,
        [FromQuery] string sectionId,
        CancellationToken cancellationToken)
    {
        if (!TryGetCurrentMemberId(out var instructorId))
        {
            return Unauthorized();
        }

        var result = await outcomeService.GetOfferingAssessmentsAsync(
            courseCode, semesterId, sectionId, instructorId, cancellationToken);
        return result.ToActionResult(this);
    }

    [Authorize(Roles = AppRoles.AcademicInstructor)]
    [HttpPost("assessments")]
    public async Task<IActionResult> RecordOutcomeAssessment(
        [FromBody] RecordOutcomeAssessmentRequest request,
        CancellationToken cancellationToken)
    {
        if (!TryGetCurrentMemberId(out var instructorId))
        {
            return Unauthorized();
        }

        var result = await outcomeService.RecordOutcomeAssessmentAsync(instructorId, request, cancellationToken);
        var location = result.Succeeded && result.Value is not null
            ? $"/api/outcomes/offerings/assessments?courseCode={Uri.EscapeDataString(result.Value.CourseCode)}&semesterId={result.Value.SemesterID}&sectionId={Uri.EscapeDataString(result.Value.SectionID)}"
            : null;
        return result.ToActionResult(this, location);
    }

    [Authorize(Roles = AppRoles.AcademicInstructor)]
    [HttpGet("assessments/unmet")]
    public async Task<IActionResult> GetUnmetAssessments(CancellationToken cancellationToken)
    {
        if (!TryGetCurrentMemberId(out var instructorId))
        {
            return Unauthorized();
        }

        var result = await outcomeService.GetUnmetAssessmentsAsync(instructorId, cancellationToken);
        return result.ToActionResult(this);
    }

    [Authorize(Roles = AppRoles.AcademicInstructor)]
    [HttpPut("assessments/{assessmentId:int}/corrective-action")]
    public async Task<IActionResult> AddCorrectiveAction(
        int assessmentId,
        [FromBody] AddCorrectiveActionRequest request,
        CancellationToken cancellationToken)
    {
        if (!TryGetCurrentMemberId(out var instructorId))
        {
            return Unauthorized();
        }

        var result = await outcomeService.AddCorrectiveActionAsync(
            assessmentId, instructorId, request, cancellationToken);
        return result.ToActionResult(this);
    }

    [Authorize(Roles = $"{AppRoles.AcademicInstructor},{AppRoles.CurriculumReviewer}")]
    [HttpGet("courses/{courseCode}/ilos/{iloCode}/effect")]
    public async Task<IActionResult> TrackCorrectiveActionEffect(
        string courseCode,
        string iloCode,
        CancellationToken cancellationToken)
    {
        if (!TryGetCurrentMemberId(out var memberId))
        {
            return Unauthorized();
        }

        var isReviewer = User.IsInRole(AppRoles.CurriculumReviewer);
        var result = await outcomeService.TrackCorrectiveActionEffectAsync(
            courseCode, iloCode, memberId, isReviewer, cancellationToken);
        return result.ToActionResult(this);
    }

    [Authorize(Roles = AppRoles.CurriculumReviewer)]
    [HttpGet("programs/{programId:int}/attainment")]
    public async Task<IActionResult> GetPloAttainment(
        int programId,
        [FromQuery] int semesterId,
        [FromQuery] string? ploCode = null,
        CancellationToken cancellationToken = default)
    {
        var result = await outcomeService.GetPloAttainmentAsync(programId, semesterId, ploCode, cancellationToken);
        return result.ToActionResult(this);
    }

    [Authorize(Roles = AppRoles.CurriculumReviewer)]
    [HttpGet("programs/{programId:int}/assessments-below-target")]
    public async Task<IActionResult> GetAssessmentsBelowTarget(
        int programId,
        [FromQuery] int semesterId,
        CancellationToken cancellationToken)
    {
        var result = await outcomeService.GetAssessmentsBelowTargetAsync(programId, semesterId, cancellationToken);
        return result.ToActionResult(this);
    }

    [Authorize(Roles = AppRoles.CurriculumReviewer)]
    [HttpGet("programs/{programId:int}/attainment-trend")]
    public async Task<IActionResult> GetAttainmentTrend(
        int programId,
        CancellationToken cancellationToken)
    {
        var result = await outcomeService.GetAttainmentTrendAsync(programId, cancellationToken);
        return result.ToActionResult(this);
    }

    private bool TryGetCurrentMemberId(out int memberId) =>
        int.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out memberId);
}

internal static class OutcomeResultActionExtensions
{
    public static IActionResult ToActionResult<T>(
        this OutcomeResult<T> result,
        ControllerBase controller,
        string? createdLocation = null)
    {
        if (result.Succeeded)
        {
            return result.StatusCode == StatusCodes.Status201Created
                ? controller.Created(createdLocation ?? string.Empty, result.Value)
                : controller.Ok(result.Value);
        }

        return controller.StatusCode(result.StatusCode, result.Error);
    }
}
