using System.Data;
using System.Text;
using System.Text.Json;
using DocumentFormat.OpenXml;
using DocumentFormat.OpenXml.Packaging;
using DocumentFormat.OpenXml.Presentation;
using DocumentFormat.OpenXml.Wordprocessing;
using Gcaimp.Api.Data;
using Gcaimp.Api.Rag.Clients;
using Gcaimp.Api.Rag.Configuration;
using Gcaimp.Api.Rag.Evaluation;
using Gcaimp.Api.Rag.Ingestion;
using Gcaimp.Api.Rag.Models;
using Gcaimp.Api.Rag.VectorStore;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.Logging.Abstractions;
using UglyToad.PdfPig.Content;
using UglyToad.PdfPig.Fonts.Standard14Fonts;
using UglyToad.PdfPig.Writer;
using Xunit;
using A = DocumentFormat.OpenXml.Drawing;
using P = DocumentFormat.OpenXml.Presentation;

namespace Gcaimp.Api.Tests;

public sealed class DotEnvAndRagOptionsTests
{
    [Fact]
    public void DotEnvLoader_ParsesKeys_AndPreservesExistingEnvironmentVariables()
    {
        var tempDir = Directory.CreateTempSubdirectory();
        var envPath = Path.Combine(tempDir.FullName, ".env");
        File.WriteAllText(envPath, """
            # Comment line
            RAG_TEST_A="hello world"
            export RAG_TEST_B='single-quoted'
            RAG_TEST_EXISTING=from-file
            """);

        var originalExisting = Environment.GetEnvironmentVariable("RAG_TEST_EXISTING");
        try
        {
            Environment.SetEnvironmentVariable("RAG_TEST_EXISTING", "already-set");
            var parsed = DotEnvLoader.ParseFile(envPath);
            Assert.Equal("hello world", parsed["RAG_TEST_A"]);
            Assert.Equal("single-quoted", parsed["RAG_TEST_B"]);

            DotEnvLoader.LoadFromDefaultLocations(tempDir.FullName);
            Assert.Equal("hello world", Environment.GetEnvironmentVariable("RAG_TEST_A"));
            Assert.Equal("single-quoted", Environment.GetEnvironmentVariable("RAG_TEST_B"));
            Assert.Equal("already-set", Environment.GetEnvironmentVariable("RAG_TEST_EXISTING"));
        }
        finally
        {
            Environment.SetEnvironmentVariable("RAG_TEST_A", null);
            Environment.SetEnvironmentVariable("RAG_TEST_B", null);
            Environment.SetEnvironmentVariable("RAG_TEST_EXISTING", originalExisting);
            tempDir.Delete(recursive: true);
        }
    }

    [Fact]
    public void RagOptions_FallsBackVisionAndEmbeddingToChat_AndAllowsMixedProviderOverrides()
    {
        var keys = new[]
        {
            "RAG_CHAT_BASE_URL", "RAG_CHAT_API_KEY", "RAG_CHAT_MODEL",
            "RAG_VISION_BASE_URL", "RAG_VISION_API_KEY", "RAG_VISION_MODEL",
            "RAG_EMBEDDING_BASE_URL", "RAG_EMBEDDING_API_KEY", "RAG_EMBEDDING_MODEL",
            "QDRANT_HOST", "QDRANT_PORT"
        };
        var saved = keys.ToDictionary(k => k, Environment.GetEnvironmentVariable);

        try
        {
            foreach (var k in keys) Environment.SetEnvironmentVariable(k, null);

            Environment.SetEnvironmentVariable("RAG_CHAT_BASE_URL", "https://api.x.ai/v1");
            Environment.SetEnvironmentVariable("RAG_CHAT_API_KEY", "xai-key");
            Environment.SetEnvironmentVariable("RAG_CHAT_MODEL", "grok-3-mini");
            Environment.SetEnvironmentVariable("RAG_EMBEDDING_BASE_URL", "https://generativelanguage.googleapis.com/v1beta/openai/");
            Environment.SetEnvironmentVariable("RAG_EMBEDDING_API_KEY", "gem-key");
            Environment.SetEnvironmentVariable("RAG_EMBEDDING_MODEL", "gemini-embedding-001");

            var opts = RagOptions.FromEnvironment();
            Assert.Equal("https://api.x.ai/v1", opts.Chat.BaseUrl);
            Assert.Equal("grok-3-mini", opts.Chat.Model);
            // Vision falls back to Chat when unset
            Assert.Equal("https://api.x.ai/v1", opts.Vision.BaseUrl);
            Assert.Equal("xai-key", opts.Vision.ApiKey);
            Assert.Equal("grok-3-mini", opts.Vision.Model);
            // Embedding uses explicit override
            Assert.Equal("https://generativelanguage.googleapis.com/v1beta/openai/", opts.Embedding.BaseUrl);
            Assert.Equal("gem-key", opts.Embedding.ApiKey);
            Assert.Equal("gemini-embedding-001", opts.Embedding.Model);
            Assert.Equal("localhost", opts.QdrantHost);
            Assert.Equal(6334, opts.QdrantPort);
        }
        finally
        {
            foreach (var (k, v) in saved) Environment.SetEnvironmentVariable(k, v);
        }
    }
}

