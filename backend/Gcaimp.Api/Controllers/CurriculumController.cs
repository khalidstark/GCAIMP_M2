using System.Data;
using System.Security.Claims;
using Gcaimp.Api.Auth;
using Gcaimp.Api.Data;
using Gcaimp.Api.Models;
using Gcaimp.Api.Services;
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

    [Authorize(Roles = AppRoles.SystemAdmin)]
    [HttpPost("programs")]
    public async Task<IActionResult> AddProgram(
        [FromBody] AddProgramRequest request,
        CancellationToken cancellationToken)
    {
        var result = await sqlExecutor.ExecuteWithResultAsync(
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

        if (result.ErrorMessage is not null)
        {
            return BadRequest(new ApiErrorResponse(
                "Program not added.",
                result.ErrorMessage,
                "Verify the faculty and program details, then try again."));
        }

        return Created(string.Empty, new { request.Name, request.FacultyID });
    }

    [Authorize(Roles = AppRoles.CurriculumReviewer)]
    [HttpGet("programs/{programId:int}/map")]
    public async Task<IActionResult> GetProgramMap(
        int programId,
        [FromServices] OutcomeService outcomeService,
        CancellationToken cancellationToken)
    {
        var result = await outcomeService.GetProgramCurriculumMapAsync(programId, cancellationToken);
        return result.ToActionResult(this);
    }

    [Authorize(Roles = AppRoles.CurriculumReviewer)]
    [HttpGet("programs/{programId:int}/plo-coverage")]
    public async Task<IActionResult> GetPloCoverage(
        int programId,
        [FromServices] OutcomeService outcomeService,
        CancellationToken cancellationToken)
    {
        var result = await outcomeService.GetPloCoverageSummaryAsync(programId, cancellationToken);
        return result.ToActionResult(this);
    }

    [Authorize(Roles = AppRoles.CurriculumReviewer)]
    [HttpGet("programs/{programId:int}/pending-proposals")]
    public async Task<IActionResult> GetPendingProposals(int programId, CancellationToken cancellationToken)
    {
        var rows = await sqlExecutor.QueryAsync(
            "SELECT * FROM dbo.ViewPendingProposals(@ProgramID) ORDER BY SubmissionDate DESC, ProposalID DESC",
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

    [Authorize(Roles = AppRoles.SystemAdmin)]
    [HttpPost("courses")]
    public async Task<IActionResult> AddCourse(
        [FromBody] AddCourseRequest request,
        CancellationToken cancellationToken)
    {
        var result = await sqlExecutor.ExecuteWithResultAsync(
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

        if (result.ErrorMessage is not null)
        {
            return BadRequest(new ApiErrorResponse(
                "Course not added.",
                result.ErrorMessage,
                "Use a unique course code and choose Core or Elective with valid details."));
        }

        return Created(string.Empty, new { request.CourseCode, request.Title });
    }

    [Authorize(Roles = $"{AppRoles.AcademicInstructor},{AppRoles.CurriculumReviewer}")]
    [HttpGet("courses/{courseCode}/ilos")]
    public async Task<IActionResult> GetCourseIlos(
        string courseCode,
        [FromServices] OutcomeService outcomeService,
        CancellationToken cancellationToken)
    {
        if (!TryGetCurrentMemberId(out var memberId))
        {
            return Unauthorized();
        }

        var isReviewer = User.IsInRole(AppRoles.CurriculumReviewer);
        var result = await outcomeService.GetCourseIlosAsync(courseCode, memberId, isReviewer, cancellationToken);
        return result.ToActionResult(this);
    }

    // Instructors see the approval history of their own proposals only.
    [Authorize(Roles = AppRoles.AcademicInstructor)]
    [HttpGet("courses/{courseCode}/proposal-history")]
    public async Task<IActionResult> GetCourseProposalHistory(string courseCode, CancellationToken cancellationToken)
    {
        if (!TryGetCurrentMemberId(out var memberId))
        {
            return Unauthorized();
        }

        var rows = await sqlExecutor.QueryAsync(
            """
            SELECT h.*
            FROM dbo.ViewCourseProposalHistory(@CourseCode) h
            JOIN dbo.Modification_Proposal mp ON mp.ProposalID = h.ProposalID
            WHERE mp.ProposerID = @MemberID
            ORDER BY h.SubmissionDate DESC, h.ProposalID DESC
            """,
            [new SqlParameter("@CourseCode", courseCode.Trim()), new SqlParameter("@MemberID", memberId)],
            cancellationToken: cancellationToken);
        return Ok(rows);
    }

    [Authorize(Roles = AppRoles.AcademicInstructor)]
    [HttpGet("assessments")]
    public async Task<IActionResult> GetAssessments(CancellationToken cancellationToken)
    {
        var rows = await sqlExecutor.QueryAsync(
            """
            SELECT oa.AssessmentID,
                   oa.CourseCode,
                   oa.ILOCode,
                   oa.Instrument,
                   oa.TargetThreshold,
                   oa.AttainedValue,
                   oa.TargetMet,
                   s.Name + ' ' + s.AcademicYear AS Semester
            FROM dbo.Outcome_Assessment oa
            JOIN dbo.Semester s ON s.SemesterID = oa.SemesterID
            ORDER BY oa.AssessmentID DESC
            """,
            cancellationToken: cancellationToken);
        return Ok(rows);
    }

    [Authorize(Roles = AppRoles.AcademicInstructor)]
    [HttpGet("proposals/mine")]
    public async Task<IActionResult> GetMyProposals(CancellationToken cancellationToken)
    {
        if (!TryGetCurrentMemberId(out var memberId))
        {
            return Unauthorized();
        }

        var rows = await sqlExecutor.QueryAsync(
            """
            SELECT mp.ProposalID,
                   mp.Title,
                   mp.Rationale,
                   mp.ModificationType,
                   mp.CurrentStateSummary,
                   mp.ProposedStateSummary,
                   mp.SubmissionDate,
                   mp.CourseCode,
                   c.Title AS CourseTitle,
                   mp.ProgramID,
                   p.Name AS ProgramName,
                   mp.VersionLabel,
                   mp.AcademicYear,
                   mp.AssessmentID,
                   latest.Decision AS LatestDecision,
                   latest.DecisionLevel AS LatestDecisionLevel,
                   latest.DecisionDate AS LatestDecisionDate,
                   latest.Comments AS LatestComments,
                   latest.Approver AS LatestApprover
            FROM dbo.Modification_Proposal mp
            JOIN dbo.Course c ON c.CourseCode = mp.CourseCode
            JOIN dbo.Program p ON p.ProgramID = mp.ProgramID
            OUTER APPLY (
                SELECT TOP 1 ar.Decision, ar.DecisionLevel, ar.DecisionDate, ar.Comments, am.FullName AS Approver
                FROM dbo.Approval_Record ar
                JOIN dbo.Academic_Member am ON am.MemberID = ar.DeciderID
                WHERE ar.ProposalID = mp.ProposalID
                ORDER BY ar.DecisionDate DESC, ar.ApprovalID DESC
            ) latest
            WHERE mp.ProposerID = @ProposerID
            ORDER BY mp.SubmissionDate DESC, mp.ProposalID DESC
            """,
            [new SqlParameter("@ProposerID", memberId)],
            cancellationToken: cancellationToken);

        return Ok(rows);
    }

    [Authorize(Roles = AppRoles.AcademicInstructor)]
    [HttpPost("proposals")]
    public async Task<IActionResult> SubmitProposal(
        [FromBody] SubmitProposalRequest request,
        CancellationToken cancellationToken)
    {
        if (!TryGetCurrentMemberId(out var memberId))
        {
            return Unauthorized();
        }

        var result = await sqlExecutor.QueryWithResultAsync(
            "dbo.SubmitModificationProposal",
            [
                new SqlParameter("@ProposerID", memberId),
                new SqlParameter("@Title", request.Title.Trim()),
                new SqlParameter("@Rationale", request.Rationale.Trim()),
                new SqlParameter("@ModificationType", request.ModificationType.Trim()),
                new SqlParameter("@CurrentStateSummary", ToDbNull(request.CurrentStateSummary)),
                new SqlParameter("@ProposedStateSummary", ToDbNull(request.ProposedStateSummary)),
                new SqlParameter("@CourseCode", request.CourseCode.Trim()),
                new SqlParameter("@ProgramID", request.ProgramID),
                new SqlParameter("@VersionLabel", request.VersionLabel.Trim()),
                new SqlParameter("@AcademicYear", request.AcademicYear.Trim()),
                new SqlParameter("@AssessmentID", (object?)request.AssessmentID ?? DBNull.Value)
            ],
            CommandType.StoredProcedure,
            cancellationToken);

        if (result.ErrorMessage is not null || result.Rows.Count == 0)
        {
            return BadRequest(new ApiErrorResponse(
                "Proposal submission failed.",
                result.ErrorMessage ?? "The modification proposal could not be created.",
                "Verify the Course, Program, Curriculum Version, and optional Assessment ID, then try again."));
        }

        var proposalId = Convert.ToInt32(result.Rows[0]["ProposalID"]);
        return Created($"/api/curriculum/proposals/{proposalId}/history", new
        {
            proposalId,
            message = "Modification proposal submitted successfully."
        });
    }

    [Authorize(Roles = AppRoles.AcademicInstructor)]
    [HttpPut("proposals/{proposalId:int}/revise")]
    public async Task<IActionResult> ReviseProposal(
        int proposalId,
        [FromBody] ReviseProposalRequest request,
        CancellationToken cancellationToken)
    {
        if (!TryGetCurrentMemberId(out var memberId))
        {
            return Unauthorized();
        }

        if (string.IsNullOrWhiteSpace(request.Rationale) && string.IsNullOrWhiteSpace(request.ProposedStateSummary))
        {
            return BadRequest(new ApiErrorResponse(
                "Proposal revision failed.",
                "At least one updated field (Rationale or Proposed State Summary) is required.",
                "Update the rationale and/or proposed state summary before resubmitting."));
        }

        var proposalRows = await sqlExecutor.QueryAsync(
            "SELECT ProposalID, ProposerID FROM dbo.Modification_Proposal WHERE ProposalID = @ProposalID",
            [new SqlParameter("@ProposalID", proposalId)],
            cancellationToken: cancellationToken);

        if (proposalRows.Count == 0)
        {
            return NotFound(new ApiErrorResponse(
                "Proposal not found.",
                $"No modification proposal exists with ID {proposalId}.",
                "Select one of your returned proposals and try again."));
        }

        var proposerId = Convert.ToInt32(proposalRows[0]["ProposerID"]);
        if (proposerId != memberId)
        {
            return StatusCode(StatusCodes.Status403Forbidden, new ApiErrorResponse(
                "Access denied.",
                "Only the instructor who submitted this proposal can revise it.",
                "Open one of your own returned proposals to revise."));
        }

        var result = await sqlExecutor.ExecuteWithResultAsync(
            "dbo.ReviseModificationProposal",
            [
                new SqlParameter("@ProposalID", proposalId),
                new SqlParameter("@Rationale", ToDbNull(request.Rationale)),
                new SqlParameter("@ProposedStateSummary", ToDbNull(request.ProposedStateSummary))
            ],
            CommandType.StoredProcedure,
            cancellationToken);

        if (result.ErrorMessage is not null)
        {
            return BadRequest(new ApiErrorResponse(
                "Proposal revision failed.",
                result.ErrorMessage,
                "Only a proposal whose latest decision is 'Returned' can be revised and resubmitted."));
        }

        return Ok(new
        {
            proposalId,
            message = result.Messages.FirstOrDefault() ?? "Proposal revised and resubmitted."
        });
    }

    [HttpGet("proposals/{proposalId:int}/history")]
    public async Task<IActionResult> GetProposalHistory(int proposalId, CancellationToken cancellationToken)
    {
        if (!TryGetCurrentMemberId(out var memberId))
        {
            return Unauthorized();
        }

        var proposalRows = await sqlExecutor.QueryAsync(
            """
            SELECT mp.ProposalID,
                   mp.Title,
                   mp.Rationale,
                   mp.ModificationType,
                   mp.CurrentStateSummary,
                   mp.ProposedStateSummary,
                   mp.SubmissionDate,
                   mp.ProposerID,
                   proposer.FullName AS ProposerName,
                   mp.CourseCode,
                   c.Title AS CourseTitle,
                   mp.ProgramID,
                   p.Name AS ProgramName,
                   p.FacultyID,
                   f.Name AS FacultyName,
                   f.DeanID,
                   mp.VersionLabel,
                   mp.AcademicYear,
                   mp.AssessmentID
            FROM dbo.Modification_Proposal mp
            JOIN dbo.Academic_Member proposer ON proposer.MemberID = mp.ProposerID
            JOIN dbo.Course c ON c.CourseCode = mp.CourseCode
            JOIN dbo.Program p ON p.ProgramID = mp.ProgramID
            JOIN dbo.Faculty f ON f.FacultyID = p.FacultyID
            WHERE mp.ProposalID = @ProposalID
            """,
            [new SqlParameter("@ProposalID", proposalId)],
            cancellationToken: cancellationToken);

        if (proposalRows.Count == 0)
        {
            return NotFound(new ApiErrorResponse(
                "Proposal not found.",
                $"No modification proposal exists with ID {proposalId}.",
                "Verify the proposal ID and try again."));
        }

        var proposal = proposalRows[0];
        var proposerId = Convert.ToInt32(proposal["ProposerID"]);
        var deanId = proposal["DeanID"] is null ? (int?)null : Convert.ToInt32(proposal["DeanID"]);

        var canView =
            User.IsInRole(AppRoles.CurriculumReviewer) ||
            User.IsInRole(AppRoles.UniversityManagement) ||
            (User.IsInRole(AppRoles.AcademicInstructor) && proposerId == memberId) ||
            (User.IsInRole(AppRoles.Dean) && deanId == memberId);

        if (!canView)
        {
            return StatusCode(StatusCodes.Status403Forbidden, new ApiErrorResponse(
                "Access denied.",
                "You do not have permission to inspect this proposal's approval history.",
                "Sign in as the proposal author, a Curriculum Reviewer, the faculty Dean, or University Management."));
        }

        var approvalHistory = await sqlExecutor.QueryAsync(
            "SELECT * FROM dbo.ViewProposalStatus(@ProposalID) ORDER BY DecisionDate ASC",
            [new SqlParameter("@ProposalID", proposalId)],
            cancellationToken: cancellationToken);

        var auditTrail = await sqlExecutor.QueryAsync(
            "SELECT * FROM dbo.ViewItemAuditTrail('Proposal', @ProposalID) ORDER BY LoggedAt ASC, LogID ASC",
            [new SqlParameter("@ProposalID", proposalId)],
            cancellationToken: cancellationToken);

        return Ok(new
        {
            proposal,
            approvalHistory,
            auditTrail
        });
    }

    [Authorize(Roles = AppRoles.CurriculumReviewer)]
    [HttpPost("proposals/{proposalId:int}/review")]
    public async Task<IActionResult> ReviewProposal(
        int proposalId,
        [FromBody] ProposalDecisionRequest request,
        CancellationToken cancellationToken)
    {
        if (!TryGetCurrentMemberId(out var reviewerId))
        {
            return Unauthorized();
        }

        var decision = request.Decision.Trim();
        var result = await sqlExecutor.ExecuteWithResultAsync(
            "dbo.ReviewModificationProposal",
            [
                new SqlParameter("@ProposalID", proposalId),
                new SqlParameter("@ReviewerID", reviewerId),
                new SqlParameter("@Decision", decision),
                new SqlParameter("@Comments", ToDbNull(request.Comments))
            ],
            CommandType.StoredProcedure,
            cancellationToken);

        if (result.ErrorMessage is not null)
        {
            return BadRequest(new ApiErrorResponse(
                "Review decision failed.",
                result.ErrorMessage,
                "Choose 'Approved', 'Rejected', or 'Returned' for an existing proposal and try again."));
        }

        await TryNotifyApprovalDecisionAsync("Proposal", proposalId, decision, cancellationToken);

        return Ok(new
        {
            proposalId,
            decision,
            message = result.Messages.FirstOrDefault() ?? "Review recorded."
        });
    }

    [Authorize(Roles = AppRoles.Dean)]
    [HttpGet("approvals/pending")]
    public async Task<IActionResult> GetFacultyPendingApprovals(CancellationToken cancellationToken)
    {
        if (!TryGetCurrentMemberId(out var deanId))
        {
            return Unauthorized();
        }

        var rows = await sqlExecutor.QueryAsync(
            "SELECT * FROM dbo.ViewFacultyPendingApprovals(@DeanID) ORDER BY SubmissionDate DESC, ItemID DESC",
            [new SqlParameter("@DeanID", deanId)],
            cancellationToken: cancellationToken);

        return Ok(rows);
    }

    [Authorize(Roles = AppRoles.Dean)]
    [HttpPost("proposals/{proposalId:int}/decide")]
    public async Task<IActionResult> DecideOnProposal(
        int proposalId,
        [FromBody] ProposalDecisionRequest request,
        CancellationToken cancellationToken)
    {
        if (!TryGetCurrentMemberId(out var deanId))
        {
            return Unauthorized();
        }

        var decision = request.Decision.Trim();
        var result = await sqlExecutor.ExecuteWithResultAsync(
            "dbo.DecideOnProposal",
            [
                new SqlParameter("@ProposalID", proposalId),
                new SqlParameter("@DeanID", deanId),
                new SqlParameter("@Decision", decision),
                new SqlParameter("@Comments", ToDbNull(request.Comments))
            ],
            CommandType.StoredProcedure,
            cancellationToken);

        if (result.ErrorMessage is not null)
        {
            return BadRequest(new ApiErrorResponse(
                "Dean decision failed.",
                result.ErrorMessage,
                "Verify this proposal belongs to your faculty and choose Approved, Rejected, Returned, or Escalated."));
        }

        await TryNotifyApprovalDecisionAsync("Proposal", proposalId, decision, cancellationToken);

        return Ok(new
        {
            proposalId,
            decision,
            message = result.Messages.FirstOrDefault() ?? "Decision recorded."
        });
    }

    [HttpGet("versions")]
    public async Task<IActionResult> GetCurriculumVersions(
        [FromQuery] int? programId = null,
        [FromQuery] bool mineOnly = false,
        CancellationToken cancellationToken = default)
    {
        if (!TryGetCurrentMemberId(out var currentMemberId))
        {
            return Unauthorized();
        }

        var parameters = new List<SqlParameter>();
        var filters = new List<string>();

        if (programId.HasValue)
        {
            filters.Add("cv.ProgramID = @ProgramID");
            parameters.Add(new SqlParameter("@ProgramID", programId.Value));
        }

        if (mineOnly)
        {
            if (!User.IsInRole(AppRoles.Dean))
            {
                return StatusCode(StatusCodes.Status403Forbidden, new ApiErrorResponse(
                    "Access denied.",
                    "Only Deans can filter curriculum versions by managed faculty.",
                    "Sign in as a Dean or remove the mineOnly filter."));
            }

            filters.Add("f.DeanID = @DeanID");
            parameters.Add(new SqlParameter("@DeanID", currentMemberId));
        }

        var whereClause = filters.Count == 0 ? string.Empty : "WHERE " + string.Join(" AND ", filters);

        var rows = await sqlExecutor.QueryAsync(
            $"""
            SELECT cv.ProgramID,
                   p.Name AS ProgramName,
                   p.FacultyID,
                   f.Name AS FacultyName,
                   cv.VersionLabel,
                   cv.AcademicYear,
                   cv.EffectivePeriod,
                   cv.Status,
                   cv.ApprovalDate
            FROM dbo.Curriculum_Version cv
            JOIN dbo.Program p ON p.ProgramID = cv.ProgramID
            JOIN dbo.Faculty f ON f.FacultyID = p.FacultyID
            {whereClause}
            ORDER BY cv.ProgramID, cv.AcademicYear DESC, cv.VersionLabel DESC
            """,
            parameters,
            cancellationToken: cancellationToken);

        return Ok(rows);
    }

    [HttpGet("programs/{programId:int}/versions/{versionLabel}/{academicYear}")]
    public async Task<IActionResult> GetCurriculumVersionCourses(
        int programId,
        string versionLabel,
        string academicYear,
        CancellationToken cancellationToken)
    {
        var rows = await sqlExecutor.QueryAsync(
            "SELECT * FROM dbo.ViewCurriculumVersion(@ProgramID, @VersionLabel, @AcademicYear) ORDER BY StudySemesterNo, CourseCode",
            [
                new SqlParameter("@ProgramID", programId),
                new SqlParameter("@VersionLabel", versionLabel.Trim()),
                new SqlParameter("@AcademicYear", academicYear.Trim())
            ],
            cancellationToken: cancellationToken);

        return Ok(rows);
    }

    [HttpGet("programs/{programId:int}/versions/compare")]
    public async Task<IActionResult> CompareCurriculumVersions(
        int programId,
        [FromQuery] string oldVersionLabel,
        [FromQuery] string oldAcademicYear,
        [FromQuery] string newVersionLabel,
        [FromQuery] string newAcademicYear,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(oldVersionLabel) ||
            string.IsNullOrWhiteSpace(oldAcademicYear) ||
            string.IsNullOrWhiteSpace(newVersionLabel) ||
            string.IsNullOrWhiteSpace(newAcademicYear))
        {
            return BadRequest(new ApiErrorResponse(
                "Version comparison failed.",
                "Both old and new version labels and academic years are required.",
                "Select a baseline version and a target version to compare."));
        }

        var rows = await sqlExecutor.QueryAsync(
            "SELECT * FROM dbo.CompareCurriculumVersions(@ProgramID, @OldVersionLabel, @OldAcademicYear, @NewVersionLabel, @NewAcademicYear) ORDER BY ChangeType, CourseCode",
            [
                new SqlParameter("@ProgramID", programId),
                new SqlParameter("@OldVersionLabel", oldVersionLabel.Trim()),
                new SqlParameter("@OldAcademicYear", oldAcademicYear.Trim()),
                new SqlParameter("@NewVersionLabel", newVersionLabel.Trim()),
                new SqlParameter("@NewAcademicYear", newAcademicYear.Trim())
            ],
            cancellationToken: cancellationToken);

        return Ok(rows);
    }

    [Authorize(Roles = AppRoles.Dean)]
    [HttpPost("versions/approve")]
    public async Task<IActionResult> ApproveCurriculumVersion(
        [FromBody] ApproveCurriculumVersionRequest request,
        CancellationToken cancellationToken)
    {
        if (!TryGetCurrentMemberId(out var deanId))
        {
            return Unauthorized();
        }

        var programRows = await sqlExecutor.QueryAsync(
            """
            SELECT p.ProgramID, f.DeanID
            FROM dbo.Program p
            JOIN dbo.Faculty f ON f.FacultyID = p.FacultyID
            WHERE p.ProgramID = @ProgramID
            """,
            [new SqlParameter("@ProgramID", request.ProgramID)],
            cancellationToken: cancellationToken);

        if (programRows.Count == 0)
        {
            return NotFound(new ApiErrorResponse(
                "Curriculum version approval failed.",
                $"Program {request.ProgramID} does not exist.",
                "Select a valid program in your faculty and try again."));
        }

        var facultyDeanId = programRows[0]["DeanID"] is null
            ? (int?)null
            : Convert.ToInt32(programRows[0]["DeanID"]);

        if (facultyDeanId != deanId)
        {
            return StatusCode(StatusCodes.Status403Forbidden, new ApiErrorResponse(
                "Access denied.",
                "You can only approve curriculum versions for programs within your own faculty.",
                "Select a Draft curriculum version belonging to your faculty."));
        }

        var result = await sqlExecutor.ExecuteWithResultAsync(
            "dbo.ApproveCurriculumVersion",
            [
                new SqlParameter("@ProgramID", request.ProgramID),
                new SqlParameter("@VersionLabel", request.VersionLabel.Trim()),
                new SqlParameter("@AcademicYear", request.AcademicYear.Trim())
            ],
            CommandType.StoredProcedure,
            cancellationToken);

        if (result.ErrorMessage is not null)
        {
            return BadRequest(new ApiErrorResponse(
                "Curriculum version approval failed.",
                result.ErrorMessage,
                "Verify that the selected curriculum version exists and is currently in 'Draft' status."));
        }

        return Ok(new
        {
            programId = request.ProgramID,
            versionLabel = request.VersionLabel.Trim(),
            academicYear = request.AcademicYear.Trim(),
            message = result.Messages.FirstOrDefault() ?? "Curriculum version approved and activated."
        });
    }

    [Authorize(Roles = AppRoles.UniversityManagement)]
    [HttpGet("approvals/escalated")]
    public async Task<IActionResult> GetEscalatedItems(CancellationToken cancellationToken)
    {
        var rows = await sqlExecutor.QueryAsync(
            "SELECT * FROM dbo.ViewEscalatedItems() ORDER BY EscalationDate DESC, ItemID DESC",
            cancellationToken: cancellationToken);
        return Ok(rows);
    }

    [Authorize(Roles = AppRoles.UniversityManagement)]
    [HttpPost("approvals/university-decision")]
    public async Task<IActionResult> MakeUniversityDecision(
        [FromBody] UniversityDecisionRequest request,
        CancellationToken cancellationToken)
    {
        if (!TryGetCurrentMemberId(out var managerId))
        {
            return Unauthorized();
        }

        var itemType = request.ItemType.Trim();
        var decision = request.Decision.Trim();

        var result = await sqlExecutor.ExecuteWithResultAsync(
            "dbo.MakeUniversityDecision",
            [
                new SqlParameter("@ItemType", itemType),
                new SqlParameter("@ItemID", request.ItemID),
                new SqlParameter("@ManagerID", managerId),
                new SqlParameter("@Decision", decision),
                new SqlParameter("@Comments", ToDbNull(request.Comments))
            ],
            CommandType.StoredProcedure,
            cancellationToken);

        if (result.ErrorMessage is not null)
        {
            return BadRequest(new ApiErrorResponse(
                "University decision failed.",
                result.ErrorMessage,
                "Verify the item is currently escalated and choose Approved, Rejected, or Returned."));
        }

        await TryNotifyApprovalDecisionAsync(itemType, request.ItemID, decision, cancellationToken);

        return Ok(new
        {
            itemType,
            itemId = request.ItemID,
            decision,
            message = result.Messages.FirstOrDefault() ?? "University decision recorded."
        });
    }

    private async Task TryNotifyApprovalDecisionAsync(
        string itemType,
        int itemId,
        string decision,
        CancellationToken cancellationToken)
    {
        var ownerQuery = string.Equals(itemType, "Proposal", StringComparison.OrdinalIgnoreCase)
            ? "SELECT ProposerID AS OwnerID FROM dbo.Modification_Proposal WHERE ProposalID = @ItemID"
            : "SELECT SubmitterID AS OwnerID FROM dbo.Innovation_Initiative WHERE InitiativeID = @ItemID";

        var ownerId = await sqlExecutor.ExecuteScalarAsync<int?>(
            ownerQuery,
            [new SqlParameter("@ItemID", itemId)],
            CommandType.Text,
            cancellationToken);

        if (ownerId is null)
        {
            return;
        }

        await sqlExecutor.ExecuteWithResultAsync(
            "dbo.NotifyApprovalDecision",
            [
                new SqlParameter("@MemberID", ownerId.Value),
                new SqlParameter("@ItemType", itemType),
                new SqlParameter("@ItemID", itemId),
                new SqlParameter("@Decision", decision)
            ],
            CommandType.StoredProcedure,
            cancellationToken);
    }

    private bool TryGetCurrentMemberId(out int memberId) =>
        int.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out memberId);

    private static object ToDbNull(string? value) =>
        string.IsNullOrWhiteSpace(value) ? DBNull.Value : value.Trim();
}
