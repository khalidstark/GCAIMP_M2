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
public sealed class MembersController(ISqlExecutor sqlExecutor, AuthService authService) : ControllerBase
{
    [Authorize(Roles = AppRoles.SystemAdmin)]
    [HttpGet]
    public async Task<IActionResult> ListMembers(CancellationToken cancellationToken)
    {
        var rows = await sqlExecutor.QueryAsync(
            """
            SELECT m.MemberID, m.FullName, m.UniversityIDNo, m.Email, m.Phone,
                   m.AcademicRank, m.EmploymentStatus, m.AccountStatus,
                   m.FacultyID, f.Name AS FacultyName,
                   ua.ProfilePictureUrl,
                   CASE WHEN sa.MemberID IS NOT NULL THEN 1 ELSE 0 END AS IsSystemAdmin,
                   CASE WHEN ai.MemberID IS NOT NULL THEN 1 ELSE 0 END AS IsInstructor,
                   CASE WHEN ta.MemberID IS NOT NULL THEN 1 ELSE 0 END AS IsTa,
                   CASE WHEN d.MemberID  IS NOT NULL THEN 1 ELSE 0 END AS IsDean,
                   CASE WHEN um.MemberID IS NOT NULL THEN 1 ELSE 0 END AS IsManagement,
                   CASE WHEN cr.MemberID IS NOT NULL THEN 1 ELSE 0 END AS IsReviewer
            FROM dbo.Academic_Member m
            LEFT JOIN dbo.Faculty f ON f.FacultyID = m.FacultyID
            LEFT JOIN dbo.User_Account ua ON ua.MemberID = m.MemberID
            LEFT JOIN dbo.System_Admin sa ON sa.MemberID = m.MemberID
            LEFT JOIN dbo.Academic_Instructor ai ON ai.MemberID = m.MemberID
            LEFT JOIN dbo.Teaching_Assistant ta ON ta.MemberID = m.MemberID
            LEFT JOIN dbo.Dean d ON d.MemberID = m.MemberID
            LEFT JOIN dbo.University_Management um ON um.MemberID = m.MemberID
            LEFT JOIN dbo.Curriculum_Reviewer cr ON cr.MemberID = m.MemberID
            ORDER BY m.MemberID
            """,
            cancellationToken: cancellationToken);

        var members = rows.Select(row =>
        {
            var roles = new List<string>();
            if (Convert.ToInt32(row["IsSystemAdmin"]) == 1) roles.Add(AppRoles.SystemAdmin);
            if (Convert.ToInt32(row["IsInstructor"]) == 1) roles.Add(AppRoles.AcademicInstructor);
            if (Convert.ToInt32(row["IsTa"]) == 1) roles.Add(AppRoles.TeachingAssistant);
            if (Convert.ToInt32(row["IsDean"]) == 1) roles.Add(AppRoles.Dean);
            if (Convert.ToInt32(row["IsManagement"]) == 1) roles.Add(AppRoles.UniversityManagement);
            if (Convert.ToInt32(row["IsReviewer"]) == 1) roles.Add(AppRoles.CurriculumReviewer);

            return new
            {
                memberId = Convert.ToInt32(row["MemberID"]),
                fullName = row["FullName"],
                universityIdNo = row["UniversityIDNo"],
                email = row["Email"],
                phone = row["Phone"],
                academicRank = row["AcademicRank"],
                employmentStatus = row["EmploymentStatus"],
                accountStatus = row["AccountStatus"],
                facultyId = row["FacultyID"],
                facultyName = row["FacultyName"],
                profilePictureUrl = row["ProfilePictureUrl"],
                roles
            };
        });

        return Ok(members);
    }

    [AllowAnonymous]
    [HttpGet("faculties")]
    public async Task<IActionResult> GetFaculties(CancellationToken cancellationToken)
    {
        var rows = await sqlExecutor.QueryAsync(
            "SELECT FacultyID, Name FROM dbo.Faculty ORDER BY FacultyID",
            cancellationToken: cancellationToken);
        return Ok(rows);
    }

