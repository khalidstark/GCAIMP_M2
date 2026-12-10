using System.Data;
using Gcaimp.Api.Data;
using Microsoft.Data.SqlClient;

namespace Gcaimp.Api.Auth;

/// <summary>
/// Idempotently seeds dev credentials (Password123!) for existing members and ensures
/// a default System Admin exists when the database is reachable.
/// </summary>
public sealed class AuthSeedHostedService(
    ISqlExecutor sqlExecutor,
    ILogger<AuthSeedHostedService> logger) : IHostedService
{
    private const string DefaultDevPassword = "Password123!";
    private const string DefaultAdminEmail = "admin@giu-uni.de";
    private const string DefaultAdminUniversityId = "GIU-0000";

    public async Task StartAsync(CancellationToken cancellationToken)
    {
        try
        {
            var tablesExist = await sqlExecutor.ExecuteScalarAsync<int>(
                """
                SELECT CASE
                    WHEN OBJECT_ID('dbo.User_Account', 'U') IS NOT NULL
                     AND OBJECT_ID('dbo.System_Admin', 'U') IS NOT NULL
                    THEN 1 ELSE 0
                END
                """,
                commandType: CommandType.Text,
                cancellationToken: cancellationToken);

            if (tablesExist != 1)
            {
                logger.LogWarning("Auth tables (User_Account / System_Admin) do not exist yet; skipping auth seeding.");
                return;
            }

            var defaultHash = PasswordHasher.Hash(DefaultDevPassword);

            // Seed User_Account rows for any Academic_Member without credentials yet.
            var seededMembers = await sqlExecutor.ExecuteAsync(
                """
                INSERT INTO dbo.User_Account (MemberID, PasswordHash)
                SELECT m.MemberID, @PasswordHash
                FROM dbo.Academic_Member m
                LEFT JOIN dbo.User_Account ua ON ua.MemberID = m.MemberID
                WHERE ua.MemberID IS NULL
                """,
                [new SqlParameter("@PasswordHash", defaultHash)],
                CommandType.Text,
                cancellationToken);

            if (seededMembers > 0)
            {
                logger.LogInformation("Seeded default dev credentials for {Count} academic members.", seededMembers);
            }

            var adminCount = await sqlExecutor.ExecuteScalarAsync<int>(
                "SELECT COUNT(*) FROM dbo.System_Admin",
                commandType: CommandType.Text,
                cancellationToken: cancellationToken);

            if (adminCount == 0)
            {
                await sqlExecutor.ExecuteInTransactionAsync<int>(async (tx, ct) =>
                {
                    var existingAdminId = await tx.ExecuteScalarAsync<int?>(
                        "SELECT MemberID FROM dbo.Academic_Member WHERE Email = @Email OR UniversityIDNo = @UniversityIDNo",
                        [
                            new SqlParameter("@Email", DefaultAdminEmail),
                            new SqlParameter("@UniversityIDNo", DefaultAdminUniversityId)
                        ],
                        CommandType.Text,
                        ct);

                    if (existingAdminId is null)
                    {
                        var addResult = await tx.ExecuteWithResultAsync(
                            "dbo.AddAcademicMember",
                            [
                                new SqlParameter("@FullName", "System Administrator"),
                                new SqlParameter("@UniversityIDNo", DefaultAdminUniversityId),
                                new SqlParameter("@Email", DefaultAdminEmail),
                                new SqlParameter("@Phone", DBNull.Value),
                                new SqlParameter("@AcademicRank", "Administrator"),
                                new SqlParameter("@EmploymentStatus", "Full-Time"),
                                new SqlParameter("@AccountStatus", "Active"),
                                new SqlParameter("@FacultyID", DBNull.Value)
                            ],
                            CommandType.StoredProcedure,
                            ct);

                        if (addResult.ErrorMessage is not null)
                        {
                            logger.LogWarning("Could not seed default System Admin: {Error}", addResult.ErrorMessage);
                            return 0;
                        }

                        existingAdminId = await tx.ExecuteScalarAsync<int?>(
                            "SELECT MemberID FROM dbo.Academic_Member WHERE Email = @Email",
                            [new SqlParameter("@Email", DefaultAdminEmail)],
                            CommandType.Text,
                            ct);
                    }

                    if (existingAdminId is not null)
                    {
                        await tx.ExecuteAsync(
                            """
                            IF NOT EXISTS (SELECT 1 FROM dbo.System_Admin WHERE MemberID = @MemberID)
                                INSERT INTO dbo.System_Admin (MemberID, AdminLevel) VALUES (@MemberID, 'Super');

                            IF NOT EXISTS (SELECT 1 FROM dbo.User_Account WHERE MemberID = @MemberID)
                                INSERT INTO dbo.User_Account (MemberID, PasswordHash) VALUES (@MemberID, @PasswordHash);
                            """,
                            [
                                new SqlParameter("@MemberID", existingAdminId.Value),
                                new SqlParameter("@PasswordHash", defaultHash)
                            ],
                            CommandType.Text,
                            ct);

                        logger.LogInformation("Seeded default System Admin ({Email}).", DefaultAdminEmail);
                    }

                    return 1;
                }, cancellationToken);
            }
        }
        catch (Exception ex)
        {
            // Non-fatal so API health/startup works even when SQL Server is offline.
            logger.LogWarning(ex, "Skipped auth seeding because database is unavailable.");
        }
    }

    public Task StopAsync(CancellationToken cancellationToken) => Task.CompletedTask;
}
