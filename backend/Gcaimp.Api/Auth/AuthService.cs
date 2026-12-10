using System.Data;
using System.Security.Claims;
using Gcaimp.Api.Data;
using Gcaimp.Api.Models;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.Caching.Memory;

namespace Gcaimp.Api.Auth;

public static class AppRoles
{
    public const string SystemAdmin = "System Admin";
    public const string AcademicInstructor = "Academic Instructor";
    public const string TeachingAssistant = "Teaching Assistant";
    public const string Dean = "Dean";
    public const string UniversityManagement = "University Management";
    public const string CurriculumReviewer = "Curriculum Reviewer";
}

public sealed record MemberAuthSnapshot(
    int MemberId,
    string FullName,
    string UniversityIdNo,
    string Email,
    string? Phone,
    string? AcademicRank,
    string? EmploymentStatus,
    string AccountStatus,
    int? FacultyId,
    string? FacultyName,
    IReadOnlyList<string> Roles,
    IReadOnlyList<string> AccessScopes,
    string? ProfilePictureUrl,
    DateTimeOffset CachedAtUtc);

/// <summary>
/// Handles credential verification, System Admin registration, ClaimsPrincipal creation,
/// and 30-second IMemoryCache snapshots of member status, roles, and access scopes.
/// </summary>
public sealed class AuthService(ISqlExecutor sqlExecutor, IMemoryCache cache)
{
    private static readonly TimeSpan SnapshotTtl = TimeSpan.FromSeconds(30);

    public async Task<MemberAuthSnapshot?> GetOrLoadSnapshotAsync(int memberId, CancellationToken cancellationToken = default)
    {
        var cacheKey = GetCacheKey(memberId);
        if (cache.TryGetValue(cacheKey, out MemberAuthSnapshot? cached) && cached is not null)
        {
            return cached;
        }

        var snapshot = await LoadSnapshotFromDatabaseAsync(memberId, cancellationToken);
        if (snapshot is not null)
        {
            cache.Set(cacheKey, snapshot, new MemoryCacheEntryOptions
            {
                AbsoluteExpirationRelativeToNow = SnapshotTtl
            });
        }

        return snapshot;
    }

    public void InvalidateMember(int memberId) => cache.Remove(GetCacheKey(memberId));

    public async Task<(MemberAuthSnapshot? Snapshot, ApiErrorResponse? Error)> RegisterSystemAdminAsync(
        RegisterAdminRequest request,
        CancellationToken cancellationToken = default)
    {
        var passwordHash = PasswordHasher.Hash(request.Password);
        var adminLevel = string.IsNullOrWhiteSpace(request.AdminLevel) ? "Standard" : request.AdminLevel.Trim();

        var (memberId, error) = await sqlExecutor.ExecuteInTransactionAsync<(int? MemberId, ApiErrorResponse? Error)>(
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
                        new SqlParameter("@AccountStatus", "Active"),
                        new SqlParameter("@FacultyID", (object?)request.FacultyID ?? DBNull.Value)
                    ],
                    CommandType.StoredProcedure,
                    ct);

                if (addResult.ErrorMessage is not null)
                {
                    return (null, new ApiErrorResponse(
                        "System Admin registration failed.",
                        addResult.ErrorMessage,
                        "Use a unique University ID and Email, verify the selected Faculty exists, and try again."));
                }

                var newMemberId = await tx.ExecuteScalarAsync<int?>(
                    "SELECT MemberID FROM dbo.Academic_Member WHERE Email = @Email",
                    [new SqlParameter("@Email", request.Email.Trim())],
                    CommandType.Text,
                    ct);

                if (newMemberId is null)
                {
                    return (null, new ApiErrorResponse(
                        "System Admin registration failed.",
                        "Could not resolve the newly created member record.",
                        "Verify the Academic_Member table and try again."));
                }

                await tx.ExecuteAsync(
                    """
                    INSERT INTO dbo.System_Admin (MemberID, AdminLevel)
                    VALUES (@MemberID, @AdminLevel);

                    INSERT INTO dbo.User_Account (MemberID, PasswordHash)
                    VALUES (@MemberID, @PasswordHash);
                    """,
                    [
                        new SqlParameter("@MemberID", newMemberId.Value),
                        new SqlParameter("@AdminLevel", adminLevel),
                        new SqlParameter("@PasswordHash", passwordHash)
                    ],
                    CommandType.Text,
                    ct);