public sealed class TextChunkerTests
{
    [Fact]
    public void ChunkSegments_PreservesMetadata_AndAppliesOverlap()
    {
        var chunker = new TextChunker();
        var words = string.Join(' ', Enumerable.Range(1, 200).Select(i => $"word{i}"));
        var segments = new[]
        {
            new ExtractedSegment(3, "Relational Algebra", words, [])
        };

        var chunks = chunker.ChunkSegments(segments, targetTokens: 100, overlapTokens: 20);

        Assert.True(chunks.Count >= 3);
        Assert.All(chunks, c =>
        {
            Assert.Equal(3, c.PageOrSlideNo);
            Assert.Equal("Relational Algebra", c.SectionTitle);
            Assert.True(c.TokenEstimate > 0);
        });

        // Verify overlap between chunk 0 tail and chunk 1 head
        var firstTail = chunks[0].TextContent.Split(' ')[^1];
        Assert.Contains(firstTail, chunks[1].TextContent);
    }

    [Fact]
    public void SplitExamQuestions_SplitsNumberedQuestions()
    {
        var chunker = new TextChunker();
        var examText = """
            Midterm Exam - Fall 2026
            1. Define 3NF and give an example.
            2. Normalize the relation R(A,B,C,D) to BCNF.
            Question 3: Write a SQL query using GROUP BY.
            """;

        var questions = chunker.SplitExamQuestions(examText);
        Assert.Equal(3, questions.Count);
        Assert.Equal(1, questions[0].QuestionNumber);
        Assert.Contains("3NF", questions[0].QuestionText);
        Assert.Equal(2, questions[1].QuestionNumber);
        Assert.Contains("BCNF", questions[1].QuestionText);
        Assert.Equal(3, questions[2].QuestionNumber);
        Assert.Contains("GROUP BY", questions[2].QuestionText);
    }
}

public sealed class DocumentTextExtractorTests
{
    [Fact]
    public async Task ExtractAsync_Pptx_ExtractsTextNotesAndEmbeddedImages()
    {
        var fakeLlm = new FakeLlmClient { VisionDescription = "ER diagram showing Student 1-to-N Enrollment." };
        var options = new RagOptions
        {
            Vision = new ProviderEndpointOptions("https://example.test/v1", "test-key", "vision-model"),
            EnableImageExtraction = true
        };
        var extractor = new DocumentTextExtractor(fakeLlm, options);

        using var ms = new MemoryStream();
        BuildSamplePptx(ms);
        ms.Position = 0;

        var segments = await extractor.ExtractAsync(ms, "Lecture 02.pptx");

        Assert.Single(segments);
        var slide = segments[0];
        Assert.Equal(1, slide.PageOrSlideNo);
        Assert.Equal("Entity Relationship Modeling", slide.Heading);
        Assert.Contains("Weak entities require an identifying relationship.", slide.Text);
        Assert.Contains("[Speaker Notes]", slide.Text);
        Assert.Contains("Remind students about cardinality notation.", slide.Text);
        Assert.Contains("[Visual Content: ER diagram showing Student 1-to-N Enrollment.]", slide.Text);
        Assert.Equal(1, fakeLlm.VisionCallCount);
    }

