using System.Data;
using Microsoft.Data.SqlClient;

namespace Gcaimp.Api.Data;

/// <summary>
/// Executes T-SQL commands and functions against the configured SQL Server database.
/// </summary>
public sealed class SqlExecutor(IConfiguration configuration) : ISqlExecutor
{
    private readonly string _connectionString = configuration.GetConnectionString("DefaultConnection")
        ?? throw new InvalidOperationException("Connection string 'DefaultConnection' is not configured.");

    public async Task<IReadOnlyList<Dictionary<string, object?>>> QueryAsync(
        string sql,
        IEnumerable<SqlParameter>? parameters = null,
        CommandType commandType = CommandType.Text,
        CancellationToken cancellationToken = default)
    {
        await using var connection = new SqlConnection(_connectionString);
        await connection.OpenAsync(cancellationToken);
        return await QueryInternalAsync(connection, null, sql, parameters, commandType, cancellationToken);
    }

    public async Task<SqlQueryResult> QueryWithResultAsync(
        string sql,
        IEnumerable<SqlParameter>? parameters = null,
        CommandType commandType = CommandType.StoredProcedure,
        CancellationToken cancellationToken = default)
    {
        await using var connection = new SqlConnection(_connectionString);
        await connection.OpenAsync(cancellationToken);
        return await QueryWithResultInternalAsync(connection, null, sql, parameters, commandType, cancellationToken);
    }

    public async Task<int> ExecuteAsync(
        string sql,
        IEnumerable<SqlParameter>? parameters = null,
        CommandType commandType = CommandType.StoredProcedure,
        CancellationToken cancellationToken = default)
    {
        var result = await ExecuteWithResultAsync(sql, parameters, commandType, cancellationToken);
        return result.RowsAffected;
    }

    public async Task<SqlExecutionResult> ExecuteWithResultAsync(
        string sql,
        IEnumerable<SqlParameter>? parameters = null,
        CommandType commandType = CommandType.StoredProcedure,
        CancellationToken cancellationToken = default)
    {
        await using var connection = new SqlConnection(_connectionString);
        await connection.OpenAsync(cancellationToken);
        return await ExecuteWithResultInternalAsync(connection, null, sql, parameters, commandType, cancellationToken);
    }

    public async Task<T?> ExecuteScalarAsync<T>(
        string sql,
        IEnumerable<SqlParameter>? parameters = null,
        CommandType commandType = CommandType.Text,
        CancellationToken cancellationToken = default)
    {
        await using var connection = new SqlConnection(_connectionString);
        await connection.OpenAsync(cancellationToken);
        return await ExecuteScalarInternalAsync<T>(connection, null, sql, parameters, commandType, cancellationToken);
    }

    public async Task<T> ExecuteInTransactionAsync<T>(
        Func<ISqlExecutor, CancellationToken, Task<T>> work,
        CancellationToken cancellationToken = default)
    {
        await using var connection = new SqlConnection(_connectionString);
        await connection.OpenAsync(cancellationToken);
        await using var transaction = (SqlTransaction)await connection.BeginTransactionAsync(cancellationToken);

        try
        {
            var scopedExecutor = new ScopedSqlExecutor(connection, transaction);
            var result = await work(scopedExecutor, cancellationToken);
            await transaction.CommitAsync(cancellationToken);
            return result;
        }
        catch
        {
            await transaction.RollbackAsync(CancellationToken.None);
            throw;
        }
    }

    private static async Task<IReadOnlyList<Dictionary<string, object?>>> QueryInternalAsync(
        SqlConnection connection,
        SqlTransaction? transaction,
        string sql,
        IEnumerable<SqlParameter>? parameters,
        CommandType commandType,
        CancellationToken cancellationToken)
    {
        await using var command = CreateCommand(connection, transaction, sql, commandType, parameters);
        return await ReadAllRowsAsync(command, cancellationToken);
    }

    private static async Task<SqlQueryResult> QueryWithResultInternalAsync(
        SqlConnection connection,
        SqlTransaction? transaction,
        string sql,
        IEnumerable<SqlParameter>? parameters,
        CommandType commandType,
        CancellationToken cancellationToken)
    {
        var messages = new List<string>();
        SqlInfoMessageEventHandler handler = (_, args) => CollectMessages(args, messages);
        connection.InfoMessage += handler;
        try
        {
            await using var command = CreateCommand(connection, transaction, sql, commandType, parameters);
            var rows = await ReadAllRowsAsync(command, cancellationToken);
            return new SqlQueryResult(rows, messages, ExtractErrorMessage(messages));
        }
        finally
        {
            connection.InfoMessage -= handler;
        }
    }

    private static async Task<SqlExecutionResult> ExecuteWithResultInternalAsync(
        SqlConnection connection,
        SqlTransaction? transaction,
        string sql,
        IEnumerable<SqlParameter>? parameters,
        CommandType commandType,
        CancellationToken cancellationToken)
    {
        var messages = new List<string>();
        SqlInfoMessageEventHandler handler = (_, args) => CollectMessages(args, messages);
        connection.InfoMessage += handler;
        try
        {
            await using var command = CreateCommand(connection, transaction, sql, commandType, parameters);
            var rowsAffected = await command.ExecuteNonQueryAsync(cancellationToken);
            return new SqlExecutionResult(rowsAffected, messages, ExtractErrorMessage(messages));
        }
        finally
        {
            connection.InfoMessage -= handler;
        }
    }

