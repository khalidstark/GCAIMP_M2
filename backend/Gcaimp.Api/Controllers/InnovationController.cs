using System.Data;
using System.Security.Claims;
using System.Text.RegularExpressions;
using Gcaimp.Api.Auth;
using Gcaimp.Api.Data;
using Gcaimp.Api.Models;
using Gcaimp.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.SqlClient;

namespace Gcaimp.Api.Controllers;

/// <summary>
/// Component 4: Innovation Initiatives & Training.
/// </summary>
[Authorize]
[ApiController]
[Route("api/[controller]")]
public sealed partial class InnovationController(
    ISqlExecutor sqlExecutor,
    IWebHostEnvironment environment,
    NotificationService notificationService) : ControllerBase
{
    private const long MaxEvidenceBytes = 10 * 1024 * 1024;

    // Documents, slides, sheets, images and archives. Web pages, scripts and SVG are left out on
    // purpose: uploads are served back from wwwroot, and those types could run code in the browser.
    private static readonly HashSet<string> AllowedEvidenceExtensions = new(StringComparer.OrdinalIgnoreCase)
    {
        ".pdf", ".doc", ".docx", ".ppt", ".pptx", ".xls", ".xlsx", ".csv", ".txt",
        ".png", ".jpg", ".jpeg", ".zip"
    };

    // ---------------------------------------------------------------------------------------------
    // Instructor: course offerings, my initiatives, register an initiative (spec: Initiatives a, e)
    // ---------------------------------------------------------------------------------------------

    /// <summary>The offerings the signed-in instructor teaches in one semester, to pick from when registering.</summary>
    [Authorize(Roles = AppRoles.AcademicInstructor)]
    [HttpGet("offerings/mine")]
    public async Task<IActionResult> GetMyOfferings(
        [FromQuery] int semesterId,
        CancellationToken cancellationToken)
    {
        if (!TryGetCurrentMemberId(out var memberId))
        {
            return Unauthorized();
        }

        if (semesterId <= 0)
        {
            return BadRequest(new ApiErrorResponse(
                "Offerings not loaded.",
                "No semester was chosen.",
                "Choose a semester from the list."));
        }

        var rows = await sqlExecutor.QueryAsync(
            "SELECT * FROM dbo.ViewMyCourseOfferings(@InstructorID, @SemesterID) ORDER BY CourseCode, SectionID",
            [
                new SqlParameter("@InstructorID", memberId),
                new SqlParameter("@SemesterID", semesterId)
            ],
            cancellationToken: cancellationToken);

        return Ok(rows);
    }

    /// <summary>
    /// The initiatives the signed-in instructor submitted or is a member of, with their completion.
    /// ViewMyInitiatives returns one row per role, so a submitter who is also the "Lead" appears
    /// twice; the CTE merges those rows into one and joins their roles ("Submitter, Lead").
    /// </summary>
    [Authorize(Roles = AppRoles.AcademicInstructor)]
    [HttpGet("initiatives/mine")]
    public async Task<IActionResult> GetMyInitiatives(CancellationToken cancellationToken)
    {
        if (!TryGetCurrentMemberId(out var memberId))
        {
            return Unauthorized();
        }

        var rows = await sqlExecutor.QueryAsync(
            """
            WITH mine AS (
                SELECT InitiativeID, STRING_AGG(MyRole, ', ') AS MyRoles
                FROM dbo.ViewMyInitiatives(@MemberID)
                GROUP BY InitiativeID
            )
            SELECT i.InitiativeID,
                   i.Title,
                   i.Status,
                   i.RegistrationDate,
                   i.ImplementationDeadline,
                   i.CourseCode,
                   c.Title AS CourseTitle,
                   i.SectionID,
                   s.Name + ' ' + s.AcademicYear AS Semester,
                   mine.MyRoles,
                   dbo.CalculateInitiativeCompletion(i.InitiativeID) AS CompletionPct
            FROM mine
            JOIN dbo.Innovation_Initiative i ON i.InitiativeID = mine.InitiativeID
            JOIN dbo.Course c ON c.CourseCode = i.CourseCode
            JOIN dbo.Semester s ON s.SemesterID = i.SemesterID
            ORDER BY i.RegistrationDate DESC, i.InitiativeID DESC
            """,
            [new SqlParameter("@MemberID", memberId)],
            cancellationToken: cancellationToken);

        return Ok(rows);
    }

    /// <summary>Registers a new initiative (status Draft) for one of the instructor's own course offerings.</summary>
    [Authorize(Roles = AppRoles.AcademicInstructor)]
    [HttpPost("initiatives")]
    public async Task<IActionResult> RegisterInitiative(
        [FromBody] RegisterInitiativeRequest request,
        CancellationToken cancellationToken)
    {
        if (!TryGetCurrentMemberId(out var memberId))
        {
            return Unauthorized();
        }

        var courseCode = request.CourseCode.Trim();
        var sectionId = request.SectionID.Trim();

        // The stored procedure checks that the offering exists, but not who teaches it.
        var offeringRows = await sqlExecutor.QueryAsync(
            """
            SELECT InstructorID
            FROM dbo.Course_Offering
            WHERE CourseCode = @CourseCode AND SemesterID = @SemesterID AND SectionID = @SectionID
            """,
            [
                new SqlParameter("@CourseCode", courseCode),
                new SqlParameter("@SemesterID", request.SemesterID),
                new SqlParameter("@SectionID", sectionId)
            ],
            cancellationToken: cancellationToken);

        if (offeringRows.Count == 0)
        {
            return BadRequest(new ApiErrorResponse(
                "Initiative not registered.",
                $"There is no offering of {courseCode}, section {sectionId}, in the chosen semester.",
                "Choose the semester first, then pick one of your offerings from the list."));
        }

        if (Convert.ToInt32(offeringRows[0]["InstructorID"]) != memberId)
        {
            return StatusCode(StatusCodes.Status403Forbidden, new ApiErrorResponse(
                "Initiative not registered.",
                $"You do not teach {courseCode}, section {sectionId}, in this semester.",
                "Register initiatives only for course offerings you teach."));
        }

        // The initiative belongs to the submitter's own faculty.
        var facultyId = await sqlExecutor.ExecuteScalarAsync<int?>(
            "SELECT FacultyID FROM dbo.Academic_Member WHERE MemberID = @MemberID",
            [new SqlParameter("@MemberID", memberId)],
            CommandType.Text,
            cancellationToken);

        if (facultyId is null)
        {
            return BadRequest(new ApiErrorResponse(
                "Initiative not registered.",
                "Your account is not linked to a faculty, so no dean could approve the initiative.",
                "Ask a System Admin to set your faculty, then try again."));
        }

        SqlExecutionResult result;
        try
        {
            result = await sqlExecutor.ExecuteWithResultAsync(
                "dbo.RegisterInnovationInitiative",
                [
                    new SqlParameter("@SubmitterID", memberId),
                    new SqlParameter("@FacultyID", facultyId.Value),
                    new SqlParameter("@Title", request.Title.Trim()),
                    new SqlParameter("@Description", ToDbNull(request.Description)),
                    new SqlParameter("@Motivation", ToDbNull(request.Motivation)),
                    new SqlParameter("@CourseCode", courseCode),
                    new SqlParameter("@SemesterID", request.SemesterID),
                    new SqlParameter("@SectionID", sectionId),
                    new SqlParameter("@TargetStartSemesterID", request.TargetStartSemesterID),
                    new SqlParameter("@ImplementationDeadline", SqlDbType.Date) { Value = ToDbDate(request.ImplementationDeadline) },
                    new SqlParameter("@AssessmentID", (object?)request.AssessmentID ?? DBNull.Value)
                ],
                CommandType.StoredProcedure,
                cancellationToken);
        }
        catch (SqlException ex)
        {
            return BadRequest(new ApiErrorResponse(
                "Initiative not registered.",
                ex.Message,
                "Check the values you entered and try again."));
        }

        if (result.ErrorMessage is not null)
        {
            return BadRequest(new ApiErrorResponse(
                "Initiative not registered.",
                result.ErrorMessage,
                "Fix the field named in the reason and submit again."));
        }

        // The procedure reports the new ID only in its message: "... New InitiativeID = 7".
        var message = result.Messages.LastOrDefault() ?? "Initiative registered as Draft.";
        var match = NewInitiativeIdPattern().Match(message);
        int? initiativeId = match.Success ? int.Parse(match.Groups[1].Value) : null;

        return Created(
            initiativeId is null ? string.Empty : $"/api/innovation/initiatives/{initiativeId}",
            new { initiativeId, message });
    }

    // ---------------------------------------------------------------------------------------------
    // Initiative detail and milestones (spec: Initiatives b, e)
    // ---------------------------------------------------------------------------------------------

    /// <summary>
    /// One initiative with its milestones, evidence, latest decision and completion. Visible to its team (the submitter and
    /// assigned members) and to the dean of its faculty. canEdit tells the page whether to show the
    /// milestone buttons: only an instructor on the team may change milestones.
    /// </summary>
    [HttpGet("initiatives/{initiativeId:int}")]
    public async Task<IActionResult> GetInitiative(int initiativeId, CancellationToken cancellationToken)
    {
        if (!TryGetCurrentMemberId(out var memberId))
        {
            return Unauthorized();
        }

        var access = await LoadAccessAsync(initiativeId, memberId, cancellationToken);
        if (access is null)
        {
            return InitiativeNotFound(initiativeId);
        }

        var isFacultyDean = User.IsInRole(AppRoles.Dean) && access.DeanId == memberId;
        if (!access.IsOnTeam && !isFacultyDean)
        {
            return StatusCode(StatusCodes.Status403Forbidden, new ApiErrorResponse(
                "Access denied.",
                "Only the initiative's team and the dean of its faculty can open it.",
                "Open one of the initiatives listed under My initiatives."));
        }

        var header = await sqlExecutor.QueryAsync(
            """
            SELECT i.InitiativeID,
                   i.Title,
                   i.Description,
                   i.Motivation,
                   i.Status,
                   i.RegistrationDate,
                   i.ImplementationDeadline,
                   i.CourseCode,
                   c.Title AS CourseTitle,
                   i.SectionID,
                   s.Name + ' ' + s.AcademicYear AS Semester,
                   ts.Name + ' ' + ts.AcademicYear AS TargetStartSemester,
                   f.Name AS FacultyName,
                   sub.FullName AS SubmitterName,
                   i.AssessmentID
            FROM dbo.Innovation_Initiative i
            JOIN dbo.Course c ON c.CourseCode = i.CourseCode
            JOIN dbo.Semester s ON s.SemesterID = i.SemesterID
            JOIN dbo.Semester ts ON ts.SemesterID = i.TargetStartSemesterID
            JOIN dbo.Faculty f ON f.FacultyID = i.FacultyID
            JOIN dbo.Academic_Member sub ON sub.MemberID = i.SubmitterID
            WHERE i.InitiativeID = @InitiativeID
            """,
            [new SqlParameter("@InitiativeID", initiativeId)],
            cancellationToken: cancellationToken);

        var milestones = await sqlExecutor.QueryAsync(
            "SELECT * FROM dbo.ViewInitiativeProgress(@InitiativeID) ORDER BY SeqNo",
            [new SqlParameter("@InitiativeID", initiativeId)],
            cancellationToken: cancellationToken);

        var evidence = await sqlExecutor.QueryAsync(
            "SELECT * FROM dbo.ViewInitiativeEvidence(@InitiativeID) ORDER BY UploadDate DESC, EvidenceID DESC",
            [new SqlParameter("@InitiativeID", initiativeId)],
            cancellationToken: cancellationToken);

        // The most recent decision on this initiative (dean or university), so a returned
        // initiative shows why it came back. Null when nobody has decided yet.
        var latestDecision = await sqlExecutor.QueryAsync(
            """
            SELECT TOP 1 ar.Decision, ar.DecisionLevel, ar.DecisionDate, ar.Comments, am.FullName AS DeciderName
            FROM dbo.Approval_Record ar
            JOIN dbo.Academic_Member am ON am.MemberID = ar.DeciderID
            WHERE ar.InitiativeID = @InitiativeID
            ORDER BY ar.DecisionDate DESC, ar.ApprovalID DESC
            """,
            [new SqlParameter("@InitiativeID", initiativeId)],
            cancellationToken: cancellationToken);

        var completionPct = await sqlExecutor.ExecuteScalarAsync<decimal?>(
            "SELECT dbo.CalculateInitiativeCompletion(@InitiativeID)",
            [new SqlParameter("@InitiativeID", initiativeId)],
            CommandType.Text,
            cancellationToken);

        return Ok(new
        {
            initiative = header[0],
            milestones,
            evidence,
            latestDecision = latestDecision.Count > 0 ? latestDecision[0] : null,
            completionPct = completionPct ?? 0,
            canEdit = access.IsOnTeam && User.IsInRole(AppRoles.AcademicInstructor)
        });
    }

    [Authorize(Roles = AppRoles.AcademicInstructor)]
    [HttpPost("initiatives/{initiativeId:int}/milestones")]
    public async Task<IActionResult> AddMilestone(
        int initiativeId,
        [FromBody] AddMilestoneRequest request,
        CancellationToken cancellationToken)
    {
        var denied = await RequireTeamMemberAsync(initiativeId, "Milestone not added.", cancellationToken);
        if (denied is not null)
        {
            return denied;
        }

        var result = await sqlExecutor.ExecuteWithResultAsync(
            "dbo.AddMilestone",
            [
                new SqlParameter("@InitiativeID", initiativeId),
                new SqlParameter("@Title", request.Title.Trim()),
                new SqlParameter("@Description", ToDbNull(request.Description)),
                new SqlParameter("@DueDate", SqlDbType.Date) { Value = ToDbDate(request.DueDate) }
            ],
            CommandType.StoredProcedure,
            cancellationToken);

        if (result.ErrorMessage is not null)
        {
            return BadRequest(new ApiErrorResponse(
                "Milestone not added.",
                result.ErrorMessage,
                "Give the milestone a title and a due date, then try again."));
        }

        // The procedure reports the new number only in its message: "... New SeqNo = 3".
        var message = result.Messages.LastOrDefault() ?? "Milestone added.";
        var match = NewSeqNoPattern().Match(message);
        int? seqNo = match.Success ? int.Parse(match.Groups[1].Value) : null;

        return Created($"/api/innovation/initiatives/{initiativeId}", new { initiativeId, seqNo, message });
    }

    [Authorize(Roles = AppRoles.AcademicInstructor)]
    [HttpPost("initiatives/{initiativeId:int}/milestones/{seqNo:int}/complete")]
    public async Task<IActionResult> CompleteMilestone(
        int initiativeId,
        int seqNo,
        [FromBody] CompleteMilestoneRequest? request,
        CancellationToken cancellationToken)
    {
        var denied = await RequireTeamMemberAsync(initiativeId, "Milestone not completed.", cancellationToken);
        if (denied is not null)
        {
            return denied;
        }

        var completionDate = request?.CompletionDate ?? DateOnly.FromDateTime(DateTime.Today);

        var result = await sqlExecutor.ExecuteWithResultAsync(
            "dbo.CompleteMilestone",
            [
                new SqlParameter("@InitiativeID", initiativeId),
                new SqlParameter("@SeqNo", seqNo),
                new SqlParameter("@CompletionDate", SqlDbType.Date) { Value = ToDbDate(completionDate) }
            ],
            CommandType.StoredProcedure,
            cancellationToken);

        if (result.ErrorMessage is not null)
        {
            return BadRequest(new ApiErrorResponse(
                "Milestone not completed.",
                result.ErrorMessage,
                "Pick a milestone that is not completed yet, with a completion date of today or earlier."));
        }

        return Ok(new { initiativeId, seqNo, message = result.Messages.LastOrDefault() ?? "Milestone completed." });
    }

    // ---------------------------------------------------------------------------------------------
    // Evidence (spec: Initiatives c)
    // ---------------------------------------------------------------------------------------------

    /// <summary>
    /// Adds evidence to an initiative: either an uploaded file, saved under wwwroot/uploads/evidence,
    /// or a link. Either way UploadEvidence stores the resulting path or URL.
    /// </summary>
    [Authorize(Roles = AppRoles.AcademicInstructor)]
    [HttpPost("initiatives/{initiativeId:int}/evidence")]
    [RequestSizeLimit(MaxEvidenceBytes + 1024 * 1024)]
    public async Task<IActionResult> UploadEvidence(
        int initiativeId,
        [FromForm] UploadEvidenceRequest request,
        CancellationToken cancellationToken)
    {
        const string failure = "Evidence not uploaded.";

        var denied = await RequireTeamMemberAsync(initiativeId, failure, cancellationToken);
        if (denied is not null)
        {
            return denied;
        }

        var file = request.File is { Length: > 0 } ? request.File : null;
        var url = string.IsNullOrWhiteSpace(request.Url) ? null : request.Url.Trim();

        if (file is null && url is null)
        {
            return BadRequest(new ApiErrorResponse(
                failure,
                "No file was attached and no link was given.",
                "Choose a file to upload, or paste a link to the evidence."));
        }

        if (file is not null && url is not null)
        {
            return BadRequest(new ApiErrorResponse(
                failure,
                "Both a file and a link were given.",
                "Send either a file or a link, one at a time."));
        }

        string filePathOrUrl;
        string? savedPath = null;

        if (url is not null)
        {
            if (!Uri.TryCreate(url, UriKind.Absolute, out var uri) ||
                (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps))
            {
                return BadRequest(new ApiErrorResponse(
                    failure,
                    $"'{url}' is not a web link.",
                    "Paste a full link that starts with https:// (or http://)."));
            }

            filePathOrUrl = uri.ToString();
        }
        else
        {
            if (file!.Length > MaxEvidenceBytes)
            {
                return BadRequest(new ApiErrorResponse(
                    failure,
                    "The file is larger than 10 MB.",
                    "Compress the file or upload it elsewhere and paste a link instead."));
            }

            var extension = Path.GetExtension(file.FileName);
            if (string.IsNullOrEmpty(extension) || !AllowedEvidenceExtensions.Contains(extension))
            {
                return BadRequest(new ApiErrorResponse(
                    failure,
                    $"Files of type '{extension}' are not accepted.",
                    $"Upload one of: {string.Join(", ", AllowedEvidenceExtensions)}."));
            }

            // The stored name is generated, so a user-chosen file name can never reach the disk path.
            var webRoot = environment.WebRootPath ?? Path.Combine(environment.ContentRootPath, "wwwroot");
            var folder = Path.Combine(webRoot, "uploads", "evidence");
            Directory.CreateDirectory(folder);

            var fileName = $"initiative-{initiativeId}-{Guid.NewGuid():N}{extension.ToLowerInvariant()}";
            savedPath = Path.Combine(folder, fileName);
            await using (var stream = System.IO.File.Create(savedPath))
            {
                await file.CopyToAsync(stream, cancellationToken);
            }

            filePathOrUrl = $"/uploads/evidence/{fileName}";
        }

        var result = await sqlExecutor.ExecuteWithResultAsync(
            "dbo.UploadEvidence",
            [
                new SqlParameter("@InitiativeID", initiativeId),
                new SqlParameter("@MilestoneSeqNo", (object?)request.MilestoneSeqNo ?? DBNull.Value),
                new SqlParameter("@Title", request.Title.Trim()),
                new SqlParameter("@ArtifactType", ToDbNull(request.ArtifactType)),
                new SqlParameter("@FilePathOrURL", filePathOrUrl),
                new SqlParameter("@Description", ToDbNull(request.Description))
            ],
            CommandType.StoredProcedure,
            cancellationToken);

        if (result.ErrorMessage is not null)
        {
            // Nothing points at the file now, so do not leave it behind.
            if (savedPath is not null)
            {
                System.IO.File.Delete(savedPath);
            }

            return BadRequest(new ApiErrorResponse(
                failure,
                result.ErrorMessage,
                "Give the evidence a title, and link it to one of this initiative's milestones or to none."));
        }

        // The procedure reports the new ID only in its message: "..., new EvidenceID 4."
        var message = result.Messages.LastOrDefault() ?? "Evidence uploaded.";
        var match = NewEvidenceIdPattern().Match(message);
        int? evidenceId = match.Success ? int.Parse(match.Groups[1].Value) : null;

        return Created($"/api/innovation/initiatives/{initiativeId}", new { initiativeId, evidenceId, filePathOrUrl, message });
    }

    // ---------------------------------------------------------------------------------------------
    // Request approval (spec: Initiatives d)
    // ---------------------------------------------------------------------------------------------

    /// <summary>
    /// Sends a Draft or Returned initiative to the dean of its faculty: RequestInitiativeApproval
    /// moves it to "Pending Approval", where it appears in the dean's approvals list.
    /// </summary>
    [Authorize(Roles = AppRoles.AcademicInstructor)]
    [HttpPost("initiatives/{initiativeId:int}/request-approval")]
    public async Task<IActionResult> RequestApproval(int initiativeId, CancellationToken cancellationToken)
    {
        const string failure = "Approval not requested.";

        var denied = await RequireTeamMemberAsync(initiativeId, failure, cancellationToken);
        if (denied is not null)
        {
            return denied;
        }

        TryGetCurrentMemberId(out var memberId);

        var result = await sqlExecutor.ExecuteWithResultAsync(
            "dbo.RequestInitiativeApproval",
            [
                new SqlParameter("@InitiativeID", initiativeId),
                new SqlParameter("@MemberID", memberId)
            ],
            CommandType.StoredProcedure,
            cancellationToken);

        if (result.ErrorMessage is not null)
        {
            return BadRequest(new ApiErrorResponse(
                failure,
                result.ErrorMessage,
                "Only a Draft or Returned initiative can be sent. If it was returned, update it first, then request approval again."));
        }

        return Ok(new { initiativeId, message = result.Messages.LastOrDefault() ?? "Initiative sent to the dean for approval." });
    }

    // ---------------------------------------------------------------------------------------------
    // Dean decisions (spec: Initiatives f)
    // ---------------------------------------------------------------------------------------------

    /// <summary>The initiatives of the dean's faculty that wait for the dean's decision.</summary>
    [Authorize(Roles = AppRoles.Dean)]
    [HttpGet("approvals/pending")]
    public async Task<IActionResult> GetPendingInitiatives(CancellationToken cancellationToken)
    {
        if (!TryGetCurrentMemberId(out var deanId))
        {
            return Unauthorized();
        }

        // ViewFacultyPendingApprovals lists proposals too; those are decided in Curriculum (Component 3).
        var rows = await sqlExecutor.QueryAsync(
            """
            SELECT p.ItemID AS InitiativeID,
                   p.Title,
                   p.Submitter,
                   p.SubmissionDate AS RegistrationDate,
                   i.CourseCode,
                   c.Title AS CourseTitle,
                   i.SectionID,
                   s.Name + ' ' + s.AcademicYear AS Semester,
                   dbo.CalculateInitiativeCompletion(p.ItemID) AS CompletionPct
            FROM dbo.ViewFacultyPendingApprovals(@DeanID) p
            JOIN dbo.Innovation_Initiative i ON i.InitiativeID = p.ItemID
            JOIN dbo.Course c ON c.CourseCode = i.CourseCode
            JOIN dbo.Semester s ON s.SemesterID = i.SemesterID
            WHERE p.ItemType = 'Initiative'
            ORDER BY p.SubmissionDate DESC, p.ItemID DESC
            """,
            [new SqlParameter("@DeanID", deanId)],
            cancellationToken: cancellationToken);

        return Ok(rows);
    }

    /// <summary>
    /// Records the dean's decision on a pending initiative. Approved, Rejected and Returned go
    /// through DecideOnInitiative; Escalated goes through EscalateToUniversity, which hands the
    /// initiative to University Management. Either way the submitter is then notified.
    /// </summary>
    [Authorize(Roles = AppRoles.Dean)]
    [HttpPost("initiatives/{initiativeId:int}/decide")]
    public async Task<IActionResult> DecideOnInitiative(
        int initiativeId,
        [FromBody] InitiativeDecisionRequest request,
        CancellationToken cancellationToken)
    {
        const string failure = "Decision not recorded.";

        if (!TryGetCurrentMemberId(out var deanId))
        {
            return Unauthorized();
        }

        var decision = request.Decision.Trim();
        if (decision is not ("Approved" or "Rejected" or "Returned" or "Escalated"))
        {
            return BadRequest(new ApiErrorResponse(
                failure,
                $"'{decision}' is not a decision.",
                "Choose Approved, Rejected, Returned or Escalated."));
        }

        // Both procedures check that the caller is the dean of the initiative's faculty and that
        // the initiative is Pending Approval.
        var result = decision == "Escalated"
            ? await sqlExecutor.ExecuteWithResultAsync(
                "dbo.EscalateToUniversity",
                [
                    new SqlParameter("@InitiativeID", initiativeId),
                    new SqlParameter("@DeanID", deanId),
                    new SqlParameter("@Comments", ToDbNull(request.Comments))
                ],
                CommandType.StoredProcedure,
                cancellationToken)
            : await sqlExecutor.ExecuteWithResultAsync(
                "dbo.DecideOnInitiative",
                [
                    new SqlParameter("@InitiativeID", initiativeId),
                    new SqlParameter("@DeanID", deanId),
                    new SqlParameter("@Decision", decision),
                    new SqlParameter("@Comments", ToDbNull(request.Comments))
                ],
                CommandType.StoredProcedure,
                cancellationToken);

        if (result.ErrorMessage is not null)
        {
            return BadRequest(new ApiErrorResponse(
                failure,
                result.ErrorMessage,
                "Refresh the list: only initiatives of your faculty that are still Pending Approval can be decided."));
        }

        // Component 5 (Notifications a): tell the submitter. The decision is already saved, so a
        // failed notification is reported in the reply instead of undoing the decision.
        var notified = false;
        try
        {
            var notification = await notificationService.NotifyDecisionAsync("Initiative", initiativeId, decision, cancellationToken);
            notified = notification is { ErrorMessage: null };
        }
        catch (SqlException)
        {
            notified = false;
        }

        var message = result.Messages.LastOrDefault() ?? $"Initiative {initiativeId} was {decision}.";
        return Ok(new
        {
            initiativeId,
            decision,
            notified,
            message = notified ? $"{message} The submitter was notified." : message
        });
    }

    // ---------------------------------------------------------------------------------------------
    // Training: tools, upcoming sessions, registration (spec: Training b, c). Open to every member.
    // ---------------------------------------------------------------------------------------------

    [HttpGet("tools")]
    public async Task<IActionResult> GetTools(CancellationToken cancellationToken)
    {
        var rows = await sqlExecutor.QueryAsync(
            "SELECT ToolID, Name, Description, Category, Status FROM dbo.Tool ORDER BY ToolID",
            cancellationToken: cancellationToken);
        return Ok(rows);
    }

    /// <summary>
    /// The upcoming sessions of one tool, from ViewAvailableTrainingSessions, with the session's
    /// details and whether the signed-in member is registered. The meeting link of an online
    /// session is only given to members registered for it.
    /// </summary>
    [HttpGet("tools/{toolId:int}/sessions")]
    public async Task<IActionResult> GetToolSessions(int toolId, CancellationToken cancellationToken)
    {
        if (!TryGetCurrentMemberId(out var memberId))
        {
            return Unauthorized();
        }

        var toolExists = await sqlExecutor.ExecuteScalarAsync<int?>(
            "SELECT 1 FROM dbo.Tool WHERE ToolID = @ToolID",
            [new SqlParameter("@ToolID", toolId)],
            CommandType.Text,
            cancellationToken);

        if (toolExists is null)
        {
            return NotFound(new ApiErrorResponse(
                "Tool not found.",
                $"No tool exists with ID {toolId}.",
                "Pick a tool from the list."));
        }

        var rows = await sqlExecutor.QueryAsync(
            """
            SELECT a.SessionID,
                   a.Title,
                   a.SessionDate,
                   a.Mode,
                   a.Trainer,
                   a.RemainingSeats,
                   ts.Topic,
                   ts.DurationMinutes,
                   ts.Capacity,
                   o.Platform,
                   CASE WHEN me.MemberID IS NOT NULL THEN o.MeetingLink END AS MeetingLink,
                   p.Venue,
                   p.Campus,
                   CASE WHEN me.MemberID IS NOT NULL THEN 1 ELSE 0 END AS IsRegistered
            FROM dbo.ViewAvailableTrainingSessions(@ToolID) a
            JOIN dbo.Training_Session ts ON ts.SessionID = a.SessionID
            LEFT JOIN dbo.Online_Training o ON o.SessionID = a.SessionID
            LEFT JOIN dbo.In_Person_Training p ON p.SessionID = a.SessionID
            LEFT JOIN dbo.Session_Attendance me ON me.SessionID = a.SessionID AND me.MemberID = @MemberID
            ORDER BY a.SessionDate, a.SessionID
            """,
            [
                new SqlParameter("@ToolID", toolId),
                new SqlParameter("@MemberID", memberId)
            ],
            cancellationToken: cancellationToken);

        return Ok(rows);
    }

    /// <summary>The signed-in member's training sessions, with whether each can still be cancelled.</summary>
    [HttpGet("training/mine")]
    public async Task<IActionResult> GetMyTraining(CancellationToken cancellationToken)
    {
        if (!TryGetCurrentMemberId(out var memberId))
        {
            return Unauthorized();
        }

        // CanCancel mirrors CancelTrainingRegistration: only a Scheduled session after today.
        var rows = await sqlExecutor.QueryAsync(
            """
            SELECT h.*,
                   CASE WHEN h.Status = 'Scheduled' AND h.SessionDate > CAST(GETDATE() AS DATE) THEN 1 ELSE 0 END AS CanCancel
            FROM dbo.ViewMyTrainingHistory(@MemberID) h
            ORDER BY h.SessionDate DESC, h.SessionID DESC
            """,
            [new SqlParameter("@MemberID", memberId)],
            cancellationToken: cancellationToken);

        return Ok(rows);
    }

    [HttpPost("training/sessions/{sessionId:int}/register")]
    public async Task<IActionResult> RegisterForTraining(int sessionId, CancellationToken cancellationToken)
    {
        if (!TryGetCurrentMemberId(out var memberId))
        {
            return Unauthorized();
        }

        var result = await sqlExecutor.ExecuteWithResultAsync(
            "dbo.RegisterForTraining",
            [
                new SqlParameter("@SessionID", sessionId),
                new SqlParameter("@MemberID", memberId)
            ],
            CommandType.StoredProcedure,
            cancellationToken);

        if (result.ErrorMessage is not null)
        {
            return BadRequest(new ApiErrorResponse(
                "Registration failed.",
                result.ErrorMessage,
                "Refresh the sessions and pick an upcoming session that still has free seats."));
        }

        return Ok(new { sessionId, message = result.Messages.LastOrDefault() ?? "Registered for the session." });
    }

    [HttpDelete("training/sessions/{sessionId:int}/register")]
    public async Task<IActionResult> CancelTrainingRegistration(int sessionId, CancellationToken cancellationToken)
    {
        if (!TryGetCurrentMemberId(out var memberId))
        {
            return Unauthorized();
        }

        var result = await sqlExecutor.ExecuteWithResultAsync(
            "dbo.CancelTrainingRegistration",
            [
                new SqlParameter("@SessionID", sessionId),
                new SqlParameter("@MemberID", memberId)
            ],
            CommandType.StoredProcedure,
            cancellationToken);

        if (result.ErrorMessage is not null)
        {
            return BadRequest(new ApiErrorResponse(
                "Registration not cancelled.",
                result.ErrorMessage,
                "Only a registration for a scheduled session after today can be cancelled."));
        }

        return Ok(new { sessionId, message = result.Messages.LastOrDefault() ?? "Registration cancelled." });
    }

    // ---------------------------------------------------------------------------------------------
    // Dean: schedule a training session (spec: Training a)
    // ---------------------------------------------------------------------------------------------

    [Authorize(Roles = AppRoles.Dean)]
    [HttpPost("training/sessions")]
    public async Task<IActionResult> ScheduleTrainingSession(
        [FromBody] ScheduleTrainingRequest request,
        CancellationToken cancellationToken)
    {
        const string failure = "Session not scheduled.";

        var mode = request.Mode.Trim();
        var online = mode == "Online";

        // The meeting link is shown to registered members as a clickable link, so only web links are kept.
        var meetingLink = string.IsNullOrWhiteSpace(request.MeetingLink) ? null : request.MeetingLink.Trim();
        if (online && meetingLink is not null &&
            !(Uri.TryCreate(meetingLink, UriKind.Absolute, out var uri) &&
              (uri.Scheme == Uri.UriSchemeHttp || uri.Scheme == Uri.UriSchemeHttps)))
        {
            return BadRequest(new ApiErrorResponse(
                failure,
                $"'{meetingLink}' is not a web link.",
                "Paste the full meeting link, starting with https://, or leave it empty."));
        }

        // Only the fields of the chosen mode are sent, so stale values from the other mode are dropped.
        var result = await sqlExecutor.ExecuteWithResultAsync(
            "dbo.ScheduleTrainingSession",
            [
                new SqlParameter("@ToolID", request.ToolID),
                new SqlParameter("@Title", request.Title.Trim()),
                new SqlParameter("@Topic", ToDbNull(request.Topic)),
                new SqlParameter("@Description", ToDbNull(request.Description)),
                new SqlParameter("@SessionDate", SqlDbType.Date) { Value = ToDbDate(request.SessionDate) },
                new SqlParameter("@DurationMinutes", (object?)request.DurationMinutes ?? DBNull.Value),
                new SqlParameter("@Trainer", ToDbNull(request.Trainer)),
                new SqlParameter("@Capacity", request.Capacity),
                new SqlParameter("@Mode", mode),
                new SqlParameter("@Platform", online ? ToDbNull(request.Platform) : DBNull.Value),
                new SqlParameter("@MeetingLink", online ? (object?)meetingLink ?? DBNull.Value : DBNull.Value),
                new SqlParameter("@RecordingAvailable", online && request.RecordingAvailable),
                new SqlParameter("@Venue", online ? DBNull.Value : ToDbNull(request.Venue)),
                new SqlParameter("@Campus", online ? DBNull.Value : ToDbNull(request.Campus)),
                new SqlParameter("@RequiredEquipment", online ? DBNull.Value : ToDbNull(request.RequiredEquipment))
            ],
            CommandType.StoredProcedure,
            cancellationToken);

        if (result.ErrorMessage is not null)
        {
            return BadRequest(new ApiErrorResponse(
                failure,
                result.ErrorMessage,
                "Fix the field named in the reason and schedule the session again."));
        }

        // The procedure reports the new ID only in its message: "..., new SessionID 6."
        var message = result.Messages.LastOrDefault() ?? "Training session scheduled.";
        var match = NewSessionIdPattern().Match(message);
        int? sessionId = match.Success ? int.Parse(match.Groups[1].Value) : null;

        return Created($"/api/innovation/tools/{request.ToolID}/sessions", new { sessionId, toolId = request.ToolID, message });
    }

    // ---------------------------------------------------------------------------------------------
    // Older read-only endpoints. They show data owned by other components and are reviewed in step 9.
    // ---------------------------------------------------------------------------------------------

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

    [HttpGet("tools/adoption-report")]
    public async Task<IActionResult> GetToolAdoptionReport(CancellationToken cancellationToken)
    {
        var rows = await sqlExecutor.QueryAsync(
            "SELECT * FROM dbo.GetToolAdoptionReport()",
            cancellationToken: cancellationToken);
        return Ok(rows);
    }

    // ---------------------------------------------------------------------------------------------
    // Helpers
    // ---------------------------------------------------------------------------------------------

    [GeneratedRegex(@"InitiativeID\s*=\s*(\d+)")]
    private static partial Regex NewInitiativeIdPattern();

    [GeneratedRegex(@"SeqNo\s*=\s*(\d+)")]
    private static partial Regex NewSeqNoPattern();

    [GeneratedRegex(@"EvidenceID\s+(\d+)")]
    private static partial Regex NewEvidenceIdPattern();

    [GeneratedRegex(@"SessionID\s+(\d+)")]
    private static partial Regex NewSessionIdPattern();

    /// <summary>Who an initiative belongs to, as far as access checks need to know.</summary>
    private sealed record InitiativeAccess(int? DeanId, bool IsOnTeam);

    /// <summary>
    /// Loads the dean of the initiative's faculty and whether the member is on the initiative's team
    /// (its submitter or an assigned member). Null when the initiative does not exist.
    /// </summary>
    private async Task<InitiativeAccess?> LoadAccessAsync(int initiativeId, int memberId, CancellationToken cancellationToken)
    {
        var rows = await sqlExecutor.QueryAsync(
            """
            SELECT f.DeanID,
                   CASE WHEN i.SubmitterID = @MemberID
                          OR EXISTS (SELECT 1 FROM dbo.Initiative_Member im
                                     WHERE im.InitiativeID = i.InitiativeID AND im.MemberID = @MemberID)
                        THEN 1 ELSE 0 END AS IsOnTeam
            FROM dbo.Innovation_Initiative i
            JOIN dbo.Faculty f ON f.FacultyID = i.FacultyID
            WHERE i.InitiativeID = @InitiativeID
            """,
            [
                new SqlParameter("@InitiativeID", initiativeId),
                new SqlParameter("@MemberID", memberId)
            ],
            cancellationToken: cancellationToken);

        if (rows.Count == 0)
        {
            return null;
        }

        var row = rows[0];
        return new InitiativeAccess(
            row["DeanID"] is null ? null : Convert.ToInt32(row["DeanID"]),
            Convert.ToInt32(row["IsOnTeam"]) == 1);
    }

    /// <summary>
    /// The stored procedures that change an initiative do not check who calls them, so every such
    /// endpoint calls this first. Returns an error result, or null when the member may go ahead.
    /// </summary>
    private async Task<IActionResult?> RequireTeamMemberAsync(int initiativeId, string failure, CancellationToken cancellationToken)
    {
        if (!TryGetCurrentMemberId(out var memberId))
        {
            return Unauthorized();
        }

        var access = await LoadAccessAsync(initiativeId, memberId, cancellationToken);
        if (access is null)
        {
            return InitiativeNotFound(initiativeId);
        }

        if (!access.IsOnTeam)
        {
            return StatusCode(StatusCodes.Status403Forbidden, new ApiErrorResponse(
                failure,
                "Only the initiative's submitter and its assigned members can change it.",
                "Open one of your own initiatives under My initiatives."));
        }

        return null;
    }

    private NotFoundObjectResult InitiativeNotFound(int initiativeId) =>
        NotFound(new ApiErrorResponse(
            "Initiative not found.",
            $"No initiative exists with ID {initiativeId}.",
            "Refresh the list and pick an initiative from it."));

    private bool TryGetCurrentMemberId(out int memberId) =>
        int.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out memberId);

    private static object ToDbNull(string? value) =>
        string.IsNullOrWhiteSpace(value) ? DBNull.Value : value.Trim();

    private static object ToDbDate(DateOnly? value) =>
        value is null ? DBNull.Value : value.Value.ToDateTime(TimeOnly.MinValue);
}
