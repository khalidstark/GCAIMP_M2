using System.Data;
using System.Text.Json;
using System.Text.RegularExpressions;
using Gcaimp.Api.Data;
using Gcaimp.Api.Rag.Clients;
using Gcaimp.Api.Rag.Models;
using Gcaimp.Api.Rag.VectorStore;
using Microsoft.Data.SqlClient;

namespace Gcaimp.Api.Rag.Ingestion;

public sealed partial class MaterialIngestionService(
    ISqlExecutor sqlExecutor,
    DocumentTextExtractor extractor,
    TextChunker chunker,
    IEmbeddingClient embeddingClient,
    VectorSyncOutboxService outboxService,
    IWebHostEnvironment environment)
{
    private const long MaxFileSizeBytes = 50 * 1024 * 1024;
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    private static readonly HashSet<string> AllowedExtensions = new(StringComparer.OrdinalIgnoreCase)
    {
        ".pdf", ".pptx", ".docx", ".txt", ".md"
    };

    public async Task<CourseMaterialDto> IngestAsync(
        string courseCode,
        int uploadedByMemberId,
        IFormFile file,
        string category,
        string title,
        int? lectureNumber,
        int? semesterId,
        CancellationToken cancellationToken = default)
    {
        if (file is null || file.Length == 0)
        {
            throw new ArgumentException("Uploaded file is empty.", nameof(file));
        }

        if (file.Length > MaxFileSizeBytes)
        {
            throw new ArgumentException("File exceeds the 50 MB maximum upload size.", nameof(file));
        }

        var extension = Path.GetExtension(file.FileName);
        if (string.IsNullOrWhiteSpace(extension) || !AllowedExtensions.Contains(extension))
        {
            throw new ArgumentException(
                $"Unsupported file type '{extension}'. Allowed types: .pdf, .pptx, .docx, .txt, .md.",
                nameof(file));
        }

        var canonicalCategory = MaterialCategories.All.FirstOrDefault(
            c => string.Equals(c, category?.Trim(), StringComparison.OrdinalIgnoreCase))
            ?? throw new ArgumentException(
                "Invalid category. Must be one of: Textbook, Slide, Assignment, Exam.",
                nameof(category));

        var courseExists = await sqlExecutor.ExecuteScalarAsync<int?>(
            "SELECT 1 FROM dbo.Course WHERE CourseCode = @CourseCode",
            [new SqlParameter("@CourseCode", courseCode.Trim())],
            CommandType.Text,
            cancellationToken);

        if (courseExists is null)
        {
            throw new KeyNotFoundException($"Course '{courseCode}' does not exist.");
        }

        var resolvedLectureNumber = await ResolveLectureNumberAsync(
            courseCode.Trim(), canonicalCategory, file.FileName, lectureNumber, cancellationToken);

        var webRoot = environment.WebRootPath ?? Path.Combine(environment.ContentRootPath, "wwwroot");
        var safeCourseDir = SanitizePathSegment(courseCode.Trim());
        var materialsDir = Path.Combine(webRoot, "uploads", "materials", safeCourseDir);
        Directory.CreateDirectory(materialsDir);

        var storedFileName = $"{Guid.NewGuid():N}{extension.ToLowerInvariant()}";
        var fullFilePath = Path.Combine(materialsDir, storedFileName);
        var relativeFilePath = $"/uploads/materials/{safeCourseDir}/{storedFileName}";

        await using (var stream = File.Create(fullFilePath))
        {
            await file.CopyToAsync(stream, cancellationToken);
        }

        try
        {
            IReadOnlyList<ExtractedSegment> segments;
            await using (var readStream = File.OpenRead(fullFilePath))
            {
                segments = await extractor.ExtractAsync(readStream, file.FileName, cancellationToken);
            }

            var outline = chunker.BuildOutline(segments);
            var chunks = chunker.ChunkSegments(segments);
            if (chunks.Count == 0)
            {
                throw new InvalidOperationException(
                    $"No readable text or visual content could be extracted from '{file.FileName}'.");
            }

            var embeddings = await embeddingClient.EmbedDocumentsAsync(
                chunks.Select(c => new EmbeddingInput(c.TextContent, c.SectionTitle, c.Images)).ToList(),
                cancellationToken);

            var outlineJson = JsonSerializer.Serialize(outline, JsonOptions);
            var cleanTitle = string.IsNullOrWhiteSpace(title)
                ? Path.GetFileNameWithoutExtension(file.FileName)
                : title.Trim();
            var contentType = string.IsNullOrWhiteSpace(file.ContentType)
                ? "application/octet-stream"
                : file.ContentType;

            var (materialId, uploadedAt) = await sqlExecutor.ExecuteInTransactionAsync(async (tx, ct) =>
            {
                var insertedMaterialRows = await tx.QueryAsync(
                    """
                    INSERT INTO dbo.Course_Material
                        (CourseCode, SemesterID, UploadedByMemberID, Category, Title, LectureNumber,
                         FileName, FilePath, ContentType, PageOrSlideCount, ExtractedOutlineJson)
                    VALUES
                        (@CourseCode, @SemesterID, @UploadedByMemberID, @Category, @Title, @LectureNumber,
                         @FileName, @FilePath, @ContentType, @PageOrSlideCount, @ExtractedOutlineJson);

                    SELECT CAST(SCOPE_IDENTITY() AS INT) AS MaterialID, GETDATE() AS UploadedAt;
                    """,
                    [
                        new SqlParameter("@CourseCode", courseCode.Trim()),
                        new SqlParameter("@SemesterID", (object?)semesterId ?? DBNull.Value),
                        new SqlParameter("@UploadedByMemberID", uploadedByMemberId),
                        new SqlParameter("@Category", canonicalCategory),
                        new SqlParameter("@Title", cleanTitle),
                        new SqlParameter("@LectureNumber", resolvedLectureNumber),
                        new SqlParameter("@FileName", Path.GetFileName(file.FileName)),
                        new SqlParameter("@FilePath", relativeFilePath),
                        new SqlParameter("@ContentType", contentType),
                        new SqlParameter("@PageOrSlideCount", segments.Count),
                        new SqlParameter("@ExtractedOutlineJson", outlineJson)
                    ],
                    CommandType.Text,
                    ct);

                var newMaterialId = Convert.ToInt32(insertedMaterialRows[0]["MaterialID"]);
                var createdAt = Convert.ToDateTime(insertedMaterialRows[0]["UploadedAt"]);

                var outboxChunks = new List<OutboxChunkVector>(chunks.Count);
                for (var i = 0; i < chunks.Count; i++)
                {
                    var chunk = chunks[i];
                    var chunkId = await tx.ExecuteScalarAsync<int>(
                        """
                        INSERT INTO dbo.Material_Chunk
                            (MaterialID, ChunkIndex, PageOrSlideNo, SectionTitle, TextContent, TokenEstimate, EmbeddingModel)
                        VALUES
                            (@MaterialID, @ChunkIndex, @PageOrSlideNo, @SectionTitle, @TextContent, @TokenEstimate, @EmbeddingModel);

                        SELECT CAST(SCOPE_IDENTITY() AS INT);
                        """,
                        [
                            new SqlParameter("@MaterialID", newMaterialId),
                            new SqlParameter("@ChunkIndex", chunk.ChunkIndex),
                            new SqlParameter("@PageOrSlideNo", (object?)chunk.PageOrSlideNo ?? DBNull.Value),
                            new SqlParameter("@SectionTitle", (object?)chunk.SectionTitle ?? DBNull.Value),
                            new SqlParameter("@TextContent", chunk.TextContent),
                            new SqlParameter("@TokenEstimate", chunk.TokenEstimate),
                            new SqlParameter("@EmbeddingModel", embeddingClient.ModelName)
                        ],
                        CommandType.Text,
                        ct);

                    outboxChunks.Add(new OutboxChunkVector(
                        chunkId,
                        resolvedLectureNumber,
                        chunk.PageOrSlideNo,
                        chunk.SectionTitle,
                        canonicalCategory,
                        embeddings[i]));
                }

                var outboxPayloadJson = JsonSerializer.Serialize(
                    new OutboxUpsertPayload(embeddingClient.ModelName, outboxChunks, embeddingClient.ModelIdentity),
                    JsonOptions);

                await tx.ExecuteAsync(
                    """
                    INSERT INTO dbo.Vector_Sync_Outbox
                        (MaterialID, CourseCode, Action, PayloadJson, Status)
                    VALUES
                        (@MaterialID, @CourseCode, 'Upsert', @PayloadJson, 'Pending');
                    """,
                    [
                        new SqlParameter("@MaterialID", newMaterialId),
                        new SqlParameter("@CourseCode", courseCode.Trim()),
                        new SqlParameter("@PayloadJson", outboxPayloadJson)
                    ],
                    CommandType.Text,
                    ct);

                return (newMaterialId, createdAt);
            }, cancellationToken);

            // Immediate best-effort sync; the background outbox retries transient SQL Server failures.
            await outboxService.TryProcessPendingAsync(cancellationToken);

            var syncStatus = await GetLatestSyncStatusAsync(materialId, cancellationToken);
            return new CourseMaterialDto(
                materialId,
                courseCode.Trim(),
                semesterId,
                uploadedByMemberId,
                canonicalCategory,
                cleanTitle,
                resolvedLectureNumber,
                Path.GetFileName(file.FileName),
                contentType,
                segments.Count,
                outline,
                chunks.Count,
                syncStatus,
                uploadedAt);
        }
        catch
        {
            if (File.Exists(fullFilePath))
            {
                File.Delete(fullFilePath);
            }

            throw;
        }
    }

    public async Task<IReadOnlyList<CourseMaterialDto>> ListMaterialsAsync(
        string courseCode,
        CancellationToken cancellationToken = default)
    {
        var rows = await sqlExecutor.QueryAsync(
            """
            SELECT m.MaterialID, m.CourseCode, m.SemesterID, m.UploadedByMemberID,
                   m.Category, m.Title, m.LectureNumber, m.FileName, m.ContentType,
                   m.PageOrSlideCount, m.ExtractedOutlineJson, m.UploadedAt,
                   (SELECT COUNT(*) FROM dbo.Material_Chunk c WHERE c.MaterialID = m.MaterialID) AS ChunkCount,
                   ISNULL(
                       (SELECT TOP 1 o.Status
                        FROM dbo.Vector_Sync_Outbox o
                        WHERE o.MaterialID = m.MaterialID
                        ORDER BY o.OutboxID DESC),
                       'Done'
                   ) AS VectorSyncStatus
            FROM dbo.Course_Material m
            WHERE m.CourseCode = @CourseCode
            ORDER BY
                CASE m.Category
                    WHEN 'Textbook' THEN 0
                    WHEN 'Slide' THEN 1
                    WHEN 'Assignment' THEN 2
                    ELSE 3
                END,
                m.LectureNumber ASC,
                m.MaterialID ASC
            """,
            [new SqlParameter("@CourseCode", courseCode.Trim())],
            CommandType.Text,
            cancellationToken);

        return rows.Select(row =>
        {
            var outlineJson = row["ExtractedOutlineJson"] as string;
            var outline = string.IsNullOrWhiteSpace(outlineJson)
                ? []
                : JsonSerializer.Deserialize<List<TopicOutlineItem>>(outlineJson, JsonOptions) ?? [];

            return new CourseMaterialDto(
                Convert.ToInt32(row["MaterialID"]),
                Convert.ToString(row["CourseCode"]) ?? string.Empty,
                row["SemesterID"] is null ? null : Convert.ToInt32(row["SemesterID"]),
                Convert.ToInt32(row["UploadedByMemberID"]),
                Convert.ToString(row["Category"]) ?? string.Empty,
                Convert.ToString(row["Title"]) ?? string.Empty,
                Convert.ToInt32(row["LectureNumber"]),
                Convert.ToString(row["FileName"]) ?? string.Empty,
                Convert.ToString(row["ContentType"]) ?? string.Empty,
                Convert.ToInt32(row["PageOrSlideCount"]),
                outline,
                Convert.ToInt32(row["ChunkCount"]),
                Convert.ToString(row["VectorSyncStatus"]) ?? "Done",
                Convert.ToDateTime(row["UploadedAt"]));
        }).ToList();
    }

    public async Task<bool> DeleteMaterialAsync(int materialId, CancellationToken cancellationToken = default)
    {
        var rows = await sqlExecutor.QueryAsync(
            "SELECT FilePath FROM dbo.Course_Material WHERE MaterialID = @MaterialID",
            [new SqlParameter("@MaterialID", materialId)],
            CommandType.Text,
            cancellationToken);

        if (rows.Count == 0)
        {
            return false;
        }

        var relativePath = rows[0]["FilePath"] as string;

        // TR_Course_Material_AfterDelete_Outbox atomically inserts a 'Delete' entry into Vector_Sync_Outbox.
        var affected = await sqlExecutor.ExecuteAsync(
            "DELETE FROM dbo.Course_Material WHERE MaterialID = @MaterialID",
            [new SqlParameter("@MaterialID", materialId)],
            CommandType.Text,
            cancellationToken);

        if (affected == 0)
        {
            return false;
        }

        if (!string.IsNullOrWhiteSpace(relativePath))
        {
            var webRoot = environment.WebRootPath ?? Path.Combine(environment.ContentRootPath, "wwwroot");
            var physicalPath = Path.Combine(webRoot, relativePath.TrimStart('/').Replace('/', Path.DirectorySeparatorChar));
            if (File.Exists(physicalPath))
            {
                File.Delete(physicalPath);
            }
        }

        await outboxService.TryProcessPendingAsync(cancellationToken);
        return true;
    }

    private async Task<int> ResolveLectureNumberAsync(
        string courseCode,
        string category,
        string fileName,
        int? explicitLectureNumber,
        CancellationToken cancellationToken)
    {
        if (string.Equals(category, MaterialCategories.Textbook, StringComparison.OrdinalIgnoreCase))
        {
            return 0;
        }

        if (explicitLectureNumber is >= 0)
        {
            return explicitLectureNumber.Value;
        }

        var match = LectureNumberInFilenameRegex().Match(fileName);
        if (match.Success && int.TryParse(match.Groups[1].Value, out var parsed) && parsed > 0)
        {
            return parsed;
        }

        var maxSlideLecture = await sqlExecutor.ExecuteScalarAsync<int?>(
            """
            SELECT MAX(LectureNumber)
            FROM dbo.Course_Material
            WHERE CourseCode = @CourseCode AND Category = 'Slide'
            """,
            [new SqlParameter("@CourseCode", courseCode)],
            CommandType.Text,
            cancellationToken);

        if (string.Equals(category, MaterialCategories.Slide, StringComparison.OrdinalIgnoreCase))
        {
            return (maxSlideLecture ?? 0) + 1;
        }

        return maxSlideLecture ?? 0;
    }

    private async Task<string> GetLatestSyncStatusAsync(int materialId, CancellationToken cancellationToken)
    {
        var status = await sqlExecutor.ExecuteScalarAsync<string>(
            """
            SELECT TOP 1 Status
            FROM dbo.Vector_Sync_Outbox
            WHERE MaterialID = @MaterialID
            ORDER BY OutboxID DESC
            """,
            [new SqlParameter("@MaterialID", materialId)],
            CommandType.Text,
            cancellationToken);

        return status ?? "Done";
    }

    private static string SanitizePathSegment(string value)
    {
        var invalid = Path.GetInvalidFileNameChars();
        return new string(value.Select(c => invalid.Contains(c) ? '_' : c).ToArray());
    }

    [GeneratedRegex(@"(?:lecture|lec|week|l)[\s_\-]*0*(\d{1,3})", RegexOptions.IgnoreCase)]
    private static partial Regex LectureNumberInFilenameRegex();
}