                return (newMemberId.Value, null);
            },
            cancellationToken);

        if (error is not null || memberId is null)
        {
            return (null, error);
        }

        InvalidateMember(memberId.Value);
        var snapshot = await GetOrLoadSnapshotAsync(memberId.Value, cancellationToken);
        return (snapshot, null);
    }

    public async Task<(MemberAuthSnapshot? Snapshot, ApiErrorResponse? Error)> LoginAsync(
        LoginRequest request,
        CancellationToken cancellationToken = default)
    {
        var rows = await sqlExecutor.QueryAsync(
            """
            SELECT m.MemberID, m.AccountStatus, ua.PasswordHash
            FROM dbo.Academic_Member m
            LEFT JOIN dbo.User_Account ua ON ua.MemberID = m.MemberID
            WHERE m.Email = @Email
            """,
            [new SqlParameter("@Email", request.Email.Trim())],
            CommandType.Text,
            cancellationToken);

        if (rows.Count == 0)
        {
            return (null, new ApiErrorResponse(
                "Sign in failed.",
                "Invalid email or password.",
                "Check your email address and password, or register a System Admin account first."));
        }

        var row = rows[0];
        var memberId = Convert.ToInt32(row["MemberID"]);
        var storedHash = row["PasswordHash"] as string;
        var accountStatus = row["AccountStatus"] as string ?? "Active";

        if (!PasswordHasher.Verify(request.Password, storedHash))
        {
            return (null, new ApiErrorResponse(
                "Sign in failed.",
                "Invalid email or password.",
                "Verify your credentials and try again."));
        }

        if (!string.Equals(accountStatus, "Active", StringComparison.OrdinalIgnoreCase))
        {
            return (null, new ApiErrorResponse(
                "Account unavailable.",
                $"Your account status is currently '{accountStatus}'.",
                "Contact a System Admin to activate your account before signing in."));
        }

        await sqlExecutor.ExecuteAsync(
            "UPDATE dbo.User_Account SET LastLoginAt = GETDATE() WHERE MemberID = @MemberID",
            [new SqlParameter("@MemberID", memberId)],
            CommandType.Text,
            cancellationToken);

        InvalidateMember(memberId);
        var snapshot = await GetOrLoadSnapshotAsync(memberId, cancellationToken);
        return (snapshot, null);
    }

    public static ClaimsPrincipal BuildPrincipal(MemberAuthSnapshot snapshot)
    {
        var claims = new List<Claim>
        {
            new(ClaimTypes.NameIdentifier, snapshot.MemberId.ToString()),
            new(ClaimTypes.Name, snapshot.FullName),
            new(ClaimTypes.Email, snapshot.Email),
            new("UniversityIDNo", snapshot.UniversityIdNo)
        };

        foreach (var role in snapshot.Roles)
        {
            claims.Add(new Claim(ClaimTypes.Role, role));
        }

        var identity = new ClaimsIdentity(claims, CookieAuthenticationDefaults.AuthenticationScheme);
        return new ClaimsPrincipal(identity);
    }

    private async Task<MemberAuthSnapshot?> LoadSnapshotFromDatabaseAsync(int memberId, CancellationToken cancellationToken)
    {
        var memberRows = await sqlExecutor.QueryAsync(
            """
            SELECT m.MemberID, m.FullName, m.UniversityIDNo, m.Email, m.Phone,
                   m.AcademicRank, m.EmploymentStatus, m.AccountStatus, m.FacultyID,
                   f.Name AS FacultyName, ua.ProfilePictureUrl,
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
            WHERE m.MemberID = @MemberID
            """,
            [new SqlParameter("@MemberID", memberId)],
            CommandType.Text,
            cancellationToken);

        if (memberRows.Count == 0)
        {
            return null;
        }

        var scopeRows = await sqlExecutor.QueryAsync(
            "SELECT AccessScope FROM dbo.Member_Access_Scope WHERE MemberID = @MemberID ORDER BY AccessScope",
            [new SqlParameter("@MemberID", memberId)],
            CommandType.Text,
            cancellationToken);

        var row = memberRows[0];
        var roles = new List<string>();
        if (Convert.ToInt32(row["IsSystemAdmin"]) == 1) roles.Add(AppRoles.SystemAdmin);
        if (Convert.ToInt32(row["IsInstructor"]) == 1) roles.Add(AppRoles.AcademicInstructor);
        if (Convert.ToInt32(row["IsTa"]) == 1) roles.Add(AppRoles.TeachingAssistant);
        if (Convert.ToInt32(row["IsDean"]) == 1) roles.Add(AppRoles.Dean);
        if (Convert.ToInt32(row["IsManagement"]) == 1) roles.Add(AppRoles.UniversityManagement);
        if (Convert.ToInt32(row["IsReviewer"]) == 1) roles.Add(AppRoles.CurriculumReviewer);

        var scopes = scopeRows
            .Select(r => r["AccessScope"] as string)
            .Where(s => !string.IsNullOrWhiteSpace(s))
            .Cast<string>()
            .ToList();

        return new MemberAuthSnapshot(
            MemberId: Convert.ToInt32(row["MemberID"]),
            FullName: row["FullName"] as string ?? string.Empty,
            UniversityIdNo: row["UniversityIDNo"] as string ?? string.Empty,
            Email: row["Email"] as string ?? string.Empty,
            Phone: row["Phone"] as string,
            AcademicRank: row["AcademicRank"] as string,
            EmploymentStatus: row["EmploymentStatus"] as string,
            AccountStatus: row["AccountStatus"] as string ?? "Active",
            FacultyId: row["FacultyID"] is null ? null : Convert.ToInt32(row["FacultyID"]),
            FacultyName: row["FacultyName"] as string,
            Roles: roles,
            AccessScopes: scopes,
            ProfilePictureUrl: row["ProfilePictureUrl"] as string,
            CachedAtUtc: DateTimeOffset.UtcNow);
    }

    private static string GetCacheKey(int memberId) => $"auth:member:{memberId}";

    private static object ToDbNull(string? value) =>
        string.IsNullOrWhiteSpace(value) ? DBNull.Value : value.Trim();
}
