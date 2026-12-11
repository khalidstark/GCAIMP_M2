using System.Data;
using Gcaimp.Api.Data;
using Gcaimp.Api.Rag.Configuration;
using Gcaimp.Api.Rag.Models;
using Microsoft.Data.SqlClient;
using Qdrant.Client;
using Qdrant.Client.Grpc;

namespace Gcaimp.Api.Rag.VectorStore;

public sealed class QdrantVectorIndexService(
    RagOptions options,
    ISqlExecutor sqlExecutor) : IVectorIndexService, IDisposable
{
    private readonly QdrantClient _client = new(options.QdrantHost, options.QdrantPort, https: false);
    private readonly SemaphoreSlim _collectionInitLock = new(1, 1);
    private readonly HashSet<string> _initializedCollections = new(StringComparer.Ordinal);

    public async Task UpsertChunksAsync(
        IReadOnlyList<IndexedChunkPoint> chunks,
        CancellationToken cancellationToken = default)
    {
        if (chunks.Count == 0)
        {
            return;
        }

        var dimensions = chunks[0].Vector.Length;
        if (dimensions == 0)
        {
            throw new InvalidOperationException("Embedding vector cannot be empty.");
        }

        var collectionName = GetCollectionName(dimensions);
        await EnsureCollectionAsync(collectionName, (ulong)dimensions, cancellationToken);

        var points = chunks.Select(chunk =>
        {
            var point = new PointStruct
            {
                Id = (ulong)chunk.ChunkId,
                Vectors = chunk.Vector
            };

            point.Payload["chunkId"] = chunk.ChunkId;
            point.Payload["materialId"] = (long)chunk.MaterialId;
            point.Payload["courseCode"] = chunk.CourseCode;
            point.Payload["category"] = chunk.Category;
            point.Payload["lectureNumber"] = (long)chunk.LectureNumber;
            if (chunk.PageOrSlideNo.HasValue)
            {
                point.Payload["pageOrSlideNo"] = (long)chunk.PageOrSlideNo.Value;
            }
            if (!string.IsNullOrWhiteSpace(chunk.SectionTitle))
            {
                point.Payload["sectionTitle"] = chunk.SectionTitle;
            }

            return point;
        }).ToList();

        const int batchSize = 100;
        for (var i = 0; i < points.Count; i += batchSize)
        {
            var batch = points.Skip(i).Take(batchSize).ToList();
            await _client.UpsertAsync(collectionName, batch, wait: true, cancellationToken: cancellationToken);
        }
    }

    public async Task<IReadOnlyList<VectorSearchHit>> SearchAsync(
        string courseCode,
        float[] queryVector,
        IReadOnlyCollection<string> categories,
        int? maxLectureNumber = null,
        int limit = 8,
        CancellationToken cancellationToken = default)
    {
        if (queryVector.Length == 0 || categories.Count == 0)
        {
            return [];
        }

        var collectionName = GetCollectionName(queryVector.Length);
        var exists = await _client.CollectionExistsAsync(collectionName, cancellationToken);
        if (!exists)
        {
            return [];
        }

        var filter = new Filter();
        filter.Must.Add(Conditions.MatchKeyword("courseCode", courseCode.Trim()));
        filter.Must.Add(Conditions.Match("category", categories.ToList()));

        if (maxLectureNumber.HasValue)
        {
            filter.Must.Add(Conditions.Range("lectureNumber", new Qdrant.Client.Grpc.Range
            {
                Lte = maxLectureNumber.Value
            }));
        }

        var scored = await _client.QueryAsync(
            collectionName,
            query: queryVector,
            filter: filter,
            limit: (ulong)Math.Max(1, limit),
            cancellationToken: cancellationToken);

        if (scored.Count == 0)
        {
            return [];
        }

        var hitScores = new Dictionary<long, float>();
        foreach (var point in scored)
        {
            var chunkId = point.Id.HasNum
                ? (long)point.Id.Num
                : (point.Payload.TryGetValue("chunkId", out var val) ? val.IntegerValue : 0L);

            if (chunkId > 0)
            {
                hitScores[chunkId] = point.Score;
            }
        }

        if (hitScores.Count == 0)
        {
            return [];
        }

        // Hydrate TextContent from SQL Server Material_Chunk so deleted chunks never produce ghost citations.
        var ids = hitScores.Keys.ToList();
        var paramNames = ids.Select((_, idx) => $"@id{idx}").ToList();
        var parameters = ids.Select((id, idx) => new SqlParameter($"@id{idx}", id)).ToArray();

        var sql = $"""
            SELECT c.ChunkID, c.MaterialID, m.CourseCode, m.Category, m.LectureNumber,
                   c.PageOrSlideNo, c.SectionTitle, c.TextContent
            FROM dbo.Material_Chunk c
            INNER JOIN dbo.Course_Material m ON m.MaterialID = c.MaterialID
            WHERE c.ChunkID IN ({string.Join(", ", paramNames)})
            """;

        var rows = await sqlExecutor.QueryAsync(sql, parameters, CommandType.Text, cancellationToken);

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
            .OrderByDescending(h => h.Score)
            .ToList();
    }

    public async Task DeleteByMaterialAsync(int materialId, CancellationToken cancellationToken = default)
    {
        var collections = await _client.ListCollectionsAsync(cancellationToken);
        var prefix = $"{options.QdrantCollectionPrefix}_";

        foreach (var collection in collections)
        {
            if (!collection.StartsWith(prefix, StringComparison.Ordinal))
            {
                continue;
            }

            await _client.DeleteAsync(
                collection,
                Conditions.Match("materialId", (long)materialId),
                wait: true,
                cancellationToken: cancellationToken);
        }
    }

    public string GetCollectionName(int dimensions) =>
        $"{options.QdrantCollectionPrefix}_{dimensions}";

    private async Task EnsureCollectionAsync(
        string collectionName,
        ulong dimensions,
        CancellationToken cancellationToken)
    {
        if (_initializedCollections.Contains(collectionName))
        {
            return;
        }

        await _collectionInitLock.WaitAsync(cancellationToken);
        try
        {
            if (_initializedCollections.Contains(collectionName))
            {
                return;
            }

            var exists = await _client.CollectionExistsAsync(collectionName, cancellationToken);
            if (!exists)
            {
                await _client.CreateCollectionAsync(
                    collectionName,
                    new VectorParams
                    {
                        Size = dimensions,
                        Distance = Distance.Cosine
                    },
                    hnswConfig: new HnswConfigDiff
                    {
                        M = 16,
                        EfConstruct = 100
                    },
                    cancellationToken: cancellationToken);

                await _client.CreatePayloadIndexAsync(collectionName, "courseCode", PayloadSchemaType.Keyword, cancellationToken: cancellationToken);
                await _client.CreatePayloadIndexAsync(collectionName, "category", PayloadSchemaType.Keyword, cancellationToken: cancellationToken);
                await _client.CreatePayloadIndexAsync(collectionName, "materialId", PayloadSchemaType.Integer, cancellationToken: cancellationToken);
                await _client.CreatePayloadIndexAsync(collectionName, "lectureNumber", PayloadSchemaType.Integer, cancellationToken: cancellationToken);
            }

            _initializedCollections.Add(collectionName);
        }
        finally
        {
            _collectionInitLock.Release();
        }
    }

    public void Dispose() => _client.Dispose();
}