    [Fact]
    public async Task ExtractAsync_Pdf_ExtractsPageText()
    {
        var extractor = new DocumentTextExtractor(new FakeLlmClient(), new RagOptions());
        using var ms = new MemoryStream();
        var builder = new PdfDocumentBuilder();
        var page = builder.AddPage(UglyToad.PdfPig.Content.PageSize.A4);
        var font = builder.AddStandard14Font(Standard14Font.Helvetica);
        page.AddText("Lecture 1: Relational Model Basics", 12, new UglyToad.PdfPig.Core.PdfPoint(25, 700), font);
        var bytes = builder.Build();
        ms.Write(bytes, 0, bytes.Length);
        ms.Position = 0;

        var segments = await extractor.ExtractAsync(ms, "Lec1.pdf");

        Assert.Single(segments);
        Assert.Equal(1, segments[0].PageOrSlideNo);
        Assert.Contains("Relational Model Basics", segments[0].Text);
    }

    [Fact]
    public async Task ExtractAsync_Docx_ExtractsHeadingsAndTables()
    {
        var extractor = new DocumentTextExtractor(new FakeLlmClient(), new RagOptions());
        using var ms = new MemoryStream();
        using (var doc = WordprocessingDocument.Create(ms, WordprocessingDocumentType.Document, true))
        {
            var main = doc.AddMainDocumentPart();
            main.Document = new Document(new Body(
                new Paragraph(
                    new ParagraphProperties(new ParagraphStyleId { Val = "Heading1" }),
                    new Run(new DocumentFormat.OpenXml.Wordprocessing.Text("Assignment 1"))),
                new Paragraph(new Run(new DocumentFormat.OpenXml.Wordprocessing.Text("Solve all normalization tasks."))),
                new Table(new TableRow(
                    new TableCell(new Paragraph(new Run(new DocumentFormat.OpenXml.Wordprocessing.Text("Task")))),
                    new TableCell(new Paragraph(new Run(new DocumentFormat.OpenXml.Wordprocessing.Text("Points"))))))));
            main.Document.Save();
        }
        ms.Position = 0;

        var segments = await extractor.ExtractAsync(ms, "Assignment1.docx");

        Assert.Single(segments);
        Assert.Equal("Assignment 1", segments[0].Heading);
        Assert.Contains("Solve all normalization tasks.", segments[0].Text);
        Assert.Contains("Task | Points", segments[0].Text);
    }

