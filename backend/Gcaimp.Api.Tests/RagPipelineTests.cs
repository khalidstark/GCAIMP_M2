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
using Microsoft.AspNetCore.Hosting;
using Microsoft.Data.SqlClient;
using Microsoft.Extensions.FileProviders;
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
    public void RagOptions_UsesChatForImageDescriptions_AndAllowsEmbeddingOverrides()
    {
        var keys = new[]
        {
            "RAG_CHAT_BASE_URL", "RAG_CHAT_API_KEY", "RAG_CHAT_MODEL",
            "RAG_EMBEDDING_BASE_URL", "RAG_EMBEDDING_API_KEY", "RAG_EMBEDDING_MODEL"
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
            // Embedding uses explicit override
            Assert.Equal("https://generativelanguage.googleapis.com/v1beta/openai/", opts.Embedding.BaseUrl);
            Assert.Equal("gem-key", opts.Embedding.ApiKey);
            Assert.Equal("gemini-embedding-001", opts.Embedding.Model);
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
    public void ChunkSegments_PreservesImagesOnFinalChunk_AndKeepsImageOnlySegments()
    {
        var chunker = new TextChunker();
        var image = new ExtractedImage([1, 2, 3], "image/png", "diagram");
        var segments = new[]
        {
            new ExtractedSegment(1, "Long section", string.Join(' ', Enumerable.Range(1, 100).Select(i => $"word{i}")), [image]),
            new ExtractedSegment(2, "Image-only slide", string.Empty, [image])
        };

        var chunks = chunker.ChunkSegments(segments, targetTokens: 50, overlapTokens: 5);

        Assert.True(chunks.Count >= 3);
        Assert.All(chunks.Take(chunks.Count - 2), chunk => Assert.Empty(chunk.Images ?? []));
        Assert.Contains(image, chunks[^2].Images!);
        Assert.Equal("Visual content: Image-only slide", chunks[^1].TextContent);
        Assert.Contains(image, chunks[^1].Images!);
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

    [Fact]
    public void FindQuestionNumbers_ReturnsHeadersFromSourceSegment()
    {
        var chunker = new TextChunker();

        var questionNumbers = chunker.FindQuestionNumbers(
            "1. Draw the schema.\nQuestion 2: Use the schema from Question 1.");

        Assert.Equal([1, 2], questionNumbers);
    }
}

public sealed class DocumentTextExtractorTests
{
    [Fact]
    public async Task ExtractAsync_Pptx_ExtractsTextNotesAndPreservesImagesWithoutChatCalls()
    {
        var extractor = new DocumentTextExtractor();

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
        Assert.NotEmpty(slide.Images);
        Assert.DoesNotContain("Visual Content:", slide.Text);
    }

    [Fact]
    public async Task ExtractAsync_Pdf_ExtractsPageText()
    {
        var extractor = new DocumentTextExtractor();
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
        var extractor = new DocumentTextExtractor();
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

    internal static void BuildSamplePptx(
        Stream target,
        string bodyText = "Weak entities require an identifying relationship.")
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
                new A.Paragraph(new A.Run(new A.Text(bodyText)))));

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

public sealed class ExamQuestionFacetPlannerTests
{
    [Fact]
    public async Task PlanAsync_PreservesQuestionPartsAndEarlierQuestionDependencies()
    {
        var llm = new FakeLlmClient
        {
            JsonResponse = """
                {
                  "questions": [
                    {
                      "questionNumber": 1,
                      "dependsOnQuestionNumbers": [],
                      "facets": [
                        { "partId": "a", "searchQuery": "Find a key" },
                        { "partId": "b", "searchQuery": "Check normal form" }
                      ]
                    },
                    {
                      "questionNumber": 2,
                      "dependsOnQuestionNumbers": [1],
                      "facets": [
                        { "partId": "main", "searchQuery": "Decompose the relation from question 1" }
                      ]
                    }
                  ]
                }
                """
        };
        var planner = new ExamQuestionFacetPlanner(llm);

        var plan = await planner.PlanAsync([
            new ExamQuestionInput(1, "Relation R(A,B,C), with parts (a) and (b)."),
            new ExamQuestionInput(2, "Using Question 1, decompose R.")
        ]);

        Assert.Equal(2, plan.Questions!.Count);
        Assert.Equal(["a", "b"], plan.Questions[0].Facets!.Select(facet => facet.PartId));
        Assert.Equal([1], plan.Questions[1].DependsOnQuestionNumbers);
        Assert.Single(llm.JsonCalls);
        Assert.Contains("Relation R(A,B,C)", llm.JsonCalls[0].UserPrompt);
        Assert.Contains("Using Question 1", llm.JsonCalls[0].UserPrompt);
    }

    [Fact]
    public async Task PlanAsync_RejectsForwardQuestionDependencies()
    {
        var llm = new FakeLlmClient
        {
            JsonResponse = """
                {
                  "questions": [
                    { "questionNumber": 1, "dependsOnQuestionNumbers": [2], "facets": [] },
                    { "questionNumber": 2, "dependsOnQuestionNumbers": [], "facets": [] }
                  ]
                }
                """
        };
        var planner = new ExamQuestionFacetPlanner(llm);

        await Assert.ThrowsAsync<InvalidOperationException>(() => planner.PlanAsync([
            new ExamQuestionInput(1, "Question one."),
            new ExamQuestionInput(2, "Question two.")
        ]));
    }

    [Fact]
    public async Task PlanAsync_AllowsAValidQuestionPlanWithNoFacets()
    {
        var llm = new FakeLlmClient
        {
            JsonResponse = """
                {
                  "questions": [
                    { "questionNumber": 1, "dependsOnQuestionNumbers": [], "facets": [] }
                  ]
                }
                """
        };
        var planner = new ExamQuestionFacetPlanner(llm);

        var plan = await planner.PlanAsync([new ExamQuestionInput(1, "A whole-question query.")]);

        Assert.Empty(plan.Questions!.Single().Facets!);
    }

    [Fact]
    public async Task PlanAsync_RejectsMissingFacetLists()
    {
        var llm = new FakeLlmClient
        {
            JsonResponse = """
                {
                  "questions": [
                    { "questionNumber": 1, "dependsOnQuestionNumbers": [] }
                  ]
                }
                """
        };
        var planner = new ExamQuestionFacetPlanner(llm);

        await Assert.ThrowsAsync<InvalidOperationException>(() =>
            planner.PlanAsync([new ExamQuestionInput(1, "A question with explicit parts.")]));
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
                ["FilePath"] = null,
                ["ExtractedOutlineJson"] = "[]"
            },
            new Dictionary<string, object?>
            {
                ["MaterialID"] = 20,
                ["Category"] = "Exam",
                ["Title"] = "Midterm Exam",
                ["LectureNumber"] = 6,
                ["FilePath"] = null,
                ["ExtractedOutlineJson"] = "[]"
            },
            new Dictionary<string, object?>
            {
                ["MaterialID"] = 30,
                ["Category"] = "PastExam",
                ["Title"] = "Previous Midterm",
                ["LectureNumber"] = 0,
                ["FilePath"] = null,
                ["ExtractedOutlineJson"] = "[]"
            }
        ]);
        sql.SetupQuery(q => q.Contains("FROM dbo.Material_Chunk"), [
            new Dictionary<string, object?>
            {
                ["TextContent"] = "1. (a) Write a JOIN query. (b) Explain the role of a foreign key.\n2. Using the schema and dependencies in Question 1, normalize R to BCNF."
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
        vectorIndex.HitsToReturn.Add(new VectorSearchHit(
            301, 30, "CSEN501", "PastExam", 0, 1, "Joins", 0.88f, "A previous exam asked students to write a JOIN query."));

        var llm = new FakeLlmClient
        {
            JsonResponses =
            {
                """
                {
                  "questions": [
                    {
                      "questionNumber": 1,
                      "dependsOnQuestionNumbers": [],
                      "facets": [
                        { "partId": "a", "searchQuery": "Write a JOIN query" },
                        { "partId": "b", "searchQuery": "Explain the role of a foreign key" }
                      ]
                    },
                    {
                      "questionNumber": 2,
                      "dependsOnQuestionNumbers": [1],
                      "facets": [
                        { "partId": "main", "searchQuery": "Normalize relation R to BCNF using its stated dependencies" }
                      ]
                    }
                  ]
                }
                """,
                """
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
                      "citedChunkIds": [101, 301],
                      "previouslyAssessedChunkIds": [301]
                    },
                    {
                      "questionNumber": 2,
                      "questionSummary": "BCNF normalization",
                      "status": "MissingPiece",
                      "explanation": "Not delivered up to Lecture 6.",
                      "suggestedAction": "Move BCNF before Midterm or remove Q2.",
                      "citedChunkIds": [999],
                      "previouslyAssessedChunkIds": []
                    }
                  ]
                }
                """
            }
        };

        var embeddingClient = new FakeEmbeddingClient();
        var evaluator = new CurriculumRagEvaluator(
            sql,
            vectorIndex,
            embeddingClient,
            llm,
            new TextChunker(),
            new DocumentTextExtractor(),
            new FakeWebHostEnvironment(),
            NullLogger<CurriculumRagEvaluator>.Instance);

        var result = await evaluator.EvaluateAsync(
            "CSEN501",
            5,
            new RunEvaluationRequest("ExamReadiness", MaterialIds: [10, 30]));

        Assert.Equal(77, result.EvaluationId);
        Assert.Equal(50m, result.OverallScore);
        Assert.False(result.IsPartial);
        Assert.NotNull(result.Findings);
        var exam = Assert.Single(result.Findings!.ExamReadiness);
        Assert.Equal(6, exam.UpToLectureNumber);
        Assert.Equal(2, exam.QuestionFindings.Count);
        Assert.Single(exam.QuestionFindings[0].Citations);
        Assert.Equal(101, exam.QuestionFindings[0].Citations[0].ChunkId);
        Assert.Single(exam.QuestionFindings[0].PreviouslyAssessedCitations);
        Assert.Equal(301, exam.QuestionFindings[0].PreviouslyAssessedCitations[0].ChunkId);
        // Non-existent / stale chunk ID 999 cannot produce ghost citations
        Assert.Empty(exam.QuestionFindings[1].Citations);

        // Verify strict lecture cutoff and per-facet candidate limits were preserved.
        Assert.Contains(vectorIndex.SearchCalls, c => c.MaxLectureNumber == 6 && c.Categories.Contains("Slide"));
        Assert.Contains(vectorIndex.SearchCalls, c => c.MaxLectureNumber is null && c.Categories.Contains("Textbook"));
        Assert.Contains(vectorIndex.SearchCalls, c =>
            c.Categories.Contains(MaterialCategories.PastExam) &&
            c.MaxLectureNumber is null &&
            c.Limit == 3);
        Assert.All(vectorIndex.SearchCalls, call => Assert.Equal([10, 30], call.MaterialIds));
        Assert.All(
            vectorIndex.SearchCalls.Where(c => c.Categories.Contains("Slide") || c.Categories.Contains("Assignment")),
            call => Assert.Equal(3, call.Limit));
        Assert.All(
            vectorIndex.SearchCalls.Where(c => c.Categories.Contains("Textbook")),
            call => Assert.Equal(2, call.Limit));
        Assert.Equal(15, vectorIndex.SearchCalls.Count);
        Assert.Contains(embeddingClient.Inputs, text =>
            text.Contains("Question 1:", StringComparison.Ordinal) &&
            text.Contains("Normalize relation R to BCNF", StringComparison.Ordinal));
        Assert.Contains("Depends on earlier questions: 1.", llm.JsonCalls[1].UserPrompt);
        Assert.Contains("Previously assessed in past exams", llm.JsonCalls[1].UserPrompt);
        Assert.Contains("A previous exam asked students to write a JOIN query.", llm.JsonCalls[1].UserPrompt);
        Assert.Contains("never treat them as proof that instruction was delivered", llm.JsonCalls[1].SystemPrompt);
        Assert.False(exam.IsPartial);
        Assert.Empty(exam.UncoveredParts);
    }

    [Fact]
    public async Task EvaluateAsync_ExamReadiness_UsesLatestAvailableLectureWhenLegacyExamCutoffIsZero()
    {
        var sql = new FakeSqlExecutor();
        sql.SetupQuery(q => q.Contains("FROM dbo.Course WHERE"), [
            new Dictionary<string, object?>
            {
                ["CourseCode"] = "CSEN501",
                ["Title"] = "Programming 3",
                ["Description"] = "Advanced C++"
            }
        ]);
        sql.SetupQuery(q => q.Contains("FROM dbo.Course_Material"), [
            new Dictionary<string, object?>
            {
                ["MaterialID"] = 10,
                ["Category"] = "Slide",
                ["Title"] = "Lecture 1",
                ["LectureNumber"] = 1,
                ["FilePath"] = null,
                ["ExtractedOutlineJson"] = "[]"
            },
            new Dictionary<string, object?>
            {
                ["MaterialID"] = 19,
                ["Category"] = "Slide",
                ["Title"] = "Lecture 9",
                ["LectureNumber"] = 9,
                ["FilePath"] = null,
                ["ExtractedOutlineJson"] = "[]"
            },
            new Dictionary<string, object?>
            {
                ["MaterialID"] = 20,
                ["Category"] = "Exam",
                ["Title"] = "prog3 half mid-term",
                ["LectureNumber"] = 0,
                ["FilePath"] = null,
                ["ExtractedOutlineJson"] = "[]"
            }
        ]);
        sql.SetupQuery(q => q.Contains("FROM dbo.Material_Chunk"), [
            new Dictionary<string, object?> { ["TextContent"] = "1. Explain polymorphism in C++." }
        ]);
        sql.SetupQuery(q => q.Contains("INSERT INTO dbo.Curriculum_Evaluation"), [
            new Dictionary<string, object?>
            {
                ["EvaluationID"] = 90,
                ["CreatedAt"] = new DateTime(2026, 12, 13, 12, 0, 0)
            }
        ]);

        var llm = new FakeLlmClient
        {
            JsonResponses =
            {
                """{"questions":[{"questionNumber":1,"dependsOnQuestionNumbers":[],"facets":[{"partId":"main","searchQuery":"Explain polymorphism in C++"}]}]}""",
                """{"score":0,"summary":"No relevant evidence.","questionFindings":[]}"""
            }
        };
        var vectorIndex = new FakeVectorIndexService();
        var evaluator = new CurriculumRagEvaluator(
            sql,
            vectorIndex,
            new FakeEmbeddingClient(),
            llm,
            new TextChunker(),
            new DocumentTextExtractor(),
            new FakeWebHostEnvironment(),
            NullLogger<CurriculumRagEvaluator>.Instance);

        var result = await evaluator.EvaluateAsync(
            "CSEN501",
            5,
            new RunEvaluationRequest("ExamReadiness", ExamMaterialId: 20));

        var exam = Assert.Single(result.Findings!.ExamReadiness);
        Assert.Equal(9, exam.UpToLectureNumber);
        Assert.Contains(vectorIndex.SearchCalls, call =>
            call.MaxLectureNumber == 9 && call.Categories.Contains("Slide"));
        Assert.Contains("Lecture Cutoff: Covers ONLY up to Lecture 9", llm.JsonCalls[1].UserPrompt);
    }

    [Fact]
    public async Task EvaluateAsync_RejectsMaterialIdsOutsideTheSelectedCourse()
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
                ["FilePath"] = null,
                ["ExtractedOutlineJson"] = "[]"
            }
        ]);

        var evaluator = new CurriculumRagEvaluator(
            sql,
            new FakeVectorIndexService(),
            new FakeEmbeddingClient(),
            new FakeLlmClient(),
            new TextChunker(),
            new DocumentTextExtractor(),
            new FakeWebHostEnvironment(),
            NullLogger<CurriculumRagEvaluator>.Instance);

        var error = await Assert.ThrowsAsync<ArgumentException>(() =>
            evaluator.EvaluateAsync("CSEN501", 5, new RunEvaluationRequest("ExamReadiness", MaterialIds: [999])));

        Assert.Contains("Invalid IDs: 999", error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task EvaluateAsync_ExamReadiness_MarksPartsUncoveredWhenExamEvidenceBudgetIsExceeded()
    {
        var sql = new FakeSqlExecutor();
        sql.SetupQuery(q => q.Contains("FROM dbo.Course WHERE"), [
            new Dictionary<string, object?> { ["CourseCode"] = "CSEN501", ["Title"] = "Databases", ["Description"] = "DB Systems" }
        ]);
        sql.SetupQuery(q => q.Contains("FROM dbo.Course_Material"), [
            new Dictionary<string, object?>
            {
                ["MaterialID"] = 20,
                ["Category"] = "Exam",
                ["Title"] = "Midterm Exam",
                ["LectureNumber"] = 6,
                ["FilePath"] = null,
                ["ExtractedOutlineJson"] = "[]"
            }
        ]);
        sql.SetupQuery(q => q.Contains("FROM dbo.Material_Chunk"), [
            new Dictionary<string, object?> { ["TextContent"] = "1. Multi-part question." }
        ]);
        sql.SetupQuery(q => q.Contains("INSERT INTO dbo.Curriculum_Evaluation"), [
            new Dictionary<string, object?>
            {
                ["EvaluationID"] = 78,
                ["CreatedAt"] = new DateTime(2026, 12, 12, 12, 0, 0)
            }
        ]);

        var facets = Enumerable.Range(1, 41)
            .Select(index => new { partId = $"part-{index}", searchQuery = $"Search topic {index}" })
            .ToList();
        var facetPlanJson = JsonSerializer.Serialize(new
        {
            questions = new[]
            {
                new { questionNumber = 1, dependsOnQuestionNumbers = Array.Empty<int>(), facets }
            }
        }, new JsonSerializerOptions(JsonSerializerDefaults.Web));

        var vectorIndex = new FakeVectorIndexService();
        var deliveredHitId = 1000L;
        var textbookHitId = 2000L;
        vectorIndex.SearchResultsProvider = (_, categories, _) =>
        {
            if (categories.Contains(MaterialCategories.Textbook))
            {
                var id = textbookHitId++;
                return [new VectorSearchHit(id, 20, "CSEN501", "Textbook", 0, 1, "Topic", 0.8f, $"Textbook chunk {id}")];
            }

            var deliveredId = deliveredHitId++;
            return [new VectorSearchHit(deliveredId, 20, "CSEN501", "Slide", 3, 1, "Topic", 0.9f, $"Delivered chunk {deliveredId}")];
        };
        var llm = new FakeLlmClient
        {
            JsonResponses =
            {
                facetPlanJson,
                """{"score":50,"summary":"Evidence budget reached.","questionFindings":[]}"""
            }
        };
        var evaluator = new CurriculumRagEvaluator(
            sql,
            vectorIndex,
            new FakeEmbeddingClient(),
            llm,
            new TextChunker(),
            new DocumentTextExtractor(),
            new FakeWebHostEnvironment(),
            NullLogger<CurriculumRagEvaluator>.Instance);

        var result = await evaluator.EvaluateAsync("CSEN501", 5, new RunEvaluationRequest("ExamReadiness"));

        var exam = Assert.Single(result.Findings!.ExamReadiness);
        Assert.True(result.IsPartial);
        Assert.True(exam.IsPartial);
        Assert.Equal(9, exam.UncoveredParts.Count);
        Assert.Contains(exam.UncoveredParts, part =>
            part.PartId == "part-41" &&
            part.Reason.Contains("facet search limit", StringComparison.OrdinalIgnoreCase));
        Assert.Equal(
            8,
            exam.UncoveredParts.Count(part =>
                part.Reason.Contains("evidence limit", StringComparison.OrdinalIgnoreCase)));
        Assert.Equal(41 * 2, vectorIndex.SearchCalls.Count);
    }

    [Fact]
    public async Task EvaluateAsync_ExamReadiness_EnforcesPastExamContextBudget()
    {
        var sql = new FakeSqlExecutor();
        sql.SetupQuery(q => q.Contains("FROM dbo.Course WHERE"), [
            new Dictionary<string, object?> { ["CourseCode"] = "CSEN501", ["Title"] = "Databases", ["Description"] = "DB Systems" }
        ]);
        sql.SetupQuery(q => q.Contains("FROM dbo.Course_Material"), [
            new Dictionary<string, object?>
            {
                ["MaterialID"] = 20,
                ["Category"] = "Exam",
                ["Title"] = "Midterm Exam",
                ["LectureNumber"] = 0,
                ["FilePath"] = null,
                ["ExtractedOutlineJson"] = "[]"
            },
            new Dictionary<string, object?>
            {
                ["MaterialID"] = 30,
                ["Category"] = "PastExam",
                ["Title"] = "Past Exams",
                ["LectureNumber"] = 0,
                ["FilePath"] = null,
                ["ExtractedOutlineJson"] = "[]"
            }
        ]);
        sql.SetupQuery(q => q.Contains("FROM dbo.Material_Chunk"), [
            new Dictionary<string, object?>
            {
                ["TextContent"] = string.Join(
                    Environment.NewLine,
                    Enumerable.Range(1, 9).Select(questionNumber => $"{questionNumber}. Topic {questionNumber}"))
            }
        ]);
        sql.SetupQuery(q => q.Contains("INSERT INTO dbo.Curriculum_Evaluation"), [
            new Dictionary<string, object?>
            {
                ["EvaluationID"] = 79,
                ["CreatedAt"] = new DateTime(2026, 12, 12, 12, 0, 0)
            }
        ]);

        var plannerResponse = JsonSerializer.Serialize(new
        {
            questions = Enumerable.Range(1, 9)
                .Select(questionNumber => new
                {
                    questionNumber,
                    dependsOnQuestionNumbers = Array.Empty<int>(),
                    facets = Array.Empty<object>()
                })
        }, new JsonSerializerOptions(JsonSerializerDefaults.Web));
        var vectorIndex = new FakeVectorIndexService();
        var nextPastExamChunkId = 3000L;
        vectorIndex.SearchResultsProvider = (_, categories, _) =>
        {
            if (!categories.Contains(MaterialCategories.PastExam))
            {
                return [];
            }

            var hits = Enumerable.Range(0, 3)
                .Select(index =>
                {
                    var chunkId = nextPastExamChunkId++;
                    return new VectorSearchHit(
                        chunkId,
                        30,
                        "CSEN501",
                        MaterialCategories.PastExam,
                        0,
                        index + 1,
                        "Question",
                        0.9f - index * 0.01f,
                        $"Historical question context {chunkId}");
                })
                .ToList();
            return hits;
        };
        var llm = new FakeLlmClient
        {
            JsonResponses =
            {
                plannerResponse,
                """{"score":50,"summary":"Past assessments are context only.","questionFindings":[]}"""
            }
        };
        var evaluator = new CurriculumRagEvaluator(
            sql,
            vectorIndex,
            new FakeEmbeddingClient(),
            llm,
            new TextChunker(),
            new DocumentTextExtractor(),
            new FakeWebHostEnvironment(),
            NullLogger<CurriculumRagEvaluator>.Instance);

        await evaluator.EvaluateAsync("CSEN501", 5, new RunEvaluationRequest("ExamReadiness"));

        var prompt = llm.JsonCalls[1].UserPrompt;
        Assert.Equal(24, prompt.Split("[PastExam ChunkID=", StringSplitOptions.None).Length - 1);
        Assert.Contains("Previously assessed in past exams", prompt);
    }

    [Fact]
    public async Task EvaluateAsync_ExamReadiness_EmbedsQuestionImagesWithoutVisionCalls()
    {
        var root = Path.Combine(Path.GetTempPath(), $"gcaimp-exam-query-{Guid.NewGuid():N}");
        var sourcePath = Path.Combine(root, "uploads", "materials", "CSEN501", "exam.pptx");
        Directory.CreateDirectory(Path.GetDirectoryName(sourcePath)!);

        try
        {
            await using (var stream = File.Create(sourcePath))
            {
                DocumentTextExtractorTests.BuildSamplePptx(stream, "1. Explain this ER diagram.");
            }

            var sql = new FakeSqlExecutor();
            sql.SetupQuery(q => q.Contains("FROM dbo.Course WHERE"), [
                new Dictionary<string, object?> { ["CourseCode"] = "CSEN501", ["Title"] = "Databases", ["Description"] = "DB Systems" }
            ]);
            sql.SetupQuery(q => q.Contains("FROM dbo.Course_Material"), [
                new Dictionary<string, object?>
                {
                    ["MaterialID"] = 20,
                    ["Category"] = "Exam",
                    ["Title"] = "Image Exam",
                    ["LectureNumber"] = 6,
                    ["FilePath"] = "/uploads/materials/CSEN501/exam.pptx",
                    ["ExtractedOutlineJson"] = "[]"
                }
            ]);
            sql.SetupQuery(q => q.Contains("FROM dbo.Material_Chunk"), [
                new Dictionary<string, object?> { ["TextContent"] = "1. Explain this ER diagram.", ["PageOrSlideNo"] = 1 }
            ]);
            sql.SetupQuery(q => q.Contains("INSERT INTO dbo.Curriculum_Evaluation"), [
                new Dictionary<string, object?>
                {
                    ["EvaluationID"] = 79,
                    ["CreatedAt"] = new DateTime(2026, 12, 12, 12, 0, 0)
                }
            ]);

            var llm = new FakeLlmClient
            {
                JsonResponses =
                {
                    """{"questions":[{"questionNumber":1,"dependsOnQuestionNumbers":[],"facets":[{"partId":"main","searchQuery":"Explain the ER diagram"}]}]}""",
                    """{"score":50,"summary":"Image query test.","questionFindings":[]}"""
                }
            };
            var embedding = new FakeEmbeddingClient { SupportsMultimodal = true };
            var environment = new FakeWebHostEnvironment { WebRootPath = root, ContentRootPath = root };
            var evaluator = new CurriculumRagEvaluator(
                sql,
                new FakeVectorIndexService(),
                embedding,
                llm,
                new TextChunker(),
                new DocumentTextExtractor(),
                environment,
                NullLogger<CurriculumRagEvaluator>.Instance);

            await evaluator.EvaluateAsync("CSEN501", 5, new RunEvaluationRequest("ExamReadiness"));

            Assert.Equal(2, embedding.QueryInputs.Count);
            Assert.All(embedding.QueryInputs, input => Assert.NotEmpty(input.Images ?? []));
        }
        finally
        {
            Directory.Delete(root, recursive: true);
        }
    }
}