    [Authorize(Roles = AppRoles.SystemAdmin)]
    [HttpGet("instructors")]
    public async Task<IActionResult> GetInstructors(CancellationToken cancellationToken)
    {
        var rows = await sqlExecutor.QueryAsync(
            """
            SELECT m.MemberID, m.FullName, m.UniversityIDNo, ai.ResearchArea, ai.OfficeLocation, ai.TeachingLoad
            FROM dbo.Academic_Instructor ai
            INNER JOIN dbo.Academic_Member m ON m.MemberID = ai.MemberID
            ORDER BY m.FullName
            """,
            cancellationToken: cancellationToken);
        return Ok(rows);
    }

    [Authorize(Roles = AppRoles.SystemAdmin)]
    [HttpGet("teaching-assistants")]
    public async Task<IActionResult> GetTeachingAssistants(CancellationToken cancellationToken)
    {
        var rows = await sqlExecutor.QueryAsync(
            """
            SELECT m.MemberID, m.FullName, m.UniversityIDNo, ta.AssistantLevel,
                   ta.SupervisorID, supervisor.FullName AS SupervisorName
            FROM dbo.Teaching_Assistant ta
            INNER JOIN dbo.Academic_Member m ON m.MemberID = ta.MemberID
            LEFT JOIN dbo.Academic_Member supervisor ON supervisor.MemberID = ta.SupervisorID
            WHERE m.AccountStatus = 'Active'
            ORDER BY m.FullName
            """,
            cancellationToken: cancellationToken);
        return Ok(rows);
    }

    [HttpGet("{memberId:int}")]
    public async Task<IActionResult> GetMemberInfo(int memberId, CancellationToken cancellationToken)
    {
        if (!IsSelfOrAdmin(memberId))
        {
            return Forbid();
        }

        var rows = await sqlExecutor.QueryAsync(
            "SELECT * FROM dbo.ViewMemberInfo(@MemberID)",
            [new SqlParameter("@MemberID", memberId)],
            cancellationToken: cancellationToken);

        if (rows.Count == 0)
        {
            return NotFound(new ApiErrorResponse(
                "Member not found.",
                $"No academic member exists with MemberID {memberId}.",
                "Select an existing member from the directory."));
        }

        var detail = await BuildMemberDetailAsync(memberId, rows, cancellationToken);
        return Ok(detail);
    }

    // The member's own rows of the audit log. Levels and badges are worked out from them.
    [HttpGet("me/activity")]
    public async Task<IActionResult> GetMyActivity(CancellationToken cancellationToken)
    {
        if (!TryGetCurrentMemberId(out var memberId))
        {
            return Unauthorized();
        }

        var rows = await sqlExecutor.QueryAsync(
            "SELECT * FROM dbo.ViewAuditLog(@StartDate, @EndDate)",
            [
                new SqlParameter("@StartDate", new DateTime(2000, 1, 1)),
                new SqlParameter("@EndDate", DateTime.Today.AddDays(1))
            ],
            cancellationToken: cancellationToken);

        return Ok(rows
            .Where(row => Convert.ToInt32(row["ActorID"]) == memberId)
            .Select(row => new
            {
                logId = Convert.ToInt32(row["LogID"]),
                actionType = row["ActionType"],
                itemType = row["ItemType"],
                loggedAt = row["LoggedAt"],
                changeSummary = row["ChangeSummary"]
            }));
    }

    [HttpGet("me/profile")]
    public async Task<IActionResult> GetMyProfile(CancellationToken cancellationToken)
    {
        if (!TryGetCurrentMemberId(out var memberId))
        {
            return Unauthorized();
        }

        var rows = await sqlExecutor.QueryAsync(
            "SELECT * FROM dbo.ViewMyProfile(@MemberID)",
            [new SqlParameter("@MemberID", memberId)],
            cancellationToken: cancellationToken);

        if (rows.Count == 0)
        {
            return NotFound(new ApiErrorResponse(
                "Profile not found.",
                "No member profile was found for your account.",
                "Sign out and sign in again."));
        }

        var detail = await BuildMemberDetailAsync(memberId, rows, cancellationToken);
        return Ok(detail);
    }