    private static void BuildSamplePptx(Stream target)
    {
        using var presentation = PresentationDocument.Create(target, PresentationDocumentType.Presentation, true);
        var presPart = presentation.AddPresentationPart();
        presPart.Presentation = new Presentation(new SlideIdList());

        var slidePart = presPart.AddNewPart<SlidePart>();
        var titleShape = new P.Shape(
            new P.NonVisualShapeProperties(
                new P.NonVisualDrawingProperties { Id = 1, Name = "Title 1" },
                new P.NonVisualShapeDrawingProperties(),
                new ApplicationNonVisualDrawingProperties(new PlaceholderShape { Type = PlaceholderValues.Title })),
            new P.ShapeProperties(),
            new P.TextBody(new A.BodyProperties(), new A.ListStyle(),
                new A.Paragraph(new A.Run(new A.Text("Entity Relationship Modeling")))));

        var bodyShape = new P.Shape(
            new P.NonVisualShapeProperties(
                new P.NonVisualDrawingProperties { Id = 2, Name = "Body 2" },
                new P.NonVisualShapeDrawingProperties(),
                new ApplicationNonVisualDrawingProperties(new PlaceholderShape { Type = PlaceholderValues.Body })),
            new P.ShapeProperties(),
            new P.TextBody(new A.BodyProperties(), new A.ListStyle(),
                new A.Paragraph(new A.Run(new A.Text("Weak entities require an identifying relationship.")))));

        slidePart.Slide = new Slide(new CommonSlideData(new ShapeTree(
            new P.NonVisualGroupShapeProperties(
                new P.NonVisualDrawingProperties { Id = 1, Name = "" },
                new P.NonVisualGroupShapeDrawingProperties(),
                new ApplicationNonVisualDrawingProperties()),
            new P.GroupShapeProperties(),
            titleShape,
            bodyShape)));

        var notesPart = slidePart.AddNewPart<NotesSlidePart>();
        notesPart.NotesSlide = new NotesSlide(new CommonSlideData(new ShapeTree(
            new P.NonVisualGroupShapeProperties(
                new P.NonVisualDrawingProperties { Id = 1, Name = "" },
                new P.NonVisualGroupShapeDrawingProperties(),
                new ApplicationNonVisualDrawingProperties()),
            new P.GroupShapeProperties(),
            new P.Shape(
                new P.NonVisualShapeProperties(
                    new P.NonVisualDrawingProperties { Id = 2, Name = "Notes" },
                    new P.NonVisualShapeDrawingProperties(),
                    new ApplicationNonVisualDrawingProperties()),
                new P.ShapeProperties(),
                new P.TextBody(new A.BodyProperties(), new A.ListStyle(),
                    new A.Paragraph(new A.Run(new A.Text("Remind students about cardinality notation."))))))));

        var imagePart = slidePart.AddImagePart(ImagePartType.Png);
        var pngHeaderAndPayload = new byte[6 * 1024];
        pngHeaderAndPayload[0] = 0x89;
        pngHeaderAndPayload[1] = 0x50;
        pngHeaderAndPayload[2] = 0x4E;
        pngHeaderAndPayload[3] = 0x47;
        using (var imgStream = new MemoryStream(pngHeaderAndPayload))
        {
            imagePart.FeedData(imgStream);
        }

        presPart.Presentation.SlideIdList!.Append(new SlideId
        {
            Id = 256U,
            RelationshipId = presPart.GetIdOfPart(slidePart)
        });
        presPart.Presentation.Save();
    }
}

public sealed class CurriculumRagEvaluatorTests
{
    [Fact]
    public async Task EvaluateAsync_ExamReadiness_ScopesVectorSearchToExamLectureCutoff()
    {
        var sql = new FakeSqlExecutor();
        sql.SetupQuery(q => q.Contains("FROM dbo.Course WHERE"), [
            new Dictionary<string, object?> { ["CourseCode"] = "CSEN501", ["Title"] = "Databases", ["Description"] = "DB Systems" }
        ]);
        sql.SetupQuery(q => q.Contains("FROM dbo.Course_Material"), [
            new Dictionary<string, object?>
            {
                ["MaterialID"] = 10,
                ["Category"] = "Slide",
                ["Title"] = "Lecture 3 - SQL",
                ["LectureNumber"] = 3,
                ["ExtractedOutlineJson"] = "[]"
            },
            new Dictionary<string, object?>
            {
                ["MaterialID"] = 20,
                ["Category"] = "Exam",
                ["Title"] = "Midterm Exam",
                ["LectureNumber"] = 6,
                ["ExtractedOutlineJson"] = "[]"
            }
        ]);
        sql.SetupQuery(q => q.Contains("FROM dbo.Material_Chunk"), [
            new Dictionary<string, object?>
            {
                ["TextContent"] = "1. Write a JOIN query.\n2. Normalize R to BCNF."
            }
        ]);
        sql.SetupQuery(q => q.Contains("INSERT INTO dbo.Curriculum_Evaluation"), [
            new Dictionary<string, object?>
            {
                ["EvaluationID"] = 77,
                ["CreatedAt"] = new DateTime(2026, 12, 11, 12, 0, 0)
            }
        ]);

        var vectorIndex = new FakeVectorIndexService();
        vectorIndex.HitsToReturn.Add(new VectorSearchHit(
            101, 10, "CSEN501", "Slide", 3, 4, "Joins", 0.92f, "INNER JOIN combines matching rows."));

        var llm = new FakeLlmClient
        {
            JsonResponse = """
                {
                  "score": 50,
                  "summary": "Question 2 is missing from delivered lectures up to Lecture 6.",
                  "questionFindings": [
                    {
                      "questionNumber": 1,
                      "questionSummary": "JOIN query",
                      "status": "Covered",
                      "explanation": "Covered in Lecture 3.",
                      "suggestedAction": "None",
                      "citedChunkIds": [101]
                    },
                    {
                      "questionNumber": 2,
                      "questionSummary": "BCNF normalization",
                      "status": "MissingPiece",
                      "explanation": "Not delivered up to Lecture 6.",
                      "suggestedAction": "Move BCNF before Midterm or remove Q2.",
                      "citedChunkIds": [999]
                    }
                  ]
                }
                """
        };

        var evaluator = new CurriculumRagEvaluator(
            sql, vectorIndex, new FakeEmbeddingClient(), llm, new TextChunker());

        var result = await evaluator.EvaluateAsync("CSEN501", 5, new RunEvaluationRequest("ExamReadiness"));

        Assert.Equal(77, result.EvaluationId);
        Assert.Equal(50m, result.OverallScore);
        Assert.NotNull(result.Findings);
        var exam = Assert.Single(result.Findings!.ExamReadiness);
        Assert.Equal(6, exam.UpToLectureNumber);
        Assert.Equal(2, exam.QuestionFindings.Count);
        Assert.Single(exam.QuestionFindings[0].Citations);
        Assert.Equal(101, exam.QuestionFindings[0].Citations[0].ChunkId);
        // Non-existent / stale chunk ID 999 cannot produce ghost citations
        Assert.Empty(exam.QuestionFindings[1].Citations);

        // Verify strict LectureNumber <= 6 cutoff was passed for Slide+Assignment searches
        Assert.Contains(vectorIndex.SearchCalls, c => c.MaxLectureNumber == 6 && c.Categories.Contains("Slide"));
        Assert.Contains(vectorIndex.SearchCalls, c => c.MaxLectureNumber is null && c.Categories.Contains("Textbook"));
    }
}