public sealed class SqlServerVectorIndexServiceTests
{
    [Fact]
    public async Task UpsertChunksAsync_UsesFloat16ForDefault3072DimensionEmbedding()
    {
        var sql = new FakeSqlExecutor();
        var service = new SqlServerVectorIndexService(new RagOptions(), sql);
        await service.UpsertChunksAsync([
            new IndexedChunkPoint(1001, 101, "CSEN501", "Slide", 3, 2, "3NF", new float[3072])
        ]);

        Assert.Contains(sql.ExecutedCommands, command =>
            command.Contains("VECTOR(3072, float16)", StringComparison.Ordinal));
        Assert.Contains(sql.ExecutedCommands, command =>
            command.Contains("MERGE dbo.[RagVector_", StringComparison.Ordinal));
    }

    [Fact]
    public async Task UpsertChunksAsync_UsesProvidedTransactionForVectorRows()
    {
        var rootSql = new FakeSqlExecutor();
        var transactionSql = new FakeSqlExecutor();
        var service = new SqlServerVectorIndexService(new RagOptions(), rootSql);

        await service.UpsertChunksAsync(
            [new IndexedChunkPoint(1001, 101, "CSEN501", "Slide", 3, 2, "3NF", [1f, 0f, 0f])],
            transactionSql);

        Assert.Contains(rootSql.ExecutedCommands, command =>
            command.Contains("CREATE TABLE dbo.[RagVector_", StringComparison.Ordinal));
        Assert.Contains(transactionSql.ExecutedCommands, command =>
            command.Contains("MERGE dbo.[RagVector_", StringComparison.Ordinal));
        Assert.DoesNotContain(rootSql.ExecutedCommands, command =>
            command.Contains("MERGE dbo.[RagVector_", StringComparison.Ordinal));
    }

