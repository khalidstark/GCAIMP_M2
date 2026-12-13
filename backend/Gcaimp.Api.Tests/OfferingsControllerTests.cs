using System.Data;
using System.Security.Claims;
using Gcaimp.Api.Auth;
using Gcaimp.Api.Controllers;
using Gcaimp.Api.Data;
using Gcaimp.Api.Models;
using Gcaimp.Api.Services;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace Gcaimp.Api.Tests;

public sealed class OfferingsControllerTests
{
    [Fact]
    public async Task GetMyTeachingAssistantOfferings_QueriesMilestone2Tvf()
    {
        var sqlExecutor = new RecordingSqlExecutor();
        var controller = CreateController(sqlExecutor, memberId: 12, AppRoles.TeachingAssistant);

        var actionResult = await controller.GetMyTeachingAssistantOfferings(semesterId: 2, CancellationToken.None);

        var ok = Assert.IsType<OkObjectResult>(actionResult);
        Assert.NotNull(ok.Value);
        Assert.Contains("dbo.ViewSupportedOfferings(@TAID)", sqlExecutor.LastQuerySql, StringComparison.Ordinal);
        Assert.DoesNotContain("FROM dbo.Offering_TA", sqlExecutor.LastQuerySql, StringComparison.Ordinal);
        Assert.Contains(sqlExecutor.LastParameters, p => p.ParameterName == "@TAID" && Equals(p.Value, 12));
        Assert.Contains(sqlExecutor.LastParameters, p => p.ParameterName == "@SemesterID" && Equals(p.Value, 2));
    }

    [Fact]
    public async Task GetUnmetAssessments_RejectsRequestsForAnotherInstructor()
    {
        var sqlExecutor = new RecordingSqlExecutor();
        var controller = CreateController(sqlExecutor, memberId: 5, AppRoles.AcademicInstructor);

        var actionResult = await controller.GetUnmetAssessments(instructorId: 9, CancellationToken.None);

        var objectResult = Assert.IsType<ObjectResult>(actionResult);
        Assert.Equal(StatusCodes.Status403Forbidden, objectResult.StatusCode);
        Assert.Null(sqlExecutor.LastQuerySql);
    }

    [Fact]
    public async Task AddCourse_RejectsInvalidCourseTypeAndNonPositiveSemesterBeforeCallingSql()
    {
        var sqlExecutor = new RecordingSqlExecutor();
        var notificationService = new NotificationService(sqlExecutor);
        var controller = new CurriculumController(
            sqlExecutor,
            notificationService,
            NullLogger<CurriculumController>.Instance)
        {
            ControllerContext = CreateContext(memberId: 1, AppRoles.SystemAdmin)
        };

        var badTypeResult = await controller.AddCourse(
            new AddCourseRequest("CSEN101", "Intro", null, 3, null, "Lab", null, null, null, null),
            CancellationToken.None);
        Assert.IsType<BadRequestObjectResult>(badTypeResult);
        Assert.Null(sqlExecutor.LastExecuteSql);

        var badSemesterResult = await controller.AddCourse(
            new AddCourseRequest("CSEN101", "Intro", null, 3, null, "Core", 0, "CS", null, null),
            CancellationToken.None);
        Assert.IsType<BadRequestObjectResult>(badSemesterResult);
        Assert.Null(sqlExecutor.LastExecuteSql);
    }

    [Fact]
    public async Task GetAssessments_ScopesResultsToCurrentInstructor()
    {
        var sqlExecutor = new RecordingSqlExecutor();
        var controller = new CurriculumController(
            sqlExecutor,
            new NotificationService(sqlExecutor),
            NullLogger<CurriculumController>.Instance)
        {
            ControllerContext = CreateContext(memberId: 7, AppRoles.AcademicInstructor)
        };

        var result = await controller.GetAssessments(CancellationToken.None);

        Assert.IsType<OkObjectResult>(result);
        Assert.Contains("WHERE co.InstructorID = @MemberID", sqlExecutor.LastQuerySql, StringComparison.Ordinal);
        Assert.Contains(sqlExecutor.LastParameters, p => p.ParameterName == "@MemberID" && Equals(p.Value, 7));
    }