public sealed class VectorSyncOutboxServiceTests
{
    [Fact]
    public async Task ProcessPendingAsync_ProcessesUpsertAndDelete_AndHandlesFailures()
    {
        var sql = new FakeSqlExecutor();
        var vectorIndex = new FakeVectorIndexService();
        var payload = JsonSerializer.Serialize(new OutboxUpsertPayload(
            "gemini-embedding-001",
            [new OutboxChunkVector(501, 2, 1, "Intro", "Slide", [0.1f, 0.2f])]),
            new JsonSerializerOptions(JsonSerializerDefaults.Web));

        sql.SetupQuery(q => q.Contains("FROM dbo.Vector_Sync_Outbox"), [
            new Dictionary<string, object?>
            {
                ["OutboxID"] = 1L,
                ["MaterialID"] = 10,
                ["CourseCode"] = "CSEN501",
                ["Action"] = "Upsert",
                ["PayloadJson"] = payload,
                ["RetryCount"] = 0
            },
            new Dictionary<string, object?>
            {
                ["OutboxID"] = 2L,
                ["MaterialID"] = 11,
                ["CourseCode"] = "CSEN501",
                ["Action"] = "Delete",
                ["PayloadJson"] = null,
                ["RetryCount"] = 0
            }
        ]);
        sql.SetupQuery(q => q.Contains("FROM dbo.Course_Material"), [
            new Dictionary<string, object?>
            {
                ["MaterialID"] = 10,
                ["Category"] = "Slide",
                ["LectureNumber"] = 2
            }
        ]);

        var service = new VectorSyncOutboxService(
            sql, vectorIndex, new FakeEmbeddingClient(), NullLogger<VectorSyncOutboxService>.Instance);

        var processed = await service.ProcessPendingAsync();

        Assert.Equal(2, processed);
        Assert.Single(vectorIndex.UpsertedChunks);
        Assert.Equal(501L, vectorIndex.UpsertedChunks[0].ChunkId);
        Assert.Equal([11], vectorIndex.DeletedMaterials);
        Assert.Equal(2, sql.ExecutedCommands.Count(c => c.Contains("SET Status = 'Done'")));

        // Verify failure increments RetryCount and marks Failed
        vectorIndex.ThrowOnDelete = true;
        sql.SetupQuery(q => q.Contains("FROM dbo.Vector_Sync_Outbox"), [
            new Dictionary<string, object?>
            {
                ["OutboxID"] = 3L,
                ["MaterialID"] = 12,
                ["CourseCode"] = "CSEN501",
                ["Action"] = "Delete",
                ["PayloadJson"] = null,
                ["RetryCount"] = 0
            }
        ]);

        var failedRunCount = await service.ProcessPendingAsync();
        Assert.Equal(0, failedRunCount);
        Assert.Contains(sql.ExecutedCommands, c => c.Contains("SET Status = 'Failed'") && c.Contains("RetryCount = RetryCount + 1"));
    }
}