    [Fact]
    public async Task UpsertChunksAsync_RejectsVectorsOverSqlServerFloat16Limit()
    {
        var service = new SqlServerVectorIndexService(new RagOptions(), new FakeSqlExecutor());

        var exception = await Assert.ThrowsAsync<InvalidOperationException>(() =>
            service.UpsertChunksAsync([
                new IndexedChunkPoint(1, 1, "CSEN501", "Slide", 1, null, null, new float[3997])
            ]));

        Assert.Contains("1-3996", exception.Message, StringComparison.Ordinal);
    }

    [Fact]
    public async Task UpsertChunksAsync_RejectsMixedDimensionsInOneBatch()
    {
        var service = new SqlServerVectorIndexService(new RagOptions(), new FakeSqlExecutor());

        await Assert.ThrowsAsync<InvalidOperationException>(() =>
            service.UpsertChunksAsync([
                new IndexedChunkPoint(1, 1, "CSEN501", "Slide", 1, null, null, [1f, 0f]),
                new IndexedChunkPoint(2, 1, "CSEN501", "Slide", 1, null, null, [1f, 0f, 0f])
            ]));
    }

    [Fact]
    public async Task UpsertChunksAsync_UsesModelScopedTables()
    {
        var optionsA = new RagOptions
        {
            Embedding = new ProviderEndpointOptions("https://api-a.example/v1", "key-a", "embed-model")
        };
        var optionsB = new RagOptions
        {
            Embedding = new ProviderEndpointOptions("https://api-b.example/v1", "key-b", "embed-model")
        };
        var sqlA = new FakeSqlExecutor();
        var sqlB = new FakeSqlExecutor();
        var point = new IndexedChunkPoint(1, 1, "CSEN501", "Slide", 1, null, null, [1f, 0f]);

        await new SqlServerVectorIndexService(optionsA, sqlA).UpsertChunksAsync([point]);
        await new SqlServerVectorIndexService(optionsB, sqlB).UpsertChunksAsync([point]);

        var tableA = $"RagVector_{EmbeddingModelIdentity.Create(optionsA.Embedding)}_2";
        var tableB = $"RagVector_{EmbeddingModelIdentity.Create(optionsB.Embedding)}_2";
        Assert.NotEqual(tableA, tableB);
        Assert.Contains(sqlA.ExecutedCommands, command => command.Contains(tableA, StringComparison.Ordinal));
        Assert.Contains(sqlB.ExecutedCommands, command => command.Contains(tableB, StringComparison.Ordinal));
    }