    [HttpPatch("me/contact")]
    public async Task<IActionResult> UpdateMyContact(
        [FromBody] UpdateContactInfoRequest request,
        CancellationToken cancellationToken)
    {
        if (!TryGetCurrentMemberId(out var memberId))
        {
            return Unauthorized();
        }

        var email = string.IsNullOrWhiteSpace(request.Email) ? null : request.Email.Trim();
        var phone = string.IsNullOrWhiteSpace(request.Phone) ? null : request.Phone.Trim();

        var result = await sqlExecutor.ExecuteWithResultAsync(
            "dbo.UpdateMemberContactInfo",
            [
                new SqlParameter("@MemberID", memberId),
                new SqlParameter("@Email", (object?)email ?? DBNull.Value),
                new SqlParameter("@Phone", (object?)phone ?? DBNull.Value)
            ],
            CommandType.StoredProcedure,
            cancellationToken);

        if (result.ErrorMessage is not null)
        {
            return BadRequest(new ApiErrorResponse(
                "Contact update failed.",
                result.ErrorMessage,
                "Provide a valid, unused Email and/or Phone number and try again."));
        }

        authService.InvalidateMember(memberId);
        return Ok(new
        {
            message = result.Messages.FirstOrDefault() ?? "Contact details updated.",
            memberId
        });
    }

    [Authorize(Roles = AppRoles.SystemAdmin)]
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
        if (!IsSelfOrAdmin(memberId))
        {
            return Forbid();
        }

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
        if (!IsSelfOrAdmin(memberId))
        {
            return Forbid();
        }

