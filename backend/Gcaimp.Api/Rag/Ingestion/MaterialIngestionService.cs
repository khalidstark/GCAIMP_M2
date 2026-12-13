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
    IVectorIndexService vectorIndex,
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
                "Invalid category. Must be one of: Textbook, Slide, Assignment, Exam, PastExam.",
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

        try
        {
            await using (var stream = File.Create(fullFilePath))
            {
                await file.CopyToAsync(stream, cancellationToken);
            }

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

                var vectorPoints = new List<IndexedChunkPoint>(chunks.Count);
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

                    vectorPoints.Add(new IndexedChunkPoint(
                        chunkId,
                        newMaterialId,
                        courseCode.Trim(),
                        canonicalCategory,
                        resolvedLectureNumber,
                        chunk.PageOrSlideNo,
                        chunk.SectionTitle,
                        embeddings[i]));
                }

                await vectorIndex.UpsertChunksAsync(vectorPoints, tx, ct);

                return (newMaterialId, createdAt);
            }, cancellationToken);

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
                "Done",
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
                   CAST('Done' AS VARCHAR(20)) AS VectorSyncStatus
            FROM dbo.Course_Material m
            WHERE m.CourseCode = @CourseCode
            ORDER BY
                CASE m.Category
                    WHEN 'Textbook' THEN 0
                    WHEN 'Slide' THEN 1
                    WHEN 'Assignment' THEN 2
                    WHEN 'PastExam' THEN 3
                    ELSE 4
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
        var (deleted, relativePath) = await sqlExecutor.ExecuteInTransactionAsync(async (tx, ct) =>
        {
            var rows = await tx.QueryAsync(
                "SELECT FilePath FROM dbo.Course_Material WHERE MaterialID = @MaterialID",
                [new SqlParameter("@MaterialID", materialId)],
                CommandType.Text,
                ct);

            if (rows.Count == 0)
            {
                return (false, (string?)null);
            }

            await vectorIndex.DeleteByMaterialAsync(materialId, tx, ct);
            var affected = await tx.ExecuteAsync(
                "DELETE FROM dbo.Course_Material WHERE MaterialID = @MaterialID",
                [new SqlParameter("@MaterialID", materialId)],
                CommandType.Text,
                ct);

            return (affected > 0, rows[0]["FilePath"] as string);
        }, cancellationToken);

        if (!deleted)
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

        return true;
    }

    private async Task<int> ResolveLectureNumberAsync(
        string courseCode,
        string category,
        string fileName,
        int? explicitLectureNumber,
        CancellationToken cancellationToken)
    {
        if (string.Equals(category, MaterialCategories.Textbook, StringComparison.OrdinalIgnoreCase) ||
            string.Equals(category, MaterialCategories.PastExam, StringComparison.OrdinalIgnoreCase))
        {
            return 0;
        }

        if (explicitLectureNumber is >= 0)
        {
            return explicitLectureNumber.Value;
        }

        var parsedLecture = ResolveLectureNumberFromFilename(category, fileName);
        if (parsedLecture.HasValue)
        {
            return parsedLecture.Value;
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

    public static int? ResolveLectureNumberFromFilename(string category, string fileName)
    {
        var baseName = Path.GetFileNameWithoutExtension(fileName);
        var explicitMatch = ExplicitLectureInFilenameRegex().Match(baseName);
        if (explicitMatch.Success && int.TryParse(explicitMatch.Groups[1].Value, out var parsedExplicit) && parsedExplicit > 0)
        {
            return parsedExplicit;
        }

        if (!string.Equals(category, MaterialCategories.Exam, StringComparison.OrdinalIgnoreCase))
        {
            var shortMatch = ShortLectureInFilenameRegex().Match(baseName);
            if (shortMatch.Success && int.TryParse(shortMatch.Groups[1].Value, out var parsedShort) && parsedShort > 0)
            {
                return parsedShort;
            }
        }

        return null;
    }

    private static string SanitizePathSegment(string value)
    {
        var invalid = Path.GetInvalidFileNameChars();
        return new string(value.Select(c => invalid.Contains(c) ? '_' : c).ToArray());
    }

    [GeneratedRegex(@"(?<![A-Za-z0-9])(?:lecture|lec|week)[\s_\-]*0*(\d{1,2})(?![A-Za-z0-9])", RegexOptions.IgnoreCase)]
    private static partial Regex ExplicitLectureInFilenameRegex();

    [GeneratedRegex(@"(?<![A-Za-z0-9])l[\s_\-]*0*(\d{1,2})(?![A-Za-z0-9])", RegexOptions.IgnoreCase)]
    private static partial Regex ShortLectureInFilenameRegex();
}