    [Fact]
    public async Task SearchAsync_UsesExactDistanceBelowHybridThresholdAndHydratesText()
    {
        var options = new RagOptions();
        var modelHash = EmbeddingModelIdentity.Create(options.Embedding);
        var storeName = $"RagVector_{modelHash}_3";
        var sql = new FakeSqlExecutor { ScalarResultProvider = _ => 2L };
        sql.SetupQuery(query => query.Contains("FROM dbo.Vector_Index_Registry", StringComparison.Ordinal), [
            RegistryRow(modelHash, 3, "float32", storeName)
        ]);
        sql.SetupQuery(query => query.Contains("VECTOR_DISTANCE", StringComparison.Ordinal), [
            new Dictionary<string, object?> { ["ChunkID"] = 1001, ["Score"] = 0.92f }
        ]);
        sql.SetupQuery(query => query.Contains("FROM dbo.Material_Chunk", StringComparison.Ordinal), [
            MaterialChunkRow(1001, 101, "CSEN501", "Slide", 3, 2, "3NF",
                "Third Normal Form eliminates transitive dependencies.")
        ]);

        var service = new SqlServerVectorIndexService(options, sql);
        var hits = await service.SearchAsync(
            "CSEN501",
            [1f, 0f, 0f],
            [MaterialCategories.Slide],
            maxLectureNumber: 6,
            materialIds: [101]);

        var hit = Assert.Single(hits);
        Assert.Equal(1001, hit.ChunkId);
        Assert.Equal(0.92f, hit.Score);
        Assert.Contains(sql.QueryCommands, query => query.Contains("VECTOR_DISTANCE", StringComparison.Ordinal));
        Assert.Contains(sql.QueryCommands, query =>
            query.Contains("LectureNumber <= @MaxLectureNumber", StringComparison.Ordinal));
        Assert.Contains(sql.QueryCommands, query =>
            query.Contains("MaterialID IN (@MaterialId0)", StringComparison.Ordinal));
        Assert.Equal("Third Normal Form eliminates transitive dependencies.", hit.TextContent);
    }