        var count = await sqlExecutor.ExecuteScalarAsync<int>(
            "SELECT dbo.GetUnreadNotificationCount(@MemberID)",
            [new SqlParameter("@MemberID", memberId)],
            cancellationToken: cancellationToken);
        return Ok(new { memberId, unreadCount = count });
    }

    [Authorize(Roles = AppRoles.SystemAdmin)]
    [HttpPost]
    public async Task<IActionResult> AddMember(
        [FromBody] AddAcademicMemberRequest request,
        CancellationToken cancellationToken)
    {
        var password = string.IsNullOrWhiteSpace(request.Password) ? "Password123!" : request.Password;
        var passwordHash = PasswordHasher.Hash(password);

        var (memberId, error, sqlMessage) = await sqlExecutor.ExecuteInTransactionAsync<(int? MemberId, ApiErrorResponse? Error, string? Message)>(
            async (tx, ct) =>
            {
                var addResult = await tx.ExecuteWithResultAsync(
                    "dbo.AddAcademicMember",
                    [
                        new SqlParameter("@FullName", request.FullName.Trim()),
                        new SqlParameter("@UniversityIDNo", request.UniversityIDNo.Trim()),
                        new SqlParameter("@Email", request.Email.Trim()),
                        new SqlParameter("@Phone", ToDbNull(request.Phone)),
                        new SqlParameter("@AcademicRank", ToDbNull(request.AcademicRank)),
                        new SqlParameter("@EmploymentStatus", ToDbNull(request.EmploymentStatus)),
                        new SqlParameter("@AccountStatus", string.IsNullOrWhiteSpace(request.AccountStatus) ? "Active" : request.AccountStatus.Trim()),
                        new SqlParameter("@FacultyID", (object?)request.FacultyID ?? DBNull.Value)
                    ],
                    CommandType.StoredProcedure,
                    ct);

                if (addResult.ErrorMessage is not null)
                {
                    return (null, new ApiErrorResponse(
                        "Failed to add academic member.",
                        addResult.ErrorMessage,
                        "Ensure University ID and Email are unique, Faculty exists, and Account Status is Active, Suspended, or Deactivated."), null);
                }

                var newMemberId = await tx.ExecuteScalarAsync<int?>(
                    "SELECT MemberID FROM dbo.Academic_Member WHERE Email = @Email",
                    [new SqlParameter("@Email", request.Email.Trim())],
                    CommandType.Text,
                    ct);

                if (newMemberId is null)
                {
                    return (null, new ApiErrorResponse(
                        "Failed to create member account.",
                        "Could not locate the newly added member row.",
                        "Verify the Academic_Member table and retry."), null);
                }

                await tx.ExecuteAsync(
                    "INSERT INTO dbo.User_Account (MemberID, PasswordHash) VALUES (@MemberID, @PasswordHash)",
                    [
                        new SqlParameter("@MemberID", newMemberId.Value),
                        new SqlParameter("@PasswordHash", passwordHash)
                    ],
                    CommandType.Text,
                    ct);

                return (newMemberId.Value, null, addResult.Messages.FirstOrDefault());
            },
            cancellationToken);

        if (error is not null || memberId is null)
        {
            return BadRequest(error ?? new ApiErrorResponse(
                "Failed to add academic member.",
                "Member creation did not complete.",
                "Verify your inputs and try again."));
        }

        return Created($"/api/members/{memberId.Value}", new
        {
            memberId = memberId.Value,
            universityIDNo = request.UniversityIDNo.Trim(),
            fullName = request.FullName.Trim(),
            email = request.Email.Trim(),
            message = sqlMessage ?? "Academic member and user account created."
        });
    }

    [Authorize(Roles = AppRoles.SystemAdmin)]
    [HttpPatch("{memberId:int}/status")]
    public async Task<IActionResult> UpdateAccountStatus(
        int memberId,
        [FromBody] UpdateAccountStatusRequest request,
        CancellationToken cancellationToken)
    {
        var status = request.AccountStatus.Trim();
        if (TryGetCurrentMemberId(out var currentId)
            && currentId == memberId
            && !string.Equals(status, "Active", StringComparison.OrdinalIgnoreCase))
        {
            return BadRequest(new ApiErrorResponse(
                "Account status update blocked.",
                "You cannot suspend or deactivate your own signed-in System Admin account.",
                "Ask another System Admin if your account status needs to be changed."));
        }

        var result = await sqlExecutor.ExecuteWithResultAsync(
            "dbo.UpdateAccountStatus",
            [
                new SqlParameter("@MemberID", memberId),
                new SqlParameter("@AccountStatus", status)
            ],
            CommandType.StoredProcedure,
            cancellationToken);

        if (result.ErrorMessage is not null)
        {
            return BadRequest(new ApiErrorResponse(
                "Account status update failed.",
                result.ErrorMessage,
                "Choose a different status from Active, Suspended, or Deactivated for an existing member."));
        }

        authService.InvalidateMember(memberId);
        return Ok(new
        {
            memberId,
            accountStatus = request.AccountStatus.Trim(),
            message = result.Messages.FirstOrDefault() ?? "Account status updated."
        });
    }

    [Authorize(Roles = AppRoles.SystemAdmin)]
    [HttpPost("{memberId:int}/roles/instructor")]
    public async Task<IActionResult> AssignInstructorRole(
        int memberId,
        [FromBody] AssignInstructorRoleRequest request,
        CancellationToken cancellationToken)
    {
        var result = await sqlExecutor.ExecuteWithResultAsync(
            "dbo.AssignInstructorRole",
            [
                new SqlParameter("@MemberID", memberId),
                new SqlParameter("@ResearchArea", ToDbNull(request.ResearchArea)),
                new SqlParameter("@OfficeLocation", ToDbNull(request.OfficeLocation)),
                new SqlParameter("@TeachingLoad", (object?)request.TeachingLoad ?? DBNull.Value)
            ],
            CommandType.StoredProcedure,
            cancellationToken);

        if (result.ErrorMessage is not null)
        {
            return BadRequest(new ApiErrorResponse(
                "Instructor role assignment failed.",
                result.ErrorMessage,
                "Verify the member is not already an Academic Instructor and Teaching Load is non-negative."));
        }

        authService.InvalidateMember(memberId);
        return Ok(new
        {
            memberId,
            role = AppRoles.AcademicInstructor,
            message = result.Messages.FirstOrDefault() ?? "Academic Instructor role assigned."
        });
    }

    [Authorize(Roles = AppRoles.SystemAdmin)]
    [HttpPost("{memberId:int}/roles/ta")]
    public async Task<IActionResult> AssignTeachingAssistantRole(
        int memberId,
        [FromBody] AssignTeachingAssistantRoleRequest request,
        CancellationToken cancellationToken)
    {
        var result = await sqlExecutor.ExecuteWithResultAsync(
            "dbo.AssignTeachingAssistantRole",
            [
                new SqlParameter("@MemberID", memberId),
                new SqlParameter("@AssistantLevel", ToDbNull(request.AssistantLevel)),
                new SqlParameter("@SupervisorID", request.SupervisorID)
            ],
            CommandType.StoredProcedure,
            cancellationToken);

        if (result.ErrorMessage is not null)
        {
            return BadRequest(new ApiErrorResponse(
                "Teaching Assistant role assignment failed.",
                result.ErrorMessage,
                "Select an existing Academic Instructor (other than the member) as Supervisor and try again."));
        }

        authService.InvalidateMember(memberId);
        return Ok(new
        {
            memberId,
            role = AppRoles.TeachingAssistant,
            message = result.Messages.FirstOrDefault() ?? "Teaching Assistant role assigned."
        });
    }

    [Authorize(Roles = AppRoles.SystemAdmin)]
    [HttpPost("{memberId:int}/roles/dean")]
    public async Task<IActionResult> AssignDeanRole(
        int memberId,
        [FromBody] AssignDeanRoleRequest request,
        CancellationToken cancellationToken)
    {
        if (TryGetCurrentMemberId(out var currentId) && currentId == memberId)
        {
            return BadRequest(new ApiErrorResponse(
                "Role assignment blocked.",
                "You cannot give an approval role to your own account.",
                "Ask another System Admin to assign this role."));
        }

        var result = await sqlExecutor.ExecuteWithResultAsync(
            "dbo.AssignDean",
            [
                new SqlParameter("@MemberID", memberId),
                new SqlParameter("@FacultyID", request.FacultyID),
                new SqlParameter("@ApprovalAuthorityScope", ToDbNull(request.ApprovalAuthorityScope))
            ],
            CommandType.StoredProcedure,
            cancellationToken);

        if (result.ErrorMessage is not null)
        {
            return BadRequest(new ApiErrorResponse(
                "Dean role assignment failed.",
                result.ErrorMessage,
                "Choose an existing faculty. A member can be dean of only one faculty."));
        }

        authService.InvalidateMember(memberId);
        return Ok(new
        {
            memberId,
            role = AppRoles.Dean,
            message = result.Messages.FirstOrDefault() ?? "Dean role assigned."
        });
    }

    [Authorize(Roles = AppRoles.SystemAdmin)]
    [HttpPost("{memberId:int}/roles/management")]
    public async Task<IActionResult> AssignManagementRole(
        int memberId,
        [FromBody] AssignManagementRoleRequest request,
        CancellationToken cancellationToken)
    {
        if (TryGetCurrentMemberId(out var currentId) && currentId == memberId)
        {
            return BadRequest(new ApiErrorResponse(
                "Role assignment blocked.",
                "You cannot give an approval role to your own account.",
                "Ask another System Admin to assign this role."));
        }

        var result = await sqlExecutor.ExecuteWithResultAsync(
            "dbo.AssignManagementRole",
            [
                new SqlParameter("@MemberID", memberId),
                new SqlParameter("@ManagementTitle", ToDbNull(request.ManagementTitle)),
                new SqlParameter("@DecisionAuthorityLevel", ToDbNull(request.DecisionAuthorityLevel)),
                new SqlParameter("@GovernanceScope", ToDbNull(request.GovernanceScope))
            ],
            CommandType.StoredProcedure,
            cancellationToken);

        if (result.ErrorMessage is not null)
        {
            return BadRequest(new ApiErrorResponse(
                "University Management role assignment failed.",
                result.ErrorMessage,
                "Verify the member is not already in University Management."));
        }

        authService.InvalidateMember(memberId);
        return Ok(new
        {
            memberId,
            role = AppRoles.UniversityManagement,
            message = result.Messages.FirstOrDefault() ?? "University Management role assigned."
        });
    }

    [Authorize(Roles = AppRoles.SystemAdmin)]
    [HttpPost("{memberId:int}/roles/reviewer")]
    public async Task<IActionResult> AssignReviewerRole(
        int memberId,
        [FromBody] AssignReviewerRoleRequest request,
        CancellationToken cancellationToken)
    {
        if (TryGetCurrentMemberId(out var currentId) && currentId == memberId)
        {
            return BadRequest(new ApiErrorResponse(
                "Role assignment blocked.",
                "You cannot give an approval role to your own account.",
                "Ask another System Admin to assign this role."));
        }

        var result = await sqlExecutor.ExecuteWithResultAsync(
            "dbo.AssignReviewerRole",
            [
                new SqlParameter("@MemberID", memberId),
                new SqlParameter("@ReviewDomain", ToDbNull(request.ReviewDomain)),
                new SqlParameter("@ReviewAuthorityLevel", ToDbNull(request.ReviewAuthorityLevel)),
                new SqlParameter("@CommitteeMembership", ToDbNull(request.CommitteeMembership))
            ],
            CommandType.StoredProcedure,
            cancellationToken);

        if (result.ErrorMessage is not null)
        {
            return BadRequest(new ApiErrorResponse(
                "Curriculum Reviewer role assignment failed.",
                result.ErrorMessage,
                "Verify the member is not already a Curriculum Reviewer."));
        }

        authService.InvalidateMember(memberId);
        return Ok(new
        {
            memberId,
            role = AppRoles.CurriculumReviewer,
            message = result.Messages.FirstOrDefault() ?? "Curriculum Reviewer role assigned."
        });
    }

    private async Task<object> BuildMemberDetailAsync(
        int memberId,
        IReadOnlyList<Dictionary<string, object?>> rows,
        CancellationToken cancellationToken)
    {
        var first = rows[0];
        var roles = new List<string>();
        var accessScopes = new List<string>();
        var deanOfFaculties = new List<string>();

        foreach (var row in rows)
        {
            var infoType = row["InfoType"] as string;
            var infoValue = row["InfoValue"] as string;
            if (string.IsNullOrWhiteSpace(infoType) || string.IsNullOrWhiteSpace(infoValue))
            {
                continue;
            }

            if (string.Equals(infoType, "Role", StringComparison.OrdinalIgnoreCase) && !roles.Contains(infoValue))
            {
                roles.Add(infoValue);
            }
            else if (string.Equals(infoType, "Access Scope", StringComparison.OrdinalIgnoreCase) && !accessScopes.Contains(infoValue))
            {
                accessScopes.Add(infoValue);
            }
            else if (string.Equals(infoType, "Dean Of Faculty", StringComparison.OrdinalIgnoreCase) && !deanOfFaculties.Contains(infoValue))
            {
                deanOfFaculties.Add(infoValue);
            }
        }

        var extraRows = await sqlExecutor.QueryAsync(
            """
            SELECT ua.ProfilePictureUrl,
                   CASE WHEN sa.MemberID IS NOT NULL THEN 1 ELSE 0 END AS IsSystemAdmin,
                   sa.AdminLevel
            FROM dbo.Academic_Member m
            LEFT JOIN dbo.User_Account ua ON ua.MemberID = m.MemberID
            LEFT JOIN dbo.System_Admin sa ON sa.MemberID = m.MemberID
            WHERE m.MemberID = @MemberID
            """,
            [new SqlParameter("@MemberID", memberId)],
            CommandType.Text,
            cancellationToken);

        string? profilePictureUrl = null;
        string? adminLevel = null;
        if (extraRows.Count > 0)
        {
            profilePictureUrl = extraRows[0]["ProfilePictureUrl"] as string;
            if (Convert.ToInt32(extraRows[0]["IsSystemAdmin"]) == 1)
            {
                if (!roles.Contains(AppRoles.SystemAdmin))
                {
                    roles.Insert(0, AppRoles.SystemAdmin);
                }
                adminLevel = extraRows[0]["AdminLevel"] as string;
            }
        }

        return new
        {
            memberId = Convert.ToInt32(first["MemberID"]),
            fullName = first["FullName"],
            universityIdNo = first["UniversityIDNo"],
            email = first["Email"],
            phone = first["Phone"],
            academicRank = first["AcademicRank"],
            employmentStatus = first["EmploymentStatus"],
            accountStatus = first["AccountStatus"],
            facultyId = first["FacultyID"],
            facultyName = first["FacultyName"],
            adminLevel,
            profilePictureUrl,
            roles,
            accessScopes,
            deanOfFaculties
        };
    }

    private bool TryGetCurrentMemberId(out int memberId) =>
        int.TryParse(User.FindFirstValue(ClaimTypes.NameIdentifier), out memberId);

    private bool IsSelfOrAdmin(int targetMemberId) =>
        User.IsInRole(AppRoles.SystemAdmin) ||
        (TryGetCurrentMemberId(out var currentMemberId) && currentMemberId == targetMemberId);

    private static object ToDbNull(string? value) =>
        string.IsNullOrWhiteSpace(value) ? DBNull.Value : value.Trim();
}
