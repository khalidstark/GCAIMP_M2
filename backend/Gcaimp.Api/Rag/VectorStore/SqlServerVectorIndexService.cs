using System.Collections.Concurrent;
using System.Data;
using System.Text.Json;
using Gcaimp.Api.Data;
using Gcaimp.Api.Rag.Configuration;
using Gcaimp.Api.Rag.Models;
using Microsoft.Data.SqlClient;

namespace Gcaimp.Api.Rag.VectorStore;

public sealed class SqlServerVectorIndexService(
    RagOptions options,
    ISqlExecutor sqlExecutor) : IVectorIndexService
{
    private const int Float32DimensionLimit = 1998;
    private const int Float16DimensionLimit = 3996;
    private const long AnnCandidateThreshold = 50_000;
    private const int BatchSize = 100;
    private const string RegistryTable = "dbo.Vector_Index_Registry";
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    private readonly string _modelIdentityHash = EmbeddingModelIdentity.Create(options.Embedding);
    private readonly SemaphoreSlim _storeInitLock = new(1, 1);
    private readonly ConcurrentDictionary<string, byte> _initializedStores = new(StringComparer.Ordinal);
    private readonly ConcurrentDictionary<string, byte> _initializedVectorIndexes = new(StringComparer.Ordinal);

    public async Task UpsertChunksAsync(
        IReadOnlyList<IndexedChunkPoint> chunks,
        CancellationToken cancellationToken = default)
    {
        await UpsertChunksAsync(chunks, sqlExecutor, cancellationToken);
    }

    public async Task UpsertChunksAsync(
        IReadOnlyList<IndexedChunkPoint> chunks,
        ISqlExecutor transactionExecutor,
        CancellationToken cancellationToken = default)
    {
        if (chunks.Count == 0)
        {
            return;
        }

        var dimensions = chunks[0].Vector.Length;
        var store = CreateStoreKey(_modelIdentityHash, dimensions);
        ValidateChunks(chunks, dimensions);
        await EnsureStoreAsync(store, cancellationToken);

        for (var offset = 0; offset < chunks.Count; offset += BatchSize)
        {
            var payload = chunks
                .Skip(offset)
                .Take(BatchSize)
                .Select(chunk => new StoredChunk(
                    checked((int)chunk.ChunkId),
                    chunk.MaterialId,
                    chunk.CourseCode,
                    chunk.Category,
                    chunk.LectureNumber,
                    chunk.PageOrSlideNo,
                    chunk.SectionTitle,
                    chunk.Vector))
                .ToList();

            var rowsJson = JsonSerializer.Serialize(payload, JsonOptions);
            var vectorType = GetVectorType(store);
            var sql = $$"""
                MERGE dbo.[{{store.TableName}}] AS target
                USING
                (
                    SELECT
                        ChunkID,
                        MaterialID,
                        CourseCode,
                        Category,
                        LectureNumber,
                        PageOrSlideNo,
                        SectionTitle,
                        CAST(VectorJson AS {{vectorType}}) AS Embedding
                    FROM OPENJSON(@RowsJson)
                    WITH
                    (
                        ChunkID INT '$.chunkId',
                        MaterialID INT '$.materialId',
                        CourseCode VARCHAR(20) '$.courseCode',
                        Category VARCHAR(30) '$.category',
                        LectureNumber INT '$.lectureNumber',
                        PageOrSlideNo INT '$.pageOrSlideNo',
                        SectionTitle NVARCHAR(250) '$.sectionTitle',
                        VectorJson NVARCHAR(MAX) '$.vector' AS JSON
                    )
                ) AS source
                ON target.ChunkID = source.ChunkID
                WHEN MATCHED THEN
                    UPDATE SET
                        MaterialID = source.MaterialID,
                        CourseCode = source.CourseCode,
                        Category = source.Category,
                        LectureNumber = source.LectureNumber,
                        PageOrSlideNo = source.PageOrSlideNo,
                        SectionTitle = source.SectionTitle,
                        Embedding = source.Embedding
                WHEN NOT MATCHED THEN
                    INSERT
                        (ChunkID, MaterialID, CourseCode, Category, LectureNumber,
                         PageOrSlideNo, SectionTitle, Embedding)
                    VALUES
                        (source.ChunkID, source.MaterialID, source.CourseCode, source.Category,
                         source.LectureNumber, source.PageOrSlideNo, source.SectionTitle, source.Embedding);
                """;

            await transactionExecutor.ExecuteAsync(
                sql,
                [new SqlParameter("@RowsJson", SqlDbType.NVarChar, -1) { Value = rowsJson }],
                CommandType.Text,
                cancellationToken);
        }

    }

    public async Task<IReadOnlyList<VectorSearchHit>> SearchAsync(
        string courseCode,
        float[] queryVector,
        IReadOnlyCollection<string> categories,
        int? maxLectureNumber = null,
        int limit = 8,
        CancellationToken cancellationToken = default,
        IReadOnlyCollection<int>? materialIds = null)
    {
        if (queryVector.Length == 0 || categories.Count == 0 || materialIds is { Count: 0 })
        {
            return [];
        }

        var store = CreateStoreKey(_modelIdentityHash, queryVector.Length);
        var registeredStore = await GetRegisteredStoreAsync(store, cancellationToken);
        if (registeredStore is null)
        {
            return [];
        }

        var distinctCategories = categories
            .Where(category => !string.IsNullOrWhiteSpace(category))
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();
        if (distinctCategories.Count == 0)
        {
            return [];
        }

        var distinctMaterialIds = materialIds?.Distinct().ToList();
        var filter = BuildFilter(distinctCategories, maxLectureNumber, distinctMaterialIds);
        var parameters = new List<SqlParameter>
        {
            new("@CourseCode", SqlDbType.VarChar, 20) { Value = courseCode.Trim() },
            new("@QueryVectorJson", SqlDbType.NVarChar, -1) { Value = JsonSerializer.Serialize(queryVector, JsonOptions) }
        };
        parameters.AddRange(filter.Parameters);

        var candidateCountSql = $"""
            SELECT COUNT_BIG(*)
            FROM dbo.[{registeredStore.TableName}]
            WHERE {filter.Sql}
            """;
        var candidateCount = await sqlExecutor.ExecuteScalarAsync<long?>(
            candidateCountSql,
            parameters
                .Where(parameter => parameter.ParameterName != "@QueryVectorJson")
                .Select(CloneParameter),
            CommandType.Text,
            cancellationToken) ?? 0;

        if (candidateCount == 0)
        {
            return [];
        }

        var safeLimit = Math.Max(1, limit);
        var searchParameters = parameters.Select(CloneParameter).ToList();
        string searchSql;
        if (candidateCount > AnnCandidateThreshold)
        {
            await EnsureVectorIndexAsync(registeredStore, cancellationToken);
            var vectorType = GetVectorType(registeredStore);
            var approximateFilter = BuildFilter(distinctCategories, maxLectureNumber, distinctMaterialIds, "v");
            searchSql = $$"""
                SELECT TOP ({{safeLimit}}) WITH APPROXIMATE
                    v.ChunkID,
                    CAST(1.0 - result.distance AS REAL) AS Score
                FROM VECTOR_SEARCH(
                    TABLE = dbo.[{{registeredStore.TableName}}] AS v,
                    COLUMN = Embedding,
                    SIMILAR_TO = CAST(@QueryVectorJson AS {{vectorType}}),
                    METRIC = 'cosine'
                ) AS result
                WHERE {{approximateFilter.Sql}}
                ORDER BY result.distance ASC;
                """;
        }
        else
        {
            var vectorType = GetVectorType(registeredStore);
            searchSql = $$"""
                DECLARE @QueryVector {{vectorType}} = CAST(@QueryVectorJson AS {{vectorType}});
                SELECT TOP (@Limit)
                    ChunkID,
                    CAST(1.0 - VECTOR_DISTANCE('cosine', @QueryVector, Embedding) AS REAL) AS Score
                FROM dbo.[{{registeredStore.TableName}}]
                WHERE {{filter.Sql}}
                ORDER BY VECTOR_DISTANCE('cosine', @QueryVector, Embedding) ASC, ChunkID ASC;
                """;
            searchParameters.Add(new SqlParameter("@Limit", SqlDbType.Int) { Value = safeLimit });
        }

        var scoreRows = await sqlExecutor.QueryAsync(searchSql, searchParameters, CommandType.Text, cancellationToken);
        if (scoreRows.Count == 0)
        {
            return [];
        }

        var hitScores = scoreRows.ToDictionary(
            row => Convert.ToInt64(row["ChunkID"]),
            row => Convert.ToSingle(row["Score"]));
        var ids = hitScores.Keys.ToList();
        var paramNames = ids.Select((_, index) => $"@id{index}").ToList();
        var idParameters = ids
            .Select((id, index) => new SqlParameter($"@id{index}", SqlDbType.Int) { Value = checked((int)id) })
            .ToArray();

        var hydrationSql = $"""
            SELECT c.ChunkID, c.MaterialID, m.CourseCode, m.Category, m.LectureNumber,
                   c.PageOrSlideNo, c.SectionTitle, c.TextContent
            FROM dbo.Material_Chunk c
            INNER JOIN dbo.Course_Material m ON m.MaterialID = c.MaterialID
            WHERE c.ChunkID IN ({string.Join(", ", paramNames)})
            """;
        var rows = await sqlExecutor.QueryAsync(hydrationSql, idParameters, CommandType.Text, cancellationToken);

        return rows
            .Select(row =>
            {
                var chunkId = Convert.ToInt64(row["ChunkID"]);
                return new VectorSearchHit(
                    chunkId,
                    Convert.ToInt32(row["MaterialID"]),
                    Convert.ToString(row["CourseCode"]) ?? string.Empty,
                    Convert.ToString(row["Category"]) ?? string.Empty,
                    Convert.ToInt32(row["LectureNumber"]),
                    row["PageOrSlideNo"] is null ? null : Convert.ToInt32(row["PageOrSlideNo"]),
                    row["SectionTitle"] as string,
                    hitScores.GetValueOrDefault(chunkId),
                    Convert.ToString(row["TextContent"]) ?? string.Empty);
            })
            .OrderByDescending(hit => hit.Score)
            .ToList();
    }

    public Task DeleteByMaterialAsync(int materialId, CancellationToken cancellationToken = default) =>
        DeleteByMaterialAsync(materialId, sqlExecutor, cancellationToken);

    public async Task DeleteByMaterialAsync(
        int materialId,
        ISqlExecutor transactionExecutor,
        CancellationToken cancellationToken = default)
    {
        var stores = await transactionExecutor.QueryAsync(
            $"""
            SELECT ModelIdentityHash, Dimensions, VectorTableName
            FROM {RegistryTable}
            """,
            cancellationToken: cancellationToken);

        foreach (var row in stores)
        {
            var modelHash = Convert.ToString(row["ModelIdentityHash"]) ?? string.Empty;
            var dimensions = Convert.ToInt32(row["Dimensions"]);
            var store = CreateStoreKey(modelHash, dimensions);
            ValidateRegisteredTableName(row, store);

            await transactionExecutor.ExecuteAsync(
                $"DELETE FROM dbo.[{store.TableName}] WHERE MaterialID = @MaterialID",
                [new SqlParameter("@MaterialID", SqlDbType.Int) { Value = materialId }],
                CommandType.Text,
                cancellationToken);
        }
    }

    private async Task EnsureStoreAsync(StoreKey store, CancellationToken cancellationToken)
    {
        if (_initializedStores.ContainsKey(store.TableName))
        {
            return;
        }

        await _storeInitLock.WaitAsync(cancellationToken);
        try
        {
            if (_initializedStores.ContainsKey(store.TableName))
            {
                return;
            }

            await sqlExecutor.ExecuteInTransactionAsync(async (transaction, ct) =>
            {
                await transaction.ExecuteAsync(
                    """
                    DECLARE @LockResult INT;
                    EXEC @LockResult = sys.sp_getapplock
                        @Resource = @LockResource,
                        @LockMode = 'Exclusive',
                        @LockOwner = 'Transaction',
                        @LockTimeout = 30000;
                    IF @LockResult < 0
                        THROW 51000, 'Timed out acquiring the SQL vector-store creation lock.', 1;
                    """,
                    [new SqlParameter("@LockResource", $"RagVectorStore:{store.TableName}")],
                    CommandType.Text,
                    ct);

                var vectorType = GetVectorType(store);
                var sql = $$"""
                    IF NOT EXISTS
                    (
                        SELECT 1
                        FROM dbo.Vector_Index_Registry
                        WHERE ModelIdentityHash = @ModelIdentityHash
                          AND Dimensions = @Dimensions
                    )
                    BEGIN
                        INSERT INTO dbo.Vector_Index_Registry
                            (ModelIdentityHash, ModelName, Dimensions,
                             VectorBaseType, VectorTableName, VectorIndexName)
                        VALUES
                            (@ModelIdentityHash, @ModelName, @Dimensions,
                             @VectorBaseType, @VectorTableName, @VectorIndexName);
                    END;

                    IF OBJECT_ID(N'dbo.{{store.TableName}}', N'U') IS NULL
                    BEGIN
                        CREATE TABLE dbo.[{{store.TableName}}]
                        (
                            ChunkID INT NOT NULL,
                            MaterialID INT NOT NULL,
                            CourseCode VARCHAR(20) NOT NULL,
                            Category VARCHAR(30) NOT NULL,
                            LectureNumber INT NOT NULL,
                            PageOrSlideNo INT NULL,
                            SectionTitle NVARCHAR(250) NULL,
                            Embedding {{vectorType}} NOT NULL,
                            CONSTRAINT [PK_{{store.TableName}}] PRIMARY KEY CLUSTERED (ChunkID)
                        );

                        CREATE INDEX [IX_{{store.TableName}}_Filters]
                            ON dbo.[{{store.TableName}}] (CourseCode, Category, LectureNumber);
                        CREATE INDEX [IX_{{store.TableName}}_Material]
                            ON dbo.[{{store.TableName}}] (MaterialID, ChunkID);
                    END;
                    """;

                await transaction.ExecuteAsync(
                    sql,
                    [
                        new SqlParameter("@ModelIdentityHash", SqlDbType.Char, 64) { Value = store.ModelIdentityHash },
                        new SqlParameter("@ModelName", SqlDbType.NVarChar, 512) { Value = options.Embedding.Model },
                        new SqlParameter("@Dimensions", SqlDbType.Int) { Value = store.Dimensions },
                        new SqlParameter("@VectorBaseType", SqlDbType.VarChar, 8) { Value = store.BaseType },
                        new SqlParameter("@VectorTableName", SqlDbType.NVarChar, 128) { Value = store.TableName },
                        new SqlParameter("@VectorIndexName", SqlDbType.NVarChar, 128) { Value = store.IndexName }
                    ],
                    CommandType.Text,
                    ct);

                return true;
            }, cancellationToken);

            _initializedStores.TryAdd(store.TableName, 0);
        }
        finally
        {
            _storeInitLock.Release();
        }
    }

    private async Task<StoreKey?> GetRegisteredStoreAsync(
        StoreKey expectedStore,
        CancellationToken cancellationToken)
    {
        var rows = await sqlExecutor.QueryAsync(
            """
            SELECT ModelIdentityHash, Dimensions, VectorBaseType, VectorTableName
            FROM dbo.Vector_Index_Registry
            WHERE ModelIdentityHash = @ModelIdentityHash
              AND Dimensions = @Dimensions
            """,
            [
                new SqlParameter("@ModelIdentityHash", SqlDbType.Char, 64) { Value = expectedStore.ModelIdentityHash },
                new SqlParameter("@Dimensions", SqlDbType.Int) { Value = expectedStore.Dimensions }
            ],
            CommandType.Text,
            cancellationToken);

        if (rows.Count == 0)
        {
            return null;
        }

        ValidateRegisteredTableName(rows[0], expectedStore);
        var baseType = Convert.ToString(rows[0]["VectorBaseType"]);
        if (!string.Equals(baseType, expectedStore.BaseType, StringComparison.Ordinal))
        {
            throw new InvalidOperationException(
                $"SQL vector registry base type '{baseType}' does not match expected '{expectedStore.BaseType}' for {expectedStore.Dimensions} dimensions.");
        }

        return expectedStore;
    }

    private async Task EnsureVectorIndexAsync(StoreKey store, CancellationToken cancellationToken)
    {
        if (_initializedVectorIndexes.ContainsKey(store.TableName))
        {
            return;
        }

        var sql = $$"""
            DECLARE @LockResult INT;
            EXEC @LockResult = sys.sp_getapplock
                @Resource = @LockResource,
                @LockMode = 'Exclusive',
                @LockOwner = 'Session',
                @LockTimeout = 30000;
            IF @LockResult < 0
                THROW 51000, 'Timed out acquiring the SQL vector-index creation lock.', 1;

            IF NOT EXISTS
            (
                SELECT 1
                FROM sys.vector_indexes AS vi
                INNER JOIN sys.indexes AS i
                    ON i.object_id = vi.object_id
                   AND i.index_id = vi.index_id
                WHERE vi.object_id = OBJECT_ID(N'dbo.{{store.TableName}}')
                  AND i.name = N'{{store.IndexName}}'
            )
            BEGIN
                CREATE VECTOR INDEX [{{store.IndexName}}]
                    ON dbo.[{{store.TableName}}] (Embedding)
                    WITH (TYPE = 'DiskANN', METRIC = 'cosine');
            END;

            EXEC sys.sp_releaseapplock
                @Resource = @LockResource,
                @LockOwner = 'Session';
            """;

        await sqlExecutor.ExecuteAsync(
            sql,
            [new SqlParameter("@LockResource", $"RagVectorIndex:{store.TableName}")],
            CommandType.Text,
            cancellationToken);
        _initializedVectorIndexes.TryAdd(store.TableName, 0);
    }

    private static FilterParts BuildFilter(
        IReadOnlyList<string> categories,
        int? maxLectureNumber,
        IReadOnlyList<int>? materialIds = null,
        string? tableAlias = null)
    {
        var prefix = string.IsNullOrWhiteSpace(tableAlias) ? string.Empty : $"{tableAlias}.";
        var categoryParameters = categories
            .Select((_, index) => $"@Category{index}")
            .ToList();
        var conditions = new List<string>
        {
            $"{prefix}CourseCode = @CourseCode",
            $"{prefix}Category IN ({string.Join(", ", categoryParameters)})"
        };
        if (maxLectureNumber.HasValue)
        {
            conditions.Add($"{prefix}LectureNumber <= @MaxLectureNumber");
        }
        var materialIdParameters = materialIds?
            .Select((_, index) => $"@MaterialId{index}")
            .ToList();
        if (materialIdParameters is { Count: > 0 })
        {
            conditions.Add($"{prefix}MaterialID IN ({string.Join(", ", materialIdParameters)})");
        }

        var parameters = categories
            .Select((category, index) => new SqlParameter($"@Category{index}", SqlDbType.VarChar, 30) { Value = category })
            .ToList();
        if (maxLectureNumber.HasValue)
        {
            parameters.Add(new SqlParameter("@MaxLectureNumber", SqlDbType.Int) { Value = maxLectureNumber.Value });
        }
        if (materialIds is not null)
        {
            parameters.AddRange(materialIds.Select((materialId, index) =>
                new SqlParameter($"@MaterialId{index}", SqlDbType.Int) { Value = materialId }));
        }

        return new FilterParts(string.Join(" AND ", conditions), parameters);
    }

    private static StoreKey CreateStoreKey(string modelIdentityHash, int dimensions)
    {
        if (modelIdentityHash.Length != 64 || modelIdentityHash.Any(character => !Uri.IsHexDigit(character)))
        {
            throw new InvalidOperationException("Embedding model identity hash must be a SHA-256 hexadecimal value.");
        }

        if (dimensions <= 0 || dimensions > Float16DimensionLimit)
        {
            throw new InvalidOperationException(
                $"Embedding dimension {dimensions} is unsupported by SQL Server VECTOR. Use 1-{Float16DimensionLimit} dimensions.");
        }

        var baseType = dimensions <= Float32DimensionLimit ? "float32" : "float16";
        var tableName = $"RagVector_{modelIdentityHash}_{dimensions}";
        var indexName = $"VIX_{modelIdentityHash}_{dimensions}";
        return new StoreKey(modelIdentityHash, dimensions, baseType, tableName, indexName);
    }

    private static SqlParameter CloneParameter(SqlParameter parameter) =>
        new(parameter.ParameterName, parameter.SqlDbType, parameter.Size) { Value = parameter.Value };

    private static string GetVectorType(StoreKey store) =>
        store.BaseType == "float16"
            ? $"VECTOR({store.Dimensions}, float16)"
            : $"VECTOR({store.Dimensions})";

    private static void ValidateChunks(IReadOnlyList<IndexedChunkPoint> chunks, int dimensions)
    {
        var ids = new HashSet<long>();
        foreach (var chunk in chunks)
        {
            if (chunk.Vector.Length != dimensions)
            {
                throw new InvalidOperationException(
                    "All vectors in an upsert batch must have the same dimension.");
            }

            if (chunk.Vector.Any(value => !float.IsFinite(value)))
            {
                throw new InvalidOperationException("Embedding vectors cannot contain NaN or infinite values.");
            }

            if (!ids.Add(chunk.ChunkId))
            {
                throw new InvalidOperationException($"Upsert batch contains duplicate ChunkID {chunk.ChunkId}.");
            }

            _ = checked((int)chunk.ChunkId);
        }
    }

    private static void ValidateRegisteredTableName(
        IReadOnlyDictionary<string, object?> row,
        StoreKey expectedStore)
    {
        var modelHash = Convert.ToString(row["ModelIdentityHash"]) ?? string.Empty;
        var dimensions = Convert.ToInt32(row["Dimensions"]);
        var tableName = Convert.ToString(row["VectorTableName"]) ?? string.Empty;
        var expected = CreateStoreKey(modelHash, dimensions);

        if (!string.Equals(modelHash, expectedStore.ModelIdentityHash, StringComparison.Ordinal) ||
            dimensions != expectedStore.Dimensions ||
            !string.Equals(tableName, expected.TableName, StringComparison.Ordinal))
        {
            throw new InvalidOperationException("SQL vector registry contains an unexpected vector table name.");
        }
    }

    private sealed record StoreKey(
        string ModelIdentityHash,
        int Dimensions,
        string BaseType,
        string TableName,
        string IndexName);

    private sealed record FilterParts(string Sql, IReadOnlyList<SqlParameter> Parameters);

    private sealed record StoredChunk(
        int ChunkId,
        int MaterialId,
        string CourseCode,
        string Category,
        int LectureNumber,
        int? PageOrSlideNo,
        string? SectionTitle,
        float[] Vector);
}