    [Fact]
    public async Task SearchAsync_UsesDiskAnnAboveHybridThreshold()
    {
        var options = new RagOptions();
        var modelHash = EmbeddingModelIdentity.Create(options.Embedding);
        var storeName = $"RagVector_{modelHash}_3";
        var sql = new FakeSqlExecutor { ScalarResultProvider = _ => 50_001L };
        sql.SetupQuery(query => query.Contains("FROM dbo.Vector_Index_Registry", StringComparison.Ordinal), [
            RegistryRow(modelHash, 3, "float32", storeName)
        ]);
        sql.SetupQuery(query => query.Contains("FROM VECTOR_SEARCH", StringComparison.Ordinal), [
            new Dictionary<string, object?> { ["ChunkID"] = 1001, ["Score"] = 0.92f }
        ]);
        sql.SetupQuery(query => query.Contains("FROM dbo.Material_Chunk", StringComparison.Ordinal), [
            MaterialChunkRow(1001, 101, "CSEN501", "Slide", 3, 2, "3NF", "Text.")
        ]);

        var service = new SqlServerVectorIndexService(options, sql);
        var hits = await service.SearchAsync(
            "CSEN501",
            [1f, 0f, 0f],
            [MaterialCategories.Slide],
            materialIds: [101]);

        Assert.Single(hits);
        Assert.Contains(sql.QueryCommands, query =>
            query.Contains("WITH APPROXIMATE", StringComparison.Ordinal) &&
            query.Contains("VECTOR_SEARCH", StringComparison.Ordinal) &&
            query.Contains("v.MaterialID IN (@MaterialId0)", StringComparison.Ordinal));
        Assert.Contains(sql.ExecutedCommands, command =>
            command.Contains("CREATE VECTOR INDEX", StringComparison.Ordinal));
    }