    [Fact]
    public async Task UpdateAccountStatus_BlocksSuspendingOwnSystemAdminAccount()
    {
        var sqlExecutor = new RecordingSqlExecutor();
        using var cache = new MemoryCache(new MemoryCacheOptions());
        var controller = new MembersController(sqlExecutor, new AuthService(sqlExecutor, cache))
        {
            ControllerContext = CreateContext(memberId: 1, AppRoles.SystemAdmin)
        };

        var result = await controller.UpdateAccountStatus(
            1,
            new UpdateAccountStatusRequest("Suspended"),
            CancellationToken.None);

        var badRequest = Assert.IsType<BadRequestObjectResult>(result);
        var error = Assert.IsType<ApiErrorResponse>(badRequest.Value);
        Assert.Contains("own signed-in System Admin", error.Reason, StringComparison.OrdinalIgnoreCase);
        Assert.Null(sqlExecutor.LastExecuteSql);
    }

    private static ControllerContext CreateContext(int memberId, params string[] roles)
    {
        var claims = new List<Claim> { new(ClaimTypes.NameIdentifier, memberId.ToString()) };
        claims.AddRange(roles.Select(role => new Claim(ClaimTypes.Role, role)));

        return new ControllerContext
        {
            HttpContext = new DefaultHttpContext
            {
                User = new ClaimsPrincipal(new ClaimsIdentity(claims, "Test"))
            }
        };
    }

    private static OfferingsController CreateController(RecordingSqlExecutor sqlExecutor, int memberId, params string[] roles) =>
        new(sqlExecutor)
        {
            ControllerContext = CreateContext(memberId, roles)
        };

    private sealed class RecordingSqlExecutor : ISqlExecutor
    {
        public string? LastQuerySql { get; private set; }
        public string? LastExecuteSql { get; private set; }
        public List<SqlParameter> LastParameters { get; private set; } = [];

        public Task<IReadOnlyList<Dictionary<string, object?>>> QueryAsync(
            string sql,
            IEnumerable<SqlParameter>? parameters = null,
            CommandType commandType = CommandType.Text,
            CancellationToken cancellationToken = default)
        {
            LastQuerySql = sql;
            LastParameters = parameters?.ToList() ?? [];
            IReadOnlyList<Dictionary<string, object?>> rows = [];
            return Task.FromResult(rows);
        }

        public Task<SqlQueryResult> QueryWithResultAsync(
            string sql,
            IEnumerable<SqlParameter>? parameters = null,
            CommandType commandType = CommandType.StoredProcedure,
            CancellationToken cancellationToken = default)
        {
            LastExecuteSql = sql;
            return Task.FromResult(new SqlQueryResult([], [], null));
        }

        public Task<int> ExecuteAsync(
            string sql,
            IEnumerable<SqlParameter>? parameters = null,
            CommandType commandType = CommandType.StoredProcedure,
            CancellationToken cancellationToken = default)
        {
            LastExecuteSql = sql;
            return Task.FromResult(0);
        }

        public Task<SqlExecutionResult> ExecuteWithResultAsync(
            string sql,
            IEnumerable<SqlParameter>? parameters = null,
            CommandType commandType = CommandType.StoredProcedure,
            CancellationToken cancellationToken = default)
        {
            LastExecuteSql = sql;
            return Task.FromResult(new SqlExecutionResult(0, [], null));
        }

        public Task<T?> ExecuteScalarAsync<T>(
            string sql,
            IEnumerable<SqlParameter>? parameters = null,
            CommandType commandType = CommandType.Text,
            CancellationToken cancellationToken = default) =>
            Task.FromResult(default(T));

        public Task<T> ExecuteInTransactionAsync<T>(
            Func<ISqlExecutor, CancellationToken, Task<T>> work,
            CancellationToken cancellationToken = default) =>
            work(this, cancellationToken);
    }
}