public sealed class QdrantLiveIntegrationTests
{
    [Fact]
    public async Task QdrantVectorIndexService_LiveUpsertFilteredSearchAndDelete_WhenQdrantRunning()
    {
        if (!string.Equals(Environment.GetEnvironmentVariable("QDRANT_RUN_LIVE"), "true", StringComparison.OrdinalIgnoreCase))
        {
            return;
        }

        var prefix = $"gt_{Guid.NewGuid():N}"[..12];
        var options = new RagOptions
        {
            QdrantHost = "localhost",
            QdrantPort = 6334,
            QdrantCollectionPrefix = prefix
        };

        var sql = new FakeSqlExecutor();
        sql.SetupQuery(q => q.Contains("FROM dbo.Material_Chunk"), [
            new Dictionary<string, object?>
            {
                ["ChunkID"] = 1001L,
                ["MaterialID"] = 101,
                ["CourseCode"] = "CSEN501",
                ["Category"] = "Slide",
                ["LectureNumber"] = 3,
                ["PageOrSlideNo"] = 2,
                ["SectionTitle"] = "3NF",
                ["TextContent"] = "Third Normal Form eliminates transitive dependencies."
            }
        ]);

        using var service = new QdrantVectorIndexService(options, sql);
        await service.UpsertChunksAsync([
            new IndexedChunkPoint(1001, 101, "CSEN501", "Slide", 3, 2, "3NF", [1f, 0f, 0f, 0f]),
            new IndexedChunkPoint(1002, 102, "CSEN501", "Slide", 9, 1, "BCNF", [0.99f, 0.1f, 0f, 0f])
        ]);

        // Filter lectureNumber <= 6 must return only Lecture 3 (ChunkID 1001), never Lecture 9 (ChunkID 1002).
        var hits = await service.SearchAsync(
            "CSEN501",
            [1f, 0f, 0f, 0f],
            [MaterialCategories.Slide],
            maxLectureNumber: 6,
            limit: 5);

        var hit = Assert.Single(hits);
        Assert.Equal(1001L, hit.ChunkId);
        Assert.Equal(3, hit.LectureNumber);

        // Delete material 101 and confirm SearchAsync returns empty.
        await service.DeleteByMaterialAsync(101);
        var afterDelete = await service.SearchAsync(
            "CSEN501",
            [1f, 0f, 0f, 0f],
            [MaterialCategories.Slide],
            maxLectureNumber: 6,
            limit: 5);
        Assert.Empty(afterDelete);

        // Cleanup test collection
        using var client = new Qdrant.Client.QdrantClient("localhost", 6334, https: false);
        await client.DeleteCollectionAsync(service.GetCollectionName(4));
    }
}

internal sealed class FakeLlmClient : ILlmClient
{
    public string VisionDescription { get; set; } = string.Empty;
    public string JsonResponse { get; set; } = "{}";
    public int VisionCallCount { get; private set; }

    public Task<T> CompleteJsonAsync<T>(string systemPrompt, string userPrompt, CancellationToken cancellationToken = default)
    {
        var result = JsonSerializer.Deserialize<T>(JsonResponse, new JsonSerializerOptions(JsonSerializerDefaults.Web)
        {
            PropertyNameCaseInsensitive = true
        });
        return Task.FromResult(result!);
    }

    public Task<string> DescribeImagesAsync(IReadOnlyList<ExtractedImage> images, string context, CancellationToken cancellationToken = default)
    {
        VisionCallCount++;
        return Task.FromResult(VisionDescription);
    }
}

internal sealed class FakeEmbeddingClient : IEmbeddingClient
{
    public string ModelName => "fake-embed-3";