    [Fact]
    public async Task DeleteByMaterialAsync_RemovesRowsFromEveryRegisteredModelStore()
    {
        var currentHash = EmbeddingModelIdentity.Create(new RagOptions().Embedding);
        var previousHash = new string('a', 64);
        var currentStore = $"RagVector_{currentHash}_3";
        var previousStore = $"RagVector_{previousHash}_2";
        var sql = new FakeSqlExecutor();
        sql.SetupQuery(query => query.Contains("FROM dbo.Vector_Index_Registry", StringComparison.Ordinal), [
            RegistryRow(currentHash, 3, "float32", currentStore),
            RegistryRow(previousHash, 2, "float32", previousStore)
        ]);

        await new SqlServerVectorIndexService(new RagOptions(), sql).DeleteByMaterialAsync(101);

        var deleteCommands = sql.ExecutedCommands
            .Where(command => command.StartsWith("DELETE FROM dbo.[RagVector_", StringComparison.Ordinal))
            .ToList();
        Assert.Equal(2, deleteCommands.Count);
        Assert.Contains(deleteCommands, command => command.Contains(currentStore, StringComparison.Ordinal));
        Assert.Contains(deleteCommands, command => command.Contains(previousStore, StringComparison.Ordinal));
    }

    [Fact]
    public async Task DeleteByMaterialAsync_UsesProvidedTransactionForVectorRows()
    {
        var modelHash = EmbeddingModelIdentity.Create(new RagOptions().Embedding);
        var storeName = $"RagVector_{modelHash}_3";
        var transactionSql = new FakeSqlExecutor();
        transactionSql.SetupQuery(query => query.Contains("FROM dbo.Vector_Index_Registry", StringComparison.Ordinal), [
            RegistryRow(modelHash, 3, "float32", storeName)
        ]);
        var service = new SqlServerVectorIndexService(new RagOptions(), new FakeSqlExecutor());

        await service.DeleteByMaterialAsync(101, transactionSql);

        Assert.Contains(transactionSql.ExecutedCommands, command =>
            command == $"DELETE FROM dbo.[{storeName}] WHERE MaterialID = @MaterialID");
    }

