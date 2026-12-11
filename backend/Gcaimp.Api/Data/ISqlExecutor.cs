using System.Data;
using Microsoft.Data.SqlClient;

namespace Gcaimp.Api.Data;

public sealed record SqlExecutionResult(
    int RowsAffected,
    IReadOnlyList<string> Messages,
    string? ErrorMessage);

public sealed record SqlQueryResult(
    IReadOnlyList<Dictionary<string, object?>> Rows,
    IReadOnlyList<string> Messages,
    string? ErrorMessage);

/// <summary>
/// Abstraction for executing T-SQL queries, table-valued functions, scalar functions, and stored procedures against GCAIMP.
/// </summary>
public interface ISqlExecutor
{
    Task<IReadOnlyList<Dictionary<string, object?>>> QueryAsync(
        string sql,
        IEnumerable<SqlParameter>? parameters = null,
        CommandType commandType = CommandType.Text,
        CancellationToken cancellationToken = default);

    Task<SqlQueryResult> QueryWithResultAsync(
        string sql,
        IEnumerable<SqlParameter>? parameters = null,
        CommandType commandType = CommandType.StoredProcedure,
        CancellationToken cancellationToken = default);

    Task<int> ExecuteAsync(
        string sql,
        IEnumerable<SqlParameter>? parameters = null,
        CommandType commandType = CommandType.StoredProcedure,
        CancellationToken cancellationToken = default);

    Task<SqlExecutionResult> ExecuteWithResultAsync(
        string sql,
        IEnumerable<SqlParameter>? parameters = null,
        CommandType commandType = CommandType.StoredProcedure,
        CancellationToken cancellationToken = default);

    Task<T?> ExecuteScalarAsync<T>(
        string sql,
        IEnumerable<SqlParameter>? parameters = null,
        CommandType commandType = CommandType.Text,
        CancellationToken cancellationToken = default);

    Task<T> ExecuteInTransactionAsync<T>(
        Func<ISqlExecutor, CancellationToken, Task<T>> work,
        CancellationToken cancellationToken = default);
}