    public Task<IReadOnlyList<float[]>> EmbedBatchAsync(IReadOnlyList<string> inputs, CancellationToken cancellationToken = default)
    {
        IReadOnlyList<float[]> vectors = inputs.Select(_ => new[] { 0.5f, 0.5f, 0.5f }).ToList();
        return Task.FromResult(vectors);
    }
}

internal sealed class FakeVectorIndexService : IVectorIndexService
{
    public List<IndexedChunkPoint> UpsertedChunks { get; } = [];
    public List<int> DeletedMaterials { get; } = [];
    public List<VectorSearchHit> HitsToReturn { get; } = [];
    public List<(string CourseCode, IReadOnlyCollection<string> Categories, int? MaxLectureNumber)> SearchCalls { get; } = [];
    public bool ThrowOnDelete { get; set; }

    public Task UpsertChunksAsync(IReadOnlyList<IndexedChunkPoint> chunks, CancellationToken cancellationToken = default)
    {
        UpsertedChunks.AddRange(chunks);
        return Task.CompletedTask;
    }

    public Task<IReadOnlyList<VectorSearchHit>> SearchAsync(
        string courseCode,
        float[] queryVector,
        IReadOnlyCollection<string> categories,
        int? maxLectureNumber = null,
        int limit = 8,
        CancellationToken cancellationToken = default)
    {
        SearchCalls.Add((courseCode, categories, maxLectureNumber));
        var filtered = HitsToReturn
            .Where(h => string.Equals(h.CourseCode, courseCode, StringComparison.OrdinalIgnoreCase))
            .Where(h => categories.Contains(h.Category))
            .Where(h => !maxLectureNumber.HasValue || h.LectureNumber <= maxLectureNumber.Value)
            .Take(limit)
            .ToList();
        return Task.FromResult<IReadOnlyList<VectorSearchHit>>(filtered);
    }

    public Task DeleteByMaterialAsync(int materialId, CancellationToken cancellationToken = default)
    {
        if (ThrowOnDelete)
        {
            throw new InvalidOperationException("Qdrant unavailable");
        }

        DeletedMaterials.Add(materialId);
        return Task.CompletedTask;
    }
}

internal sealed class FakeSqlExecutor : ISqlExecutor
{
    private readonly List<(Func<string, bool> Predicate, IReadOnlyList<Dictionary<string, object?>> Rows)> _queries = [];
    public List<string> ExecutedCommands { get; } = [];

    public void SetupQuery(Func<string, bool> predicate, IReadOnlyList<Dictionary<string, object?>> rows) =>
        _queries.Add((predicate, rows));

    public Task<IReadOnlyList<Dictionary<string, object?>>> QueryAsync(
        string sql,
        IEnumerable<SqlParameter>? parameters = null,
        CommandType commandType = CommandType.Text,
        CancellationToken cancellationToken = default)
    {
        foreach (var (predicate, rows) in _queries.AsEnumerable().Reverse())
        {
            if (predicate(sql))
            {
                return Task.FromResult(rows);
            }
        }

        return Task.FromResult<IReadOnlyList<Dictionary<string, object?>>>([]);
    }

    public Task<int> ExecuteAsync(
        string sql,
        IEnumerable<SqlParameter>? parameters = null,
        CommandType commandType = CommandType.StoredProcedure,
        CancellationToken cancellationToken = default)
    {
        ExecutedCommands.Add(sql);
        return Task.FromResult(1);
    }

    public Task<SqlExecutionResult> ExecuteWithResultAsync(
        string sql,
        IEnumerable<SqlParameter>? parameters = null,
        CommandType commandType = CommandType.StoredProcedure,
        CancellationToken cancellationToken = default) =>
        Task.FromResult(new SqlExecutionResult(1, [], null));

    public Task<T?> ExecuteScalarAsync<T>(
        string sql,
        IEnumerable<SqlParameter>? parameters = null,
        CommandType commandType = CommandType.Text,
        CancellationToken cancellationToken = default) =>
        Task.FromResult<T?>(default);

    public Task<T> ExecuteInTransactionAsync<T>(
        Func<ISqlExecutor, CancellationToken, Task<T>> work,
        CancellationToken cancellationToken = default) =>
        work(this, cancellationToken);
}