    private static Dictionary<string, object?> RegistryRow(
        string modelHash,
        int dimensions,
        string baseType,
        string tableName) =>
        new()
        {
            ["ModelIdentityHash"] = modelHash,
            ["Dimensions"] = dimensions,
            ["VectorBaseType"] = baseType,
            ["VectorTableName"] = tableName
        };

    private static Dictionary<string, object?> MaterialChunkRow(
        int chunkId,
        int materialId,
        string courseCode,
        string category,
        int lectureNumber,
        int pageOrSlideNo,
        string sectionTitle,
        string textContent) =>
        new()
        {
            ["ChunkID"] = chunkId,
            ["MaterialID"] = materialId,
            ["CourseCode"] = courseCode,
            ["Category"] = category,
            ["LectureNumber"] = lectureNumber,
            ["PageOrSlideNo"] = pageOrSlideNo,
            ["SectionTitle"] = sectionTitle,
            ["TextContent"] = textContent
        };
}

internal sealed class FakeWebHostEnvironment : IWebHostEnvironment
{
    public string ApplicationName { get; set; } = nameof(FakeWebHostEnvironment);
    public string EnvironmentName { get; set; } = "Testing";
    public string ContentRootPath { get; set; } = Path.GetTempPath();
    public string WebRootPath { get; set; } = Path.GetTempPath();
    public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
    public IFileProvider WebRootFileProvider { get; set; } = new NullFileProvider();
}

internal sealed class FakeLlmClient : ILlmClient
{
    public string JsonResponse { get; set; } = "{}";
    public List<string> JsonResponses { get; } = [];
    public List<(string SystemPrompt, string UserPrompt)> JsonCalls { get; } = [];
    private int _jsonResponseIndex;

    public Task<T> CompleteJsonAsync<T>(string systemPrompt, string userPrompt, CancellationToken cancellationToken = default)
    {
        JsonCalls.Add((systemPrompt, userPrompt));
        var response = _jsonResponseIndex < JsonResponses.Count
            ? JsonResponses[_jsonResponseIndex++]
            : JsonResponse;
        var result = JsonSerializer.Deserialize<T>(response, new JsonSerializerOptions(JsonSerializerDefaults.Web)
        {
            PropertyNameCaseInsensitive = true
        });
        return Task.FromResult(result!);
    }
}

internal sealed class FakeEmbeddingClient : IEmbeddingClient
{
    public string ModelName => "fake-embed-3";
    public string ModelIdentity => "fake-model-identity";
    public bool SupportsMultimodal { get; set; }
    public List<string> Inputs { get; } = [];
    public List<EmbeddingInput> QueryInputs { get; } = [];

