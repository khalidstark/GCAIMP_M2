using System.Data;
using System.Text;
using System.Text.Json;
using Gcaimp.Api.Data;
using Gcaimp.Api.Rag.Clients;
using Gcaimp.Api.Rag.Ingestion;
using Gcaimp.Api.Rag.Models;
using Gcaimp.Api.Rag.VectorStore;
using Microsoft.Data.SqlClient;

namespace Gcaimp.Api.Rag.Evaluation;

public sealed class CurriculumRagEvaluator(
    ISqlExecutor sqlExecutor,
    IVectorIndexService vectorIndex,
    IEmbeddingClient embeddingClient,
    ILlmClient llmClient,
    TextChunker chunker)
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web)
    {
        PropertyNameCaseInsensitive = true
    };

    public async Task<CurriculumEvaluationDto> EvaluateAsync(
        string courseCode,
        int requestedByMemberId,
        RunEvaluationRequest request,
        CancellationToken cancellationToken = default)
    {
        var canonicalType = EvaluationTypes.All.FirstOrDefault(
            t => string.Equals(t, request.EvaluationType?.Trim(), StringComparison.OrdinalIgnoreCase))
            ?? throw new ArgumentException(
                "Invalid EvaluationType. Must be SlidesAndOrdering, ExamReadiness, or FullCourse.",
                nameof(request));

        var trimmedCourse = courseCode.Trim();
        var courseRows = await sqlExecutor.QueryAsync(
            "SELECT CourseCode, Title, Description FROM dbo.Course WHERE CourseCode = @CourseCode",
            [new SqlParameter("@CourseCode", trimmedCourse)],
            CommandType.Text,
            cancellationToken);

        if (courseRows.Count == 0)
        {
            throw new KeyNotFoundException($"Course '{trimmedCourse}' does not exist.");
        }

        var courseTitle = Convert.ToString(courseRows[0]["Title"]) ?? trimmedCourse;
        var materials = await LoadMaterialsAsync(trimmedCourse, cancellationToken);
        var materialTitleLookup = materials.ToDictionary(m => m.MaterialId, m => m.Title);

        SlidesAndOrderingResult? slidesResult = null;
        var examResults = new List<ExamReadinessResult>();

        if (canonicalType is EvaluationTypes.SlidesAndOrdering or EvaluationTypes.FullCourse)
        {
            slidesResult = await EvaluateSlidesAndOrderingAsync(
                trimmedCourse, courseTitle, materials, materialTitleLookup, cancellationToken);
        }

        if (canonicalType is EvaluationTypes.ExamReadiness or EvaluationTypes.FullCourse)
        {
            var exams = materials
                .Where(m => string.Equals(m.Category, MaterialCategories.Exam, StringComparison.OrdinalIgnoreCase))
                .Where(m => request.ExamMaterialId is null || m.MaterialId == request.ExamMaterialId.Value)
                .ToList();

            foreach (var exam in exams)
            {
                var examResult = await EvaluateSingleExamAsync(
                    trimmedCourse, exam, materialTitleLookup, cancellationToken);
                examResults.Add(examResult);
            }
        }

        var findings = new FullEvaluationFindings(slidesResult, examResults);
        var (overallScore, summary) = ComputeOverallSummary(slidesResult, examResults);
        var findingsJson = JsonSerializer.Serialize(findings, JsonOptions);

        var inserted = await sqlExecutor.QueryAsync(
            """
            INSERT INTO dbo.Curriculum_Evaluation
                (CourseCode, SemesterID, RequestedByMemberID, EvaluationType, Status, OverallScore, Summary, FindingsJson)
            VALUES
                (@CourseCode, @SemesterID, @RequestedByMemberID, @EvaluationType, 'Completed', @OverallScore, @Summary, @FindingsJson);

            SELECT CAST(SCOPE_IDENTITY() AS INT) AS EvaluationID, GETDATE() AS CreatedAt;
            """,
            [
                new SqlParameter("@CourseCode", trimmedCourse),
                new SqlParameter("@SemesterID", (object?)request.SemesterId ?? DBNull.Value),
                new SqlParameter("@RequestedByMemberID", requestedByMemberId),
                new SqlParameter("@EvaluationType", canonicalType),
                new SqlParameter("@OverallScore", overallScore.HasValue ? overallScore.Value : DBNull.Value),
                new SqlParameter("@Summary", summary),
                new SqlParameter("@FindingsJson", findingsJson)
            ],
            CommandType.Text,
            cancellationToken);

        return new CurriculumEvaluationDto(
            Convert.ToInt32(inserted[0]["EvaluationID"]),
            trimmedCourse,
            request.SemesterId,
            requestedByMemberId,
            canonicalType,
            "Completed",
            overallScore,
            summary,
            findings,
            Convert.ToDateTime(inserted[0]["CreatedAt"]));
    }

    public async Task<IReadOnlyList<CurriculumEvaluationDto>> ListEvaluationsAsync(
        string courseCode,
        CancellationToken cancellationToken = default)
    {
        var rows = await sqlExecutor.QueryAsync(
            """
            SELECT EvaluationID, CourseCode, SemesterID, RequestedByMemberID,
                   EvaluationType, Status, OverallScore, Summary, FindingsJson, CreatedAt
            FROM dbo.Curriculum_Evaluation
            WHERE CourseCode = @CourseCode
            ORDER BY CreatedAt DESC, EvaluationID DESC
            """,
            [new SqlParameter("@CourseCode", courseCode.Trim())],
            CommandType.Text,
            cancellationToken);

        return rows.Select(row =>
        {
            var findingsJson = row["FindingsJson"] as string;
            var findings = string.IsNullOrWhiteSpace(findingsJson)
                ? null
                : JsonSerializer.Deserialize<FullEvaluationFindings>(findingsJson, JsonOptions);

            return new CurriculumEvaluationDto(
                Convert.ToInt32(row["EvaluationID"]),
                Convert.ToString(row["CourseCode"]) ?? string.Empty,
                row["SemesterID"] is null ? null : Convert.ToInt32(row["SemesterID"]),
                Convert.ToInt32(row["RequestedByMemberID"]),
                Convert.ToString(row["EvaluationType"]) ?? string.Empty,
                Convert.ToString(row["Status"]) ?? string.Empty,
                row["OverallScore"] is null ? null : Convert.ToDecimal(row["OverallScore"]),
                row["Summary"] as string,
                findings,
                Convert.ToDateTime(row["CreatedAt"]));
        }).ToList();
    }

    private async Task<SlidesAndOrderingResult> EvaluateSlidesAndOrderingAsync(
        string courseCode,
        string courseTitle,
        IReadOnlyList<MaterialRecord> materials,
        IReadOnlyDictionary<int, string> materialTitleLookup,
        CancellationToken cancellationToken)
    {
        var ilos = await sqlExecutor.QueryAsync(
            "SELECT ILOCode, Statement, CognitiveLevel FROM dbo.ViewCourseILOs(@CourseCode)",
            [new SqlParameter("@CourseCode", courseCode)],
            CommandType.Text,
            cancellationToken);

        var slides = materials
            .Where(m => string.Equals(m.Category, MaterialCategories.Slide, StringComparison.OrdinalIgnoreCase))
            .OrderBy(m => m.LectureNumber)
            .ThenBy(m => m.MaterialId)
            .ToList();

        var assignments = materials
            .Where(m => string.Equals(m.Category, MaterialCategories.Assignment, StringComparison.OrdinalIgnoreCase))
            .OrderBy(m => m.LectureNumber)
            .ToList();

        var textbooks = materials
            .Where(m => string.Equals(m.Category, MaterialCategories.Textbook, StringComparison.OrdinalIgnoreCase))
            .ToList();

        // Build targeted search queries from ILOs and slide outlines to retrieve Textbook + Assignment + Slide evidence.
        var queryTexts = new List<string>();
        foreach (var ilo in ilos.Take(10))
        {
            queryTexts.Add($"{ilo["ILOCode"]}: {ilo["Statement"]}");
        }
        foreach (var slide in slides.Take(12))
        {
            var topics = string.Join("; ", slide.Outline.Take(6).Select(o => o.Topic));
            queryTexts.Add($"Lecture {slide.LectureNumber} ({slide.Title}): {topics}");
        }

        if (queryTexts.Count == 0)
        {
            queryTexts.Add($"{courseCode} {courseTitle} curriculum syllabus topics");
        }

        var queryVectors = await embeddingClient.EmbedBatchAsync(queryTexts, cancellationToken);
        var retrievedByChunkId = new Dictionary<long, VectorSearchHit>();

        foreach (var vector in queryVectors)
        {
            var hits = await vectorIndex.SearchAsync(
                courseCode,
                vector,
                [MaterialCategories.Textbook, MaterialCategories.Assignment, MaterialCategories.Slide],
                maxLectureNumber: null,
                limit: 5,
                cancellationToken);

            foreach (var hit in hits)
            {
                if (!retrievedByChunkId.TryGetValue(hit.ChunkId, out var existing) || hit.Score > existing.Score)
                {
                    retrievedByChunkId[hit.ChunkId] = hit;
                }
            }
        }

        var evidenceList = retrievedByChunkId.Values
            .OrderByDescending(h => h.Score)
            .Take(28)
            .ToList();

        var evidenceLookup = evidenceList.ToDictionary(h => h.ChunkId);

        var prompt = new StringBuilder();
        prompt.AppendLine($"Course: {courseCode} - {courseTitle}");
        prompt.AppendLine();
        prompt.AppendLine("=== COURSE ILOs ===");
        if (ilos.Count == 0)
        {
            prompt.AppendLine("(No ILOs defined in dbo.ILO for this course.)");
        }
        else
        {
            foreach (var ilo in ilos)
            {
                prompt.AppendLine($"- [{ilo["ILOCode"]}] ({ilo["CognitiveLevel"]}): {ilo["Statement"]}");
            }
        }

        prompt.AppendLine();
        prompt.AppendLine("=== TEXTBOOKS ===");
        foreach (var tb in textbooks)
        {
            prompt.AppendLine($"- Textbook MaterialID={tb.MaterialId}: {tb.Title} ({tb.Outline.Count} outline sections)");
        }

        prompt.AppendLine();
        prompt.AppendLine("=== ORDERED LECTURE SLIDES (Lecture 1..N) ===");
        foreach (var slide in slides)
        {
            prompt.AppendLine($"Lecture {slide.LectureNumber} | MaterialID={slide.MaterialId} | Title={slide.Title}");
            foreach (var item in slide.Outline.Take(10))
            {
                prompt.AppendLine($"  - Slide {item.PageOrSlideNo}: {item.Topic} -- {item.Summary}");
            }
        }

        prompt.AppendLine();
        prompt.AppendLine("=== PRACTICE ASSIGNMENTS ===");
        foreach (var asg in assignments)
        {
            prompt.AppendLine($"Assignment MaterialID={asg.MaterialId} | Covers up to Lecture {asg.LectureNumber} | Title={asg.Title}");
            foreach (var item in asg.Outline.Take(8))
            {
                prompt.AppendLine($"  - Page {item.PageOrSlideNo}: {item.Topic} -- {item.Summary}");
            }
        }

        prompt.AppendLine();
        prompt.AppendLine("=== RETRIEVED EVIDENCE CHUNKS (Cite using exact chunkIds) ===");
        foreach (var hit in evidenceList)
        {
            var title = materialTitleLookup.GetValueOrDefault(hit.MaterialId, $"Material {hit.MaterialId}");
            prompt.AppendLine(
                $"[ChunkID={hit.ChunkId} | {hit.Category} | {title} | Lecture={hit.LectureNumber} | Page/Slide={hit.PageOrSlideNo?.ToString() ?? "?"}] {hit.TextContent}");
        }

        const string systemPrompt = """
            You are a senior university curriculum reviewer auditing lecture slides, topic ordering, practice assignments, and ILO alignment.
            Evaluate strictly using the provided course materials and retrieved evidence chunks.
            Return ONLY valid JSON matching this exact schema:
            {
              "score": 0-100,
              "summary": "concise executive summary",
              "topicOrderFindings": [
                {
                  "lectureNumber": 1,
                  "materialTitle": "...",
                  "issueType": "OutOfOrder | PrerequisiteViolation | Redundant | MissingTransition",
                  "severity": "High | Medium | Low",
                  "description": "...",
                  "recommendation": "...",
                  "citedChunkIds": [123]
                }
              ],
              "slideGaps": [
                {
                  "area": "...",
                  "severity": "High | Medium | Low",
                  "description": "...",
                  "recommendation": "...",
                  "citedChunkIds": [123]
                }
              ],
              "assignmentGaps": [
                {
                  "area": "...",
                  "severity": "High | Medium | Low",
                  "description": "...",
                  "recommendation": "...",
                  "citedChunkIds": [123]
                }
              ],
              "iloCoverage": [
                {
                  "iloCode": "ILO-1",
                  "statement": "...",
                  "coverageStatus": "Covered | PartiallyCovered | Missing",
                  "evidenceSummary": "...",
                  "citedChunkIds": [123]
                }
              ]
            }
            """;

        var raw = await llmClient.CompleteJsonAsync<LlmSlidesReport>(systemPrompt, prompt.ToString(), cancellationToken);

        return new SlidesAndOrderingResult(
            Math.Clamp(raw.Score, 0m, 100m),
            raw.Summary ?? string.Empty,
            (raw.TopicOrderFindings ?? []).Select(f => new TopicOrderFinding(
                f.LectureNumber,
                f.MaterialTitle ?? string.Empty,
                f.IssueType ?? "OutOfOrder",
                f.Severity ?? "Medium",
                f.Description ?? string.Empty,
                f.Recommendation ?? string.Empty,
                ResolveCitations(f.CitedChunkIds, evidenceLookup, materialTitleLookup))).ToList(),
            (raw.SlideGaps ?? []).Select(g => new GapFinding(
                g.Area ?? string.Empty,
                g.Severity ?? "Medium",
                g.Description ?? string.Empty,
                g.Recommendation ?? string.Empty,
                ResolveCitations(g.CitedChunkIds, evidenceLookup, materialTitleLookup))).ToList(),
            (raw.AssignmentGaps ?? []).Select(g => new GapFinding(
                g.Area ?? string.Empty,
                g.Severity ?? "Medium",
                g.Description ?? string.Empty,
                g.Recommendation ?? string.Empty,
                ResolveCitations(g.CitedChunkIds, evidenceLookup, materialTitleLookup))).ToList(),
            (raw.IloCoverage ?? []).Select(i => new IloCoverageItem(
                i.IloCode ?? string.Empty,
                i.Statement ?? string.Empty,
                i.CoverageStatus ?? "PartiallyCovered",
                i.EvidenceSummary ?? string.Empty,
                ResolveCitations(i.CitedChunkIds, evidenceLookup, materialTitleLookup))).ToList());
    }

    private async Task<ExamReadinessResult> EvaluateSingleExamAsync(
        string courseCode,
        MaterialRecord exam,
        IReadOnlyDictionary<int, string> materialTitleLookup,
        CancellationToken cancellationToken)
    {
        var examChunkRows = await sqlExecutor.QueryAsync(
            """
            SELECT TextContent
            FROM dbo.Material_Chunk
            WHERE MaterialID = @MaterialID
            ORDER BY ChunkIndex ASC
            """,
            [new SqlParameter("@MaterialID", exam.MaterialId)],
            CommandType.Text,
            cancellationToken);

        var fullExamText = string.Join("\n", examChunkRows.Select(r => Convert.ToString(r["TextContent"]) ?? string.Empty));
        var questions = chunker.SplitExamQuestions(fullExamText);
        if (questions.Count == 0)
        {
            return new ExamReadinessResult(
                exam.MaterialId,
                exam.Title,
                exam.LectureNumber,
                0m,
                "No exam questions could be parsed from the uploaded exam.",
                []);
        }

        var questionVectors = await embeddingClient.EmbedBatchAsync(
            questions.Select(q => q.QuestionText).ToList(),
            cancellationToken);

        var prompt = new StringBuilder();
        prompt.AppendLine($"Exam: {exam.Title} (MaterialID={exam.MaterialId})");
        prompt.AppendLine($"Lecture Cutoff: Covers ONLY up to Lecture {exam.LectureNumber} (slides/assignments with LectureNumber > {exam.LectureNumber} were NOT delivered before this exam).");
        prompt.AppendLine();

        var allEvidenceLookup = new Dictionary<long, VectorSearchHit>();

        for (var i = 0; i < questions.Count; i++)
        {
            var (qNum, qText) = questions[i];

            // Crucial scoping: only Slides & Assignments delivered up to exam.LectureNumber!
            var deliveredHits = await vectorIndex.SearchAsync(
                courseCode,
                questionVectors[i],
                [MaterialCategories.Slide, MaterialCategories.Assignment],
                maxLectureNumber: exam.LectureNumber,
                limit: 5,
                cancellationToken);

            var textbookHits = await vectorIndex.SearchAsync(
                courseCode,
                questionVectors[i],
                [MaterialCategories.Textbook],
                maxLectureNumber: null,
                limit: 3,
                cancellationToken);

            prompt.AppendLine($"=== Question {qNum} ===");
            prompt.AppendLine(qText);
            prompt.AppendLine($"Delivered Evidence (Lectures <= {exam.LectureNumber}):");
            if (deliveredHits.Count == 0)
            {
                prompt.AppendLine("  (No matching slide or assignment chunks delivered up to this lecture cutoff.)");
            }
            else
            {
                foreach (var hit in deliveredHits)
                {
                    allEvidenceLookup[hit.ChunkId] = hit;
                    var title = materialTitleLookup.GetValueOrDefault(hit.MaterialId, $"Material {hit.MaterialId}");
                    prompt.AppendLine($"  [ChunkID={hit.ChunkId} | {hit.Category} | {title} | Lecture={hit.LectureNumber} | Page/Slide={hit.PageOrSlideNo?.ToString() ?? "?"} | Score={hit.Score:F3}] {hit.TextContent}");
                }
            }

            prompt.AppendLine("Reference Textbook Context:");
            foreach (var hit in textbookHits)
            {
                allEvidenceLookup[hit.ChunkId] = hit;
                var title = materialTitleLookup.GetValueOrDefault(hit.MaterialId, $"Material {hit.MaterialId}");
                prompt.AppendLine($"  [ChunkID={hit.ChunkId} | Textbook | {title} | Page={hit.PageOrSlideNo?.ToString() ?? "?"} | Score={hit.Score:F3}] {hit.TextContent}");
            }

            prompt.AppendLine();
        }

        const string systemPrompt = """
            You are evaluating exam readiness and missing instructional pieces.
            For each exam question, judge whether it was adequately taught in the DELIVERED slides & assignments (Lectures <= cutoff).
            If a topic only appears in the Reference Textbook (or not at all in delivered slides/assignments), flag it as MissingPiece or PartiallyCovered.
            Return ONLY valid JSON matching this exact schema:
            {
              "score": 0-100,
              "summary": "overall exam readiness summary",
              "questionFindings": [
                {
                  "questionNumber": 1,
                  "questionSummary": "...",
                  "status": "Covered | PartiallyCovered | MissingPiece | DifficultyMismatch",
                  "explanation": "...",
                  "suggestedAction": "...",
                  "citedChunkIds": [123]
                }
              ]
            }
            """;

        var raw = await llmClient.CompleteJsonAsync<LlmExamReport>(systemPrompt, prompt.ToString(), cancellationToken);

        var questionFindings = (raw.QuestionFindings ?? []).Select(q => new ExamQuestionFinding(
            q.QuestionNumber,
            q.QuestionSummary ?? string.Empty,
            q.Status ?? "PartiallyCovered",
            q.Explanation ?? string.Empty,
            q.SuggestedAction ?? string.Empty,
            ResolveCitations(q.CitedChunkIds, allEvidenceLookup, materialTitleLookup))).ToList();

        return new ExamReadinessResult(
            exam.MaterialId,
            exam.Title,
            exam.LectureNumber,
            Math.Clamp(raw.Score, 0m, 100m),
            raw.Summary ?? string.Empty,
            questionFindings);
    }

    private async Task<IReadOnlyList<MaterialRecord>> LoadMaterialsAsync(
        string courseCode,
        CancellationToken cancellationToken)
    {
        var rows = await sqlExecutor.QueryAsync(
            """
            SELECT MaterialID, Category, Title, LectureNumber, ExtractedOutlineJson
            FROM dbo.Course_Material
            WHERE CourseCode = @CourseCode
            ORDER BY LectureNumber ASC, MaterialID ASC
            """,
            [new SqlParameter("@CourseCode", courseCode)],
            CommandType.Text,
            cancellationToken);

        return rows.Select(row =>
        {
            var outlineJson = row["ExtractedOutlineJson"] as string;
            var outline = string.IsNullOrWhiteSpace(outlineJson)
                ? []
                : JsonSerializer.Deserialize<List<TopicOutlineItem>>(outlineJson, JsonOptions) ?? [];

            return new MaterialRecord(
                Convert.ToInt32(row["MaterialID"]),
                Convert.ToString(row["Category"]) ?? string.Empty,
                Convert.ToString(row["Title"]) ?? string.Empty,
                Convert.ToInt32(row["LectureNumber"]),
                outline);
        }).ToList();
    }

    private static IReadOnlyList<RagCitation> ResolveCitations(
        IReadOnlyList<long>? chunkIds,
        IReadOnlyDictionary<long, VectorSearchHit> evidenceLookup,
        IReadOnlyDictionary<int, string> materialTitleLookup)
    {
        if (chunkIds is null || chunkIds.Count == 0)
        {
            return [];
        }

        var citations = new List<RagCitation>();
        foreach (var id in chunkIds.Distinct())
        {
            if (evidenceLookup.TryGetValue(id, out var hit))
            {
                var excerpt = hit.TextContent.Length <= 220
                    ? hit.TextContent
                    : hit.TextContent[..220].TrimEnd() + "...";

                citations.Add(new RagCitation(
                    hit.ChunkId,
                    hit.MaterialId,
                    materialTitleLookup.GetValueOrDefault(hit.MaterialId, $"Material {hit.MaterialId}"),
                    hit.Category,
                    hit.LectureNumber,
                    hit.PageOrSlideNo,
                    hit.SectionTitle,
                    hit.Score,
                    excerpt));
            }
        }

        return citations;
    }

    private static (decimal? Score, string Summary) ComputeOverallSummary(
        SlidesAndOrderingResult? slides,
        IReadOnlyList<ExamReadinessResult> exams)
    {
        var scores = new List<decimal>();
        var parts = new List<string>();

        if (slides is not null)
        {
            scores.Add(slides.Score);
            parts.Add($"Slides & Ordering ({slides.Score:F1}/100): {slides.Summary}");
        }

        foreach (var exam in exams)
        {
            scores.Add(exam.Score);
            parts.Add($"Exam '{exam.ExamTitle}' up to Lecture {exam.UpToLectureNumber} ({exam.Score:F1}/100): {exam.Summary}");
        }

        decimal? avg = scores.Count > 0 ? Math.Round(scores.Average(), 2) : null;
        var summary = parts.Count > 0
            ? string.Join(" | ", parts)
            : "No matching course materials or exams were found to evaluate.";

        return (avg, summary);
    }

    private sealed record MaterialRecord(
        int MaterialId,
        string Category,
        string Title,
        int LectureNumber,
        IReadOnlyList<TopicOutlineItem> Outline);

    private sealed class LlmSlidesReport
    {
        public decimal Score { get; set; }
        public string? Summary { get; set; }
        public List<LlmTopicOrderFinding>? TopicOrderFindings { get; set; }
        public List<LlmGapFinding>? SlideGaps { get; set; }
        public List<LlmGapFinding>? AssignmentGaps { get; set; }
        public List<LlmIloCoverage>? IloCoverage { get; set; }
    }

    private sealed class LlmTopicOrderFinding
    {
        public int LectureNumber { get; set; }
        public string? MaterialTitle { get; set; }
        public string? IssueType { get; set; }
        public string? Severity { get; set; }
        public string? Description { get; set; }
        public string? Recommendation { get; set; }
        public List<long>? CitedChunkIds { get; set; }
    }

    private sealed class LlmGapFinding
    {
        public string? Area { get; set; }
        public string? Severity { get; set; }
        public string? Description { get; set; }
        public string? Recommendation { get; set; }
        public List<long>? CitedChunkIds { get; set; }
    }

    private sealed class LlmIloCoverage
    {
        public string? IloCode { get; set; }
        public string? Statement { get; set; }
        public string? CoverageStatus { get; set; }
        public string? EvidenceSummary { get; set; }
        public List<long>? CitedChunkIds { get; set; }
    }

    private sealed class LlmExamReport
    {
        public decimal Score { get; set; }
        public string? Summary { get; set; }
        public List<LlmExamQuestionFinding>? QuestionFindings { get; set; }
    }

    private sealed class LlmExamQuestionFinding
    {
        public int QuestionNumber { get; set; }
        public string? QuestionSummary { get; set; }
        public string? Status { get; set; }
        public string? Explanation { get; set; }
        public string? SuggestedAction { get; set; }
        public List<long>? CitedChunkIds { get; set; }
    }
}
