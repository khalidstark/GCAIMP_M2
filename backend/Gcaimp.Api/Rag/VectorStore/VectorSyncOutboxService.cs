using System.Data;
using System.Text.Json;
using Gcaimp.Api.Data;
using Gcaimp.Api.Rag.Clients;
using Gcaimp.Api.Rag.Models;
using Microsoft.Data.SqlClient;

namespace Gcaimp.Api.Rag.VectorStore;

public sealed class VectorSyncOutboxService(
    ISqlExecutor sqlExecutor,
    IVectorIndexService vectorIndex,
    IEmbeddingClient embeddingClient,
    ILogger<VectorSyncOutboxService> logger)
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);
    private readonly SemaphoreSlim _syncLock = new(1, 1);

    public async Task<int> ProcessPendingAsync(CancellationToken cancellationToken = default)
    {
        await _syncLock.WaitAsync(cancellationToken);
        try
        {
            var rows = await sqlExecutor.QueryAsync(
                """
                SELECT OutboxID, MaterialID, CourseCode, Action, PayloadJson, RetryCount
                FROM dbo.Vector_Sync_Outbox
                WHERE Status IN ('Pending', 'Failed') AND RetryCount < 10
                ORDER BY OutboxID ASC
                """,
                cancellationToken: cancellationToken);

            var processedCount = 0;

            foreach (var row in rows)
            {
                var outboxId = Convert.ToInt64(row["OutboxID"]);
                var materialId = Convert.ToInt32(row["MaterialID"]);
                var courseCode = Convert.ToString(row["CourseCode"]) ?? string.Empty;
                var action = Convert.ToString(row["Action"]) ?? string.Empty;
                var payloadJson = row["PayloadJson"] as string;

                try
                {
                    if (string.Equals(action, "Delete", StringComparison.OrdinalIgnoreCase))
                    {
                        await vectorIndex.DeleteByMaterialAsync(materialId, cancellationToken);
                    }
                    else if (string.Equals(action, "Upsert", StringComparison.OrdinalIgnoreCase))
                    {
                        await ProcessUpsertAsync(materialId, courseCode, payloadJson, cancellationToken);
                    }

                    await sqlExecutor.ExecuteAsync(
                        """
                        UPDATE dbo.Vector_Sync_Outbox
                        SET Status = 'Done',
                            PayloadJson = NULL,
                            LastError = NULL,
                            ProcessedAt = GETDATE()
                        WHERE OutboxID = @OutboxID
                        """,
                        [new SqlParameter("@OutboxID", outboxId)],
                        CommandType.Text,
                        cancellationToken);

                    processedCount++;
                }
                catch (Exception ex) when (ex is not OperationCanceledException)
                {
                    logger.LogWarning(ex,
                        "Vector outbox sync failed for OutboxID={OutboxId}, MaterialID={MaterialId}, Action={Action}.",
                        outboxId, materialId, action);

                    var truncatedError = ex.Message.Length <= 950 ? ex.Message : ex.Message[..950];
                    await sqlExecutor.ExecuteAsync(
                        """
                        UPDATE dbo.Vector_Sync_Outbox
                        SET Status = 'Failed',
                            RetryCount = RetryCount + 1,
                            LastError = @LastError
                        WHERE OutboxID = @OutboxID
                        """,
                        [
                            new SqlParameter("@LastError", truncatedError),
                            new SqlParameter("@OutboxID", outboxId)
                        ],
                        CommandType.Text,
                        cancellationToken);
                }
            }

            return processedCount;
        }
        finally
        {
            _syncLock.Release();
        }
    }

    public async Task TryProcessPendingAsync(CancellationToken cancellationToken = default)
    {
        try
        {
            await ProcessPendingAsync(cancellationToken);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            logger.LogWarning(ex, "Immediate vector outbox sync deferred; background retry will handle pending items.");
        }
    }

    private async Task ProcessUpsertAsync(
        int materialId,
        string courseCode,
        string? payloadJson,
        CancellationToken cancellationToken)
    {
        var materialRows = await sqlExecutor.QueryAsync(
            """
            SELECT MaterialID, Category, LectureNumber
            FROM dbo.Course_Material
            WHERE MaterialID = @MaterialID
            """,
            [new SqlParameter("@MaterialID", materialId)],
            CommandType.Text,
            cancellationToken);

        if (materialRows.Count == 0)
        {
            // Material was already deleted before this Upsert ran; its Delete outbox entry handles cleanup.
            return;
        }

        var category = Convert.ToString(materialRows[0]["Category"]) ?? string.Empty;
        var lectureNumber = Convert.ToInt32(materialRows[0]["LectureNumber"]);

        List<IndexedChunkPoint> points;
        if (!string.IsNullOrWhiteSpace(payloadJson))
        {
            var payload = JsonSerializer.Deserialize<OutboxUpsertPayload>(payloadJson, JsonOptions);
            if (payload is not null &&
                payload.Chunks.Count > 0 &&
                string.Equals(payload.EmbeddingModelIdentity, embeddingClient.ModelIdentity, StringComparison.Ordinal))
            {
                points = payload.Chunks.Select(c => new IndexedChunkPoint(
                    c.ChunkId,
                    materialId,
                    courseCode,
                    string.IsNullOrWhiteSpace(c.Category) ? category : c.Category,
                    c.LectureNumber,
                    c.PageOrSlideNo,
                    c.SectionTitle,
                    c.Vector)).ToList();

                await vectorIndex.UpsertChunksAsync(points, cancellationToken);
                return;
            }
        }

        // Fallback if PayloadJson is absent: embed directly from Material_Chunk.
        var chunkRows = await sqlExecutor.QueryAsync(
            """
            SELECT ChunkID, PageOrSlideNo, SectionTitle, TextContent
            FROM dbo.Material_Chunk
            WHERE MaterialID = @MaterialID
            ORDER BY ChunkIndex ASC
            """,
            [new SqlParameter("@MaterialID", materialId)],
            CommandType.Text,
            cancellationToken);

        if (chunkRows.Count == 0)
        {
            return;
        }

        var texts = chunkRows.Select(r => Convert.ToString(r["TextContent"]) ?? string.Empty).ToList();
        var vectors = await embeddingClient.EmbedDocumentsAsync(
            texts.Select(text => new EmbeddingInput(text)).ToList(),
            cancellationToken);

        points = new List<IndexedChunkPoint>(chunkRows.Count);
        for (var i = 0; i < chunkRows.Count; i++)
        {
            points.Add(new IndexedChunkPoint(
                Convert.ToInt64(chunkRows[i]["ChunkID"]),
                materialId,
                courseCode,
                category,
                lectureNumber,
                chunkRows[i]["PageOrSlideNo"] is null ? null : Convert.ToInt32(chunkRows[i]["PageOrSlideNo"]),
                chunkRows[i]["SectionTitle"] as string,
                vectors[i]));
        }

        await vectorIndex.UpsertChunksAsync(points, cancellationToken);
        await sqlExecutor.ExecuteAsync(
            """
            UPDATE dbo.Material_Chunk
            SET EmbeddingModel = @EmbeddingModel
            WHERE MaterialID = @MaterialID
            """,
            [
                new SqlParameter("@EmbeddingModel", embeddingClient.ModelName),
                new SqlParameter("@MaterialID", materialId)
            ],
            CommandType.Text,
            cancellationToken);
    }
}

public sealed class VectorSyncBackgroundService(
    VectorSyncOutboxService outboxService,
    ILogger<VectorSyncBackgroundService> logger) : BackgroundService
{
    private static readonly TimeSpan PollInterval = TimeSpan.FromSeconds(15);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        // Short initial delay so Kestrel startup is never blocked.
        await Task.Delay(TimeSpan.FromSeconds(2), stoppingToken);

        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                await outboxService.ProcessPendingAsync(stoppingToken);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                logger.LogDebug(ex, "Background vector outbox poll failed; will retry on next interval.");
            }

            await Task.Delay(PollInterval, stoppingToken);
        }
    }
}