    public Task<IReadOnlyList<float[]>> EmbedBatchAsync(IReadOnlyList<string> inputs, CancellationToken cancellationToken = default)
    {
        Inputs.AddRange(inputs);
        IReadOnlyList<float[]> vectors = inputs.Select(_ => new[] { 0.5f, 0.5f, 0.5f }).ToList();
        return Task.FromResult(vectors);
    }

    public Task<IReadOnlyList<float[]>> EmbedQueriesAsync(IReadOnlyList<EmbeddingInput> inputs, CancellationToken cancellationToken = default)
    {
        QueryInputs.AddRange(inputs);
        return EmbedBatchAsync(inputs.Select(input => input.Text).ToList(), cancellationToken);
    }

    public Task<IReadOnlyList<float[]>> EmbedDocumentsAsync(IReadOnlyList<EmbeddingInput> inputs, CancellationToken cancellationToken = default) =>
        EmbedBatchAsync(inputs.Select(input => input.Text).ToList(), cancellationToken);
}

internal sealed class FakeVectorIndexService : IVectorIndexService
{
    public List<IndexedChunkPoint> UpsertedChunks { get; } = [];
    public List<VectorSearchHit> HitsToReturn { get; } = [];
    public List<(
        string CourseCode,
        IReadOnlyCollection<string> Categories,
        int? MaxLectureNumber,
        int Limit,
        IReadOnlyCollection<int>? MaterialIds)> SearchCalls { get; } = [];
    public Func<float[], IReadOnlyCollection<string>, int?, IReadOnlyList<VectorSearchHit>>? SearchResultsProvider { get; set; }

    public Task UpsertChunksAsync(IReadOnlyList<IndexedChunkPoint> chunks, CancellationToken cancellationToken = default)
    {
        UpsertedChunks.AddRange(chunks);
        return Task.CompletedTask;
    }

    public Task UpsertChunksAsync(
        IReadOnlyList<IndexedChunkPoint> chunks,
        ISqlExecutor transactionExecutor,
        CancellationToken cancellationToken = default) =>
        UpsertChunksAsync(chunks, cancellationToken);

    public Task<IReadOnlyList<VectorSearchHit>> SearchAsync(
        string courseCode,
        float[] queryVector,
        IReadOnlyCollection<string> categories,
        int? maxLectureNumber = null,
        int limit = 8,
        CancellationToken cancellationToken = default,
        IReadOnlyCollection<int>? materialIds = null)
    {
        SearchCalls.Add((courseCode, categories, maxLectureNumber, limit, materialIds));
        var sourceHits = SearchResultsProvider is not null
            ? SearchResultsProvider(queryVector, categories, maxLectureNumber)
            : HitsToReturn;

        var filtered = sourceHits
            .Where(h => string.Equals(h.CourseCode, courseCode, StringComparison.OrdinalIgnoreCase))
            .Where(h => categories.Contains(h.Category))
            .Where(h => !maxLectureNumber.HasValue || h.LectureNumber <= maxLectureNumber.Value)
            .Where(h => materialIds is null || materialIds.Contains(h.MaterialId))
            .Take(limit)
            .ToList();
        return Task.FromResult<IReadOnlyList<VectorSearchHit>>(filtered);
    }

    public Task DeleteByMaterialAsync(int materialId, CancellationToken cancellationToken = default) =>
        Task.CompletedTask;

    public Task DeleteByMaterialAsync(
        int materialId,
        ISqlExecutor transactionExecutor,
        CancellationToken cancellationToken = default) =>
        DeleteByMaterialAsync(materialId, cancellationToken);
}

internal sealed class FakeSqlExecutor : ISqlExecutor
{
    private readonly List<(Func<string, bool> Predicate, IReadOnlyList<Dictionary<string, object?>> Rows)> _queries = [];
    public List<string> ExecutedCommands { get; } = [];
    public List<string> QueryCommands { get; } = [];
    public Func<string, object?>? ScalarResultProvider { get; set; }

    public void SetupQuery(Func<string, bool> predicate, IReadOnlyList<Dictionary<string, object?>> rows) =>
        _queries.Add((predicate, rows));

    public Task<IReadOnlyList<Dictionary<string, object?>>> QueryAsync(
        string sql,
        IEnumerable<SqlParameter>? parameters = null,
        CommandType commandType = CommandType.Text,
        CancellationToken cancellationToken = default)
    {
        QueryCommands.Add(sql);
        foreach (var (predicate, rows) in _queries.AsEnumerable().Reverse())
        {
            if (predicate(sql))
            {
                return Task.FromResult(rows);
            }
        }

        return Task.FromResult<IReadOnlyList<Dictionary<string, object?>>>([]);
    }

    public async Task<SqlQueryResult> QueryWithResultAsync(
        string sql,
        IEnumerable<SqlParameter>? parameters = null,
        CommandType commandType = CommandType.StoredProcedure,
        CancellationToken cancellationToken = default) =>
        new(await QueryAsync(sql, parameters, commandType, cancellationToken), [], null);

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
        CancellationToken cancellationToken = default)
    {
        var result = ScalarResultProvider?.Invoke(sql);
        if (result is null)
        {
            return Task.FromResult<T?>(default);
        }

        var targetType = Nullable.GetUnderlyingType(typeof(T)) ?? typeof(T);
        return Task.FromResult((T?)Convert.ChangeType(result, targetType));
    }

    public Task<T> ExecuteInTransactionAsync<T>(
        Func<ISqlExecutor, CancellationToken, Task<T>> work,
        CancellationToken cancellationToken = default) =>
        work(this, cancellationToken);
}