    private static async Task<IReadOnlyList<Dictionary<string, object?>>> ReadAllRowsAsync(
        SqlCommand command,
        CancellationToken cancellationToken)
    {
        await using var reader = await command.ExecuteReaderAsync(cancellationToken);

        var rows = new List<Dictionary<string, object?>>();
        while (await reader.ReadAsync(cancellationToken))
        {
            var row = new Dictionary<string, object?>(reader.FieldCount, StringComparer.OrdinalIgnoreCase);
            for (var i = 0; i < reader.FieldCount; i++)
            {
                row[reader.GetName(i)] = await reader.IsDBNullAsync(i, cancellationToken)
                    ? null
                    : reader.GetValue(i);
            }
            rows.Add(row);
        }

        return rows;
    }

    private static void CollectMessages(SqlInfoMessageEventArgs args, List<string> messages)
    {
        foreach (var line in args.Message.Split(['\r', '\n'], StringSplitOptions.RemoveEmptyEntries))
        {
            var trimmed = line.Trim();
            if (!string.IsNullOrEmpty(trimmed))
            {
                messages.Add(trimmed);
            }
        }
    }

    private static string? ExtractErrorMessage(IReadOnlyList<string> messages)
    {
        var errorLine = messages.FirstOrDefault(m =>
            m.StartsWith("Error:", StringComparison.OrdinalIgnoreCase));
        return errorLine is null
            ? null
            : errorLine["Error:".Length..].Trim();
    }

    private static async Task<T?> ExecuteScalarInternalAsync<T>(
        SqlConnection connection,
        SqlTransaction? transaction,
        string sql,
        IEnumerable<SqlParameter>? parameters,
        CommandType commandType,
        CancellationToken cancellationToken)
    {
        await using var command = CreateCommand(connection, transaction, sql, commandType, parameters);
        var result = await command.ExecuteScalarAsync(cancellationToken);

        if (result is null || result is DBNull)
        {
            return default;
        }

        return (T)Convert.ChangeType(result, Nullable.GetUnderlyingType(typeof(T)) ?? typeof(T));
    }

    private static SqlCommand CreateCommand(
        SqlConnection connection,
        SqlTransaction? transaction,
        string sql,
        CommandType commandType,
        IEnumerable<SqlParameter>? parameters)
    {
        var command = new SqlCommand(sql, connection, transaction)
        {
            CommandType = commandType
        };

        if (parameters is not null)
        {
            foreach (var parameter in parameters)
            {
                command.Parameters.Add(parameter);
            }
        }

        return command;
    }

    private sealed class ScopedSqlExecutor(SqlConnection connection, SqlTransaction transaction) : ISqlExecutor
    {
        public Task<IReadOnlyList<Dictionary<string, object?>>> QueryAsync(
            string sql,
            IEnumerable<SqlParameter>? parameters = null,
            CommandType commandType = CommandType.Text,
            CancellationToken cancellationToken = default) =>
            QueryInternalAsync(connection, transaction, sql, parameters, commandType, cancellationToken);

        public Task<SqlQueryResult> QueryWithResultAsync(
            string sql,
            IEnumerable<SqlParameter>? parameters = null,
            CommandType commandType = CommandType.StoredProcedure,
            CancellationToken cancellationToken = default) =>
            QueryWithResultInternalAsync(connection, transaction, sql, parameters, commandType, cancellationToken);

        public async Task<int> ExecuteAsync(
            string sql,
            IEnumerable<SqlParameter>? parameters = null,
            CommandType commandType = CommandType.StoredProcedure,
            CancellationToken cancellationToken = default)
        {
            var result = await ExecuteWithResultAsync(sql, parameters, commandType, cancellationToken);
            return result.RowsAffected;
        }

        public Task<SqlExecutionResult> ExecuteWithResultAsync(
            string sql,
            IEnumerable<SqlParameter>? parameters = null,
            CommandType commandType = CommandType.StoredProcedure,
            CancellationToken cancellationToken = default) =>
            ExecuteWithResultInternalAsync(connection, transaction, sql, parameters, commandType, cancellationToken);

        public Task<T?> ExecuteScalarAsync<T>(
            string sql,
            IEnumerable<SqlParameter>? parameters = null,
            CommandType commandType = CommandType.Text,
            CancellationToken cancellationToken = default) =>
            ExecuteScalarInternalAsync<T>(connection, transaction, sql, parameters, commandType, cancellationToken);

        public Task<T> ExecuteInTransactionAsync<T>(
            Func<ISqlExecutor, CancellationToken, Task<T>> work,
            CancellationToken cancellationToken = default) =>
            work(this, cancellationToken);
    }
}
