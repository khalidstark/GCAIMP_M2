using System.Data;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Gcaimp.Api.Data;
using Gcaimp.Api.Rag.Clients;
using Gcaimp.Api.Rag.Ingestion;
using Gcaimp.Api.Rag.Models;
using Gcaimp.Api.Rag.VectorStore;
using Microsoft.AspNetCore.Hosting;
using Microsoft.Extensions.Logging;
using Microsoft.Data.SqlClient;

namespace Gcaimp.Api.Rag.Evaluation;

public sealed class CurriculumRagEvaluator(
    ISqlExecutor sqlExecutor,
    IVectorIndexService vectorIndex,
    IEmbeddingClient embeddingClient,
    ILlmClient llmClient,
    TextChunker chunker,
    DocumentTextExtractor documentTextExtractor,
    IWebHostEnvironment environment,
    ILogger<CurriculumRagEvaluator> logger)
{
    private const int MaxFacetQueriesPerExam = 40;
    private const int MaxEvidenceChunksPerExam = 64;
    private const int DeliveredCandidatesPerQuery = 3;
    private const int TextbookCandidatesPerQuery = 2;
    private const int PastExamCandidatesPerQuery = 3;
    private const int PastExamContextChunksPerQuestion = 2;
    private const int MaxPastExamContextChunksPerExam = 24;
    private const int ReciprocalRankFusionConstant = 60;
    private const int LexicalConceptHitsLimit = 6;
    private const float LowSimilarityNoiseFloor = 0.40f;
    private const float PastExamNearExactDenseFloor = 0.85f;
    private const float PastExamStrongDenseFloor = 0.78f;
    private const float PastExamMultiConceptDenseFloor = 0.65f;
    private const string DeliveredEvidenceSource = "Delivered";
    private const string TextbookEvidenceSource = "Textbook";
    private const string PreviouslyAssessedEvidenceSource = "PreviouslyAssessed";

    private static readonly Regex PastExamHeaderPrefixRegex = new(
        @"^.{0,140}?Page\s*\d{1,3}[\s:\-\.]*",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private static readonly Regex PastExamSolutionPrefixRegex = new(
        @"^(?:Solution|Answer|Grading)\s*(?:Exercise|Question|Problem|\d|\:|$)",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private static readonly Regex PastExamCodeFragmentPrefixRegex = new(
        @"^(?:\}|else\b|if\s*\(|while\s*\(|for\s*\(|return\b|public\s+(?:class|static|void|int|boolean|String)\b|static\s+class\b|private\s+|int\s+|void\s+)",
        RegexOptions.Compiled);

    private static readonly Regex PastExamQuestionCueRegex = new(
        @"(?:exercise|question|problem|write|design|implement|suppose|given|consider|explain|find|calculate|trace|create|define|show|analyze|compare|\?)",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private static readonly Regex ScheduleItemRegex = new(
        @"(?:week|lecture|lec)\s*\d{1,2}",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private static readonly Regex NonAlphanumericRegex = new(
        @"[^a-z0-9]+",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private static readonly HashSet<string> GenericQueryStopWords = new(StringComparer.OrdinalIgnoreCase)
    {
        "the", "and", "for", "with", "that", "this", "from", "into", "your", "their", "which", "what",
        "when", "where", "how", "why", "are", "was", "were", "have", "has", "had", "not", "can", "will",
        "must", "only", "all", "any", "each", "both", "such", "than", "then", "use", "using", "used",
        "write", "explain", "describe", "implement", "create", "find", "given", "show", "determine",
        "method", "function", "class", "code", "java", "program", "algorithm", "algorithms", "data",
        "structure", "structures", "complexity", "time", "space", "question", "exercise", "problem",
        "part", "marks", "following", "below", "above", "suppose", "consider", "example"
    };

    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web)
    {
        PropertyNameCaseInsensitive = true
    };

    private sealed record ExamRetrievalQuery(
        int QuestionNumber,
        string? PartId,
        string SearchText,
        IReadOnlyList<ExtractedImage> Images);

    private sealed record ExamSearchCandidate(
        int QuestionNumber,
        string? PartId,
        int QueryIndex,
        string Source,
        int Rank,
        VectorSearchHit Hit,
        bool IsLexical = false);

    private sealed record FacetEvidenceKey(string PartId, string Source);

    private sealed record FusedExamEvidence(
        VectorSearchHit Hit,
        double RrfScore,
        IReadOnlySet<FacetEvidenceKey> FacetSources,
        float BestDenseScore);

    private sealed record RequiredFacetEvidence(
        FacetEvidenceKey Key,
        FusedExamEvidence Evidence);

    private sealed class ExamQuestionEvidencePlan(int questionNumber, int evidenceLimit)
    {
        public int QuestionNumber { get; } = questionNumber;
        public int EvidenceLimit { get; } = evidenceLimit;
        public List<RequiredFacetEvidence> RequiredEvidence { get; } = [];
        public List<FusedExamEvidence> RankedCandidates { get; } = [];
        public List<FusedExamEvidence> SelectedEvidence { get; } = [];
        public HashSet<long> SelectedChunkIds { get; } = [];
    }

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
        var selectedMaterialIds = request.MaterialIds?.Distinct().ToArray();
        if (selectedMaterialIds is { Length: 0 })
        {
            throw new ArgumentException("Select at least one course material for evaluation.", nameof(request));
        }

        var materials = await LoadMaterialsAsync(trimmedCourse, cancellationToken);
        if (request.ExamMaterialId is int examMaterialId &&
            !materials.Any(material =>
                material.MaterialId == examMaterialId &&
                string.Equals(material.Category, MaterialCategories.Exam, StringComparison.OrdinalIgnoreCase)))
        {
            throw new ArgumentException(
                $"Exam material '{examMaterialId}' does not belong to course '{trimmedCourse}'.",
                nameof(request));
        }

        if (selectedMaterialIds is not null)
        {
            var availableMaterialIds = materials
                .Where(material => !string.Equals(
                    material.Category,
                    MaterialCategories.Exam,
                    StringComparison.OrdinalIgnoreCase))
                .Select(material => material.MaterialId)
                .ToHashSet();
            var invalidMaterialIds = selectedMaterialIds.Where(id => !availableMaterialIds.Contains(id)).ToArray();
            if (invalidMaterialIds.Length > 0)
            {
                throw new ArgumentException(
                    $"Selected materials must belong to course '{trimmedCourse}' and cannot be exams. Invalid IDs: {string.Join(", ", invalidMaterialIds)}.",
                    nameof(request));
            }

            var selectedMaterialIdSet = selectedMaterialIds.ToHashSet();
            materials = materials
                .Where(material =>
                    string.Equals(material.Category, MaterialCategories.Exam, StringComparison.OrdinalIgnoreCase) ||
                    selectedMaterialIdSet.Contains(material.MaterialId))
                .ToList();
        }

        var materialTitleLookup = materials.ToDictionary(m => m.MaterialId, m => m.Title);

        SlidesAndOrderingResult? slidesResult = null;
        var examResults = new List<ExamReadinessResult>();

        if (canonicalType is EvaluationTypes.SlidesAndOrdering or EvaluationTypes.FullCourse)
        {
            slidesResult = await EvaluateSlidesAndOrderingAsync(
                trimmedCourse,
                courseTitle,
                materials,
                materialTitleLookup,
                selectedMaterialIds,
                cancellationToken);
        }

        if (canonicalType is EvaluationTypes.ExamReadiness or EvaluationTypes.FullCourse)
        {
            var exams = materials
                .Where(m => string.Equals(m.Category, MaterialCategories.Exam, StringComparison.OrdinalIgnoreCase))
                .Where(m => request.ExamMaterialId is null || m.MaterialId == request.ExamMaterialId.Value)
                .ToList();
            var availableLectureCutoff = materials
                .Where(m =>
                    string.Equals(m.Category, MaterialCategories.Slide, StringComparison.OrdinalIgnoreCase) ||
                    string.Equals(m.Category, MaterialCategories.Assignment, StringComparison.OrdinalIgnoreCase))
                .Select(m => m.LectureNumber)
                .DefaultIfEmpty(0)
                .Max();
            var hasPastExamMaterials = materials.Any(m =>
                string.Equals(m.Category, MaterialCategories.PastExam, StringComparison.OrdinalIgnoreCase));

            foreach (var exam in exams)
            {
                var lectureCutoff = exam.LectureNumber > 0
                    ? (exam.LectureNumber > 50 && availableLectureCutoff > 0
                        ? availableLectureCutoff
                        : exam.LectureNumber)
                    : availableLectureCutoff;
                var deliveredMaterials = materials
                    .Where(m =>
                        (string.Equals(m.Category, MaterialCategories.Slide, StringComparison.OrdinalIgnoreCase) ||
                         string.Equals(m.Category, MaterialCategories.Assignment, StringComparison.OrdinalIgnoreCase)) &&
                        m.LectureNumber <= lectureCutoff)
                    .OrderBy(m => m.LectureNumber)
                    .ThenBy(m => m.MaterialId)
                    .ToList();
                var examResult = await EvaluateSingleExamAsync(
                    trimmedCourse,
                    exam,
                    lectureCutoff,
                    deliveredMaterials,
                    materialTitleLookup,
                    selectedMaterialIds,
                    hasPastExamMaterials,
                    cancellationToken);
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
        IReadOnlyList<int>? selectedMaterialIds,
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

        var queryVectors = await embeddingClient.EmbedQueriesAsync(
            queryTexts.Select(text => new EmbeddingInput(text)).ToList(),
            cancellationToken);
        var retrievedByChunkId = new Dictionary<long, VectorSearchHit>();

        foreach (var vector in queryVectors)
        {
            var hits = await vectorIndex.SearchAsync(
                courseCode,
                vector,
                [MaterialCategories.Textbook, MaterialCategories.Assignment, MaterialCategories.Slide],
                maxLectureNumber: null,
                limit: 5,
                cancellationToken: cancellationToken,
                materialIds: selectedMaterialIds);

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
            You are a strict senior university curriculum auditor reviewing lecture slides, topic ordering, practice assignments, and ILO alignment.
            Evaluate strictly using ONLY the provided course materials, defined ILOs, and retrieved evidence chunks (closed-world assumption).
            CRITICAL RULES:
            - Never invent, assume, or synthesize ILOs. If the prompt says "(No ILOs defined in dbo.ILO for this course.)", you MUST return "iloCoverage": [].
            - Check whether topics listed in an early lecture's syllabus or tentative schedule (e.g., Week 8-13 topics) actually have corresponding uploaded lecture slides and practice assignments. If scheduled topics are missing from the uploaded slides or assignments, report each missing topic area as a High-severity finding in slideGaps and/or assignmentGaps.
            - Flag misclassified or out-of-order materials (e.g., assignments uploaded under Slide category, missing practice assignments for covered lecture topics, or prerequisite violations).
            - Cite ONLY chunkIds that genuinely support the finding; never cite unrelated chunks or empty/page-number stubs.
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

        var topicOrderFindings = (raw.TopicOrderFindings ?? []).Select(f => new TopicOrderFinding(
            f.LectureNumber,
            f.MaterialTitle ?? string.Empty,
            NormalizeIssueType(f.IssueType),
            NormalizeSeverity(f.Severity),
            f.Description ?? string.Empty,
            f.Recommendation ?? string.Empty,
            ResolveCitations(f.CitedChunkIds, evidenceLookup, materialTitleLookup))).ToList();

        var slideGaps = (raw.SlideGaps ?? []).Select(g => new GapFinding(
            g.Area ?? string.Empty,
            NormalizeSeverity(g.Severity),
            g.Description ?? string.Empty,
            g.Recommendation ?? string.Empty,
            ResolveCitations(g.CitedChunkIds, evidenceLookup, materialTitleLookup))).ToList();

        var assignmentGaps = (raw.AssignmentGaps ?? []).Select(g => new GapFinding(
            g.Area ?? string.Empty,
            NormalizeSeverity(g.Severity),
            g.Description ?? string.Empty,
            g.Recommendation ?? string.Empty,
            ResolveCitations(g.CitedChunkIds, evidenceLookup, materialTitleLookup))).ToList();

        var verifiedIloCoverage = VerifyIloCoverage(ilos, raw.IloCoverage, evidenceLookup, materialTitleLookup);
        var rubricCeiling = ComputeSlidesAndOrderingCeiling(topicOrderFindings, slideGaps, assignmentGaps, verifiedIloCoverage);
        var calibratedScore = Math.Clamp(Math.Min(raw.Score, rubricCeiling), 0m, 100m);

        return new SlidesAndOrderingResult(
            calibratedScore,
            raw.Summary ?? string.Empty,
            topicOrderFindings,
            slideGaps,
            assignmentGaps,
            verifiedIloCoverage);
    }

    private async Task<ExamReadinessResult> EvaluateSingleExamAsync(
        string courseCode,
        MaterialRecord exam,
        int lectureCutoff,
        IReadOnlyList<MaterialRecord> deliveredMaterials,
        IReadOnlyDictionary<int, string> materialTitleLookup,
        IReadOnlyList<int>? selectedMaterialIds,
        bool hasPastExamMaterials,
        CancellationToken cancellationToken)
    {
        var examChunkRows = await sqlExecutor.QueryAsync(
            """
            SELECT TextContent, PageOrSlideNo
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
                lectureCutoff,
                0m,
                "No exam questions could be parsed from the uploaded exam.",
                []);
        }

        var questionImages = await LoadExamQuestionImagesAsync(
            exam,
            questions.Select(question => question.QuestionNumber).ToList(),
            cancellationToken);
        var questionInputs = questions
            .Select(question => new ExamQuestionInput(question.QuestionNumber, question.QuestionText))
            .ToList();
        var facetPlan = await new ExamQuestionFacetPlanner(llmClient).PlanAsync(questionInputs, cancellationToken);
        var questionPlanList = facetPlan.Questions!;
        var questionPlans = questionPlanList.ToDictionary(plan => plan.QuestionNumber);
        var questionTexts = questionInputs.ToDictionary(question => question.QuestionNumber, question => question.QuestionText);
        var allFacets = questionPlanList
            .SelectMany(plan => plan.Facets!.Select(facet => (plan.QuestionNumber, Facet: facet)))
            .ToList();
        var searchedFacets = allFacets.Take(MaxFacetQueriesPerExam).ToList();
        var uncoveredParts = allFacets
            .Skip(MaxFacetQueriesPerExam)
            .Select(item => new UncoveredExamPart(
                item.QuestionNumber,
                item.Facet.PartId!,
                $"Facet search limit of {MaxFacetQueriesPerExam} per exam was reached."))
            .ToList();
        var searchedFacetsByQuestion = searchedFacets
            .GroupBy(item => item.QuestionNumber)
            .ToDictionary(group => group.Key, group => group.Select(item => item.Facet).ToList());

        var retrievalQueries = new List<ExamRetrievalQuery>(questions.Count + searchedFacets.Count);
        foreach (var question in questionInputs)
        {
            var plan = questionPlans[question.QuestionNumber];
            var questionImagesForQuery = CollectQuestionImages(
                question.QuestionNumber,
                plan.DependsOnQuestionNumbers!,
                questionImages);
            retrievalQueries.Add(new ExamRetrievalQuery(
                question.QuestionNumber,
                null,
                BuildQueryWithDependencies(question.QuestionText, plan.DependsOnQuestionNumbers!, questionTexts),
                questionImagesForQuery));

            if (searchedFacetsByQuestion.TryGetValue(question.QuestionNumber, out var facets))
            {
                foreach (var facet in facets)
                {
                    retrievalQueries.Add(new ExamRetrievalQuery(
                        question.QuestionNumber,
                        facet.PartId,
                        BuildQueryWithDependencies(facet.SearchQuery!, plan.DependsOnQuestionNumbers!, questionTexts),
                        questionImagesForQuery));
                }
            }
        }

        var queryVectors = await embeddingClient.EmbedQueriesAsync(
            retrievalQueries.Select(query => new EmbeddingInput(query.SearchText, Images: query.Images)).ToList(),
            cancellationToken);
        if (queryVectors.Count != retrievalQueries.Count)
        {
            throw new InvalidOperationException(
                $"Embedding client returned {queryVectors.Count} vectors for {retrievalQueries.Count} exam retrieval queries.");
        }

        var searchCandidates = new List<ExamSearchCandidate>();
        var pastExamCandidates = new List<ExamSearchCandidate>();
        for (var queryIndex = 0; queryIndex < retrievalQueries.Count; queryIndex++)
        {
            var query = retrievalQueries[queryIndex];
            var deliveredHits = await vectorIndex.SearchAsync(
                courseCode,
                queryVectors[queryIndex],
                [MaterialCategories.Slide, MaterialCategories.Assignment],
                maxLectureNumber: lectureCutoff,
                limit: DeliveredCandidatesPerQuery,
                cancellationToken: cancellationToken,
                materialIds: selectedMaterialIds);
            AddSearchCandidates(
                searchCandidates,
                query,
                queryIndex,
                DeliveredEvidenceSource,
                deliveredHits);

            var textbookHits = await vectorIndex.SearchAsync(
                courseCode,
                queryVectors[queryIndex],
                [MaterialCategories.Textbook],
                maxLectureNumber: null,
                limit: TextbookCandidatesPerQuery,
                cancellationToken: cancellationToken,
                materialIds: selectedMaterialIds);
            AddSearchCandidates(
                searchCandidates,
                query,
                queryIndex,
                TextbookEvidenceSource,
                textbookHits);

            if (hasPastExamMaterials)
            {
                var pastExamHits = await vectorIndex.SearchAsync(
                    courseCode,
                    queryVectors[queryIndex],
                    [MaterialCategories.PastExam],
                    maxLectureNumber: null,
                    limit: PastExamCandidatesPerQuery,
                    cancellationToken: cancellationToken,
                    materialIds: selectedMaterialIds);
                AddSearchCandidates(
                    pastExamCandidates,
                    query,
                    queryIndex,
                    PreviouslyAssessedEvidenceSource,
                    pastExamHits);
            }
        }

        var lexicalQueryIndex = retrievalQueries.Count;
        foreach (var (questionNumber, facet) in searchedFacets)
        {
            var conceptTerms = ExtractDistinctiveConceptTerms(facet);
            if (conceptTerms.Count == 0)
            {
                continue;
            }

            var lexicalQuery = new ExamRetrievalQuery(questionNumber, facet.PartId, facet.SearchQuery ?? string.Empty, []);
            var deliveredLexicalHits = await SearchLexicalConceptHitsAsync(
                courseCode,
                conceptTerms,
                [MaterialCategories.Slide, MaterialCategories.Assignment],
                lectureCutoff,
                selectedMaterialIds,
                LexicalConceptHitsLimit,
                cancellationToken);
            if (deliveredLexicalHits.Count > 0)
            {
                AddSearchCandidates(
                    searchCandidates,
                    lexicalQuery,
                    lexicalQueryIndex++,
                    DeliveredEvidenceSource,
                    deliveredLexicalHits,
                    isLexical: true);
            }

            var textbookLexicalHits = await SearchLexicalConceptHitsAsync(
                courseCode,
                conceptTerms,
                [MaterialCategories.Textbook],
                maxLectureNumber: null,
                selectedMaterialIds,
                limit: 3,
                cancellationToken);
            if (textbookLexicalHits.Count > 0)
            {
                AddSearchCandidates(
                    searchCandidates,
                    lexicalQuery,
                    lexicalQueryIndex++,
                    TextbookEvidenceSource,
                    textbookLexicalHits,
                    isLexical: true);
            }

            if (hasPastExamMaterials)
            {
                var pastExamLexicalHits = await SearchLexicalConceptHitsAsync(
                    courseCode,
                    conceptTerms,
                    [MaterialCategories.PastExam],
                    maxLectureNumber: null,
                    selectedMaterialIds,
                    limit: 3,
                    cancellationToken);
                if (pastExamLexicalHits.Count > 0)
                {
                    AddSearchCandidates(
                        pastExamCandidates,
                        lexicalQuery,
                        lexicalQueryIndex++,
                        PreviouslyAssessedEvidenceSource,
                        pastExamLexicalHits,
                        isLexical: true);
                }
            }
        }

        var rankedPastExamByQuestion = questions.ToDictionary(
            question => question.QuestionNumber,
            question =>
            {
                var facetsForQuestion = searchedFacetsByQuestion.GetValueOrDefault(question.QuestionNumber) ?? [];
                var questionTerms = CollectPastExamRelevanceTerms(facetsForQuestion, question.QuestionText);
                return FuseSearchCandidates(pastExamCandidates
                        .Where(candidate => candidate.QuestionNumber == question.QuestionNumber)
                        .ToList())
                    .Where(item => !IsNonQuestionPastExamChunk(item.Hit))
                    .Where(item => PassesPastExamRelevanceGate(item, questionTerms))
                    .Select(item => item.BestDenseScore > 0f
                        ? item with { Hit = item.Hit with { Score = item.BestDenseScore } }
                        : item)
                    .OrderByDescending(item => item.RrfScore)
                    .ThenByDescending(item => item.BestDenseScore)
                    .ThenBy(item => item.Hit.ChunkId)
                    .ToList();
            });
        var pastExamContextByQuestion = questions.ToDictionary(
            question => question.QuestionNumber,
            _ => new List<FusedExamEvidence>());
        var pastExamContextCount = 0;
        for (var contextRank = 0;
             contextRank < PastExamContextChunksPerQuestion && pastExamContextCount < MaxPastExamContextChunksPerExam;
             contextRank++)
        {
            foreach (var question in questions)
            {
                var rankedContext = rankedPastExamByQuestion[question.QuestionNumber];
                if (contextRank >= rankedContext.Count)
                {
                    continue;
                }

                pastExamContextByQuestion[question.QuestionNumber].Add(rankedContext[contextRank]);
                pastExamContextCount++;
                if (pastExamContextCount >= MaxPastExamContextChunksPerExam)
                {
                    break;
                }
            }
        }

        var evidencePlans = new List<ExamQuestionEvidencePlan>(questions.Count);
        foreach (var question in questions)
        {
            var questionNumber = question.QuestionNumber;
            var searchedFacetsForQuestion = searchedFacetsByQuestion.GetValueOrDefault(questionNumber) ?? [];
            var evidenceLimit = Math.Max(12, searchedFacetsForQuestion.Count * 2);
            var evidencePlan = new ExamQuestionEvidencePlan(questionNumber, evidenceLimit);
            var questionCandidates = searchCandidates
                .Where(candidate => candidate.QuestionNumber == questionNumber)
                .ToList();
            var fusedEvidence = FuseSearchCandidates(questionCandidates);
            var fusedByChunkId = fusedEvidence.ToDictionary(item => item.Hit.ChunkId);

            foreach (var facet in searchedFacetsForQuestion)
            {
                foreach (var source in new[] { DeliveredEvidenceSource, TextbookEvidenceSource })
                {
                    var bestCandidate = questionCandidates
                        .Where(candidate =>
                            string.Equals(candidate.PartId, facet.PartId, StringComparison.OrdinalIgnoreCase) &&
                            string.Equals(candidate.Source, source, StringComparison.Ordinal))
                        .OrderBy(candidate => candidate.Rank)
                        .FirstOrDefault();
                    if (bestCandidate is not null)
                    {
                        var key = new FacetEvidenceKey(facet.PartId!, source);
                        evidencePlan.RequiredEvidence.Add(
                            new RequiredFacetEvidence(key, fusedByChunkId[bestCandidate.Hit.ChunkId]));
                    }
                }
            }

            var questionConcepts = CollectQuestionConceptTerms(searchedFacetsForQuestion);
            var rankedFiltered = fusedEvidence
                .Where(item =>
                    item.Hit.Score >= LowSimilarityNoiseFloor ||
                    FindMatchedConcepts(item.Hit, questionConcepts).Count > 0)
                .ToList();
            var rankedSource = rankedFiltered.Count > 0 ? rankedFiltered : fusedEvidence;

            evidencePlan.RankedCandidates.AddRange(
                rankedSource.OrderByDescending(item => item.RrfScore)
                    .ThenByDescending(item => item.Hit.Score)
                    .ThenBy(item => item.Hit.ChunkId));
            evidencePlans.Add(evidencePlan);
        }

        var evidenceCount = 0;
        var maxRequiredCount = evidencePlans.Count == 0 ? 0 : evidencePlans.Max(plan => plan.RequiredEvidence.Count);
        for (var reservationIndex = 0; reservationIndex < maxRequiredCount; reservationIndex++)
        {
            foreach (var plan in evidencePlans)
            {
                if (reservationIndex >= plan.RequiredEvidence.Count)
                {
                    continue;
                }

                var required = plan.RequiredEvidence[reservationIndex].Evidence;
                if (plan.SelectedChunkIds.Contains(required.Hit.ChunkId) ||
                    evidenceCount >= MaxEvidenceChunksPerExam)
                {
                    continue;
                }

                plan.SelectedChunkIds.Add(required.Hit.ChunkId);
                plan.SelectedEvidence.Add(required);
                evidenceCount++;
            }
        }

        foreach (var plan in evidencePlans)
        {
            foreach (var required in plan.RequiredEvidence)
            {
                if (!plan.SelectedChunkIds.Contains(required.Evidence.Hit.ChunkId))
                {
                    uncoveredParts.Add(new UncoveredExamPart(
                        plan.QuestionNumber,
                        required.Key.PartId,
                        $"Exam evidence limit of {MaxEvidenceChunksPerExam} prevented including {required.Key.Source.ToLowerInvariant()} evidence."));
                }
            }
        }

        var addedEvidence = true;
        while (evidenceCount < MaxEvidenceChunksPerExam && addedEvidence)
        {
            addedEvidence = false;
            foreach (var plan in evidencePlans)
            {
                if (plan.SelectedEvidence.Count >= plan.EvidenceLimit)
                {
                    continue;
                }

                var next = plan.RankedCandidates.FirstOrDefault(
                    candidate => !plan.SelectedChunkIds.Contains(candidate.Hit.ChunkId));
                if (next is null)
                {
                    continue;
                }

                plan.SelectedChunkIds.Add(next.Hit.ChunkId);
                plan.SelectedEvidence.Add(next);
                evidenceCount++;
                addedEvidence = true;
                if (evidenceCount >= MaxEvidenceChunksPerExam)
                {
                    break;
                }
            }
        }

        uncoveredParts = uncoveredParts
            .GroupBy(part => (part.QuestionNumber, part.PartId))
            .Select(group => new UncoveredExamPart(
                group.Key.QuestionNumber,
                group.Key.PartId,
                string.Join(" ", group.Select(part => part.Reason).Distinct(StringComparer.Ordinal))))
            .ToList();
        var allEvidenceLookup = evidencePlans
            .SelectMany(plan => plan.SelectedEvidence)
            .Select(item => item.Hit)
            .DistinctBy(hit => hit.ChunkId)
            .ToDictionary(hit => hit.ChunkId);

        var prompt = new StringBuilder();
        prompt.AppendLine($"Exam: {exam.Title} (MaterialID={exam.MaterialId})");
        prompt.AppendLine($"Lecture Cutoff: Covers ONLY up to Lecture {lectureCutoff} (slides/assignments with LectureNumber > {lectureCutoff} were NOT delivered before this exam).");
        prompt.AppendLine();
        prompt.AppendLine("=== DELIVERED MATERIALS AVAILABLE UP TO CUTOFF ===");
        if (deliveredMaterials.Count == 0)
        {
            prompt.AppendLine("(NO delivered Slide or Assignment materials exist up to this cutoff.)");
        }
        else
        {
            var maxDeliveredLecture = deliveredMaterials.Max(m => m.LectureNumber);
            foreach (var material in deliveredMaterials)
            {
                prompt.AppendLine($"- [{material.Category} | Lecture {material.LectureNumber} | MaterialID={material.MaterialId}] {material.Title}");
            }
            prompt.AppendLine($"Highest uploaded delivered lecture is Lecture {maxDeliveredLecture}; NO lectures beyond Lecture {maxDeliveredLecture} exist in the course materials.");
        }
        prompt.AppendLine();

        foreach (var question in questionInputs)
        {
            var questionNumber = question.QuestionNumber;
            var questionPlan = questionPlans[questionNumber];
            var searchedFacetIds = searchedFacetsByQuestion.GetValueOrDefault(questionNumber)?
                .Select(facet => facet.PartId!)
                .ToHashSet(StringComparer.OrdinalIgnoreCase) ?? [];
            var selectedEvidence = evidencePlans
                .Single(plan => plan.QuestionNumber == questionNumber)
                .SelectedEvidence;
            var questionConcepts = CollectQuestionConceptTerms(questionPlan.Facets!);

            prompt.AppendLine($"=== Question {questionNumber} ===");
            prompt.AppendLine(question.QuestionText);
            prompt.AppendLine(questionPlan.DependsOnQuestionNumbers is { Count: > 0 } dependencies
                ? $"Depends on earlier questions: {string.Join(", ", dependencies)}."
                : "No earlier-question dependency was identified.");
            prompt.AppendLine("Search facets:");
            foreach (var facet in questionPlan.Facets!)
            {
                var conceptsLabel = facet.RequiredConcepts is { Count: > 0 }
                    ? $" | Required concepts: {string.Join(", ", facet.RequiredConcepts)}"
                    : string.Empty;
                var searchStatus = searchedFacetIds.Contains(facet.PartId!)
                    ? $"{facet.SearchQuery}{conceptsLabel}"
                    : $"{facet.SearchQuery}{conceptsLabel} [NOT SEARCHED: exam facet-query budget exceeded]";
                prompt.AppendLine($"  [{facet.PartId}] {searchStatus}");
            }

            foreach (var part in uncoveredParts.Where(part => part.QuestionNumber == questionNumber))
            {
                prompt.AppendLine($"  [Coverage incomplete: {part.PartId}] {part.Reason}");
            }

            foreach (var facet in questionPlan.Facets!.Where(facet => searchedFacetIds.Contains(facet.PartId!)))
            {
                var hasDelivered = selectedEvidence.Any(item =>
                    item.FacetSources.Contains(new FacetEvidenceKey(facet.PartId!, DeliveredEvidenceSource)));
                var hasTextbook = selectedEvidence.Any(item =>
                    item.FacetSources.Contains(new FacetEvidenceKey(facet.PartId!, TextbookEvidenceSource)));
                if (!hasDelivered)
                {
                    prompt.AppendLine($"  No facet-specific delivered-material result was retrieved for part {facet.PartId}.");
                }

                if (!hasTextbook)
                {
                    prompt.AppendLine($"  No facet-specific textbook result was retrieved for part {facet.PartId}.");
                }
            }

            prompt.AppendLine("Unverified candidate excerpts (retrieved by similarity; MAY BE UNRELATED — inspect actual text before citing):");
            foreach (var evidence in selectedEvidence
                         .OrderBy(item => item.Hit.Category.Equals(MaterialCategories.Textbook, StringComparison.OrdinalIgnoreCase) ? 1 : 0)
                         .ThenByDescending(item => item.RrfScore))
            {
                var hit = evidence.Hit;
                var title = materialTitleLookup.GetValueOrDefault(hit.MaterialId, $"Material {hit.MaterialId}");
                var parts = evidence.FacetSources.Count == 0
                    ? "whole-question query"
                    : string.Join(", ", evidence.FacetSources.Select(source => source.PartId).Distinct(StringComparer.OrdinalIgnoreCase));
                var matchedConcepts = FindMatchedConcepts(hit, questionConcepts);
                var conceptLabel = matchedConcepts.Count > 0 ? string.Join(", ", matchedConcepts) : "none";
                var scheduleWarning = IsSyllabusOrScheduleOverview(hit)
                    ? " [WARNING: Syllabus/Schedule Overview — NOT instructional teaching]"
                    : string.Empty;
                prompt.AppendLine(
                    $"  [ChunkID={hit.ChunkId} | {hit.Category} | {title} | Lecture={hit.LectureNumber} | Page/Slide={hit.PageOrSlideNo?.ToString() ?? "?"} | CandidateFor={parts} | Similarity={hit.Score:F3} | ConceptMatches={conceptLabel}]{scheduleWarning} {hit.TextContent}");
            }

            prompt.AppendLine();
        }

        if (uncoveredParts.Count > 0)
        {
            prompt.AppendLine("OVERALL RETRIEVAL COVERAGE IS PARTIAL. Do not treat parts marked NOT SEARCHED or evidence omitted by a budget as proof that the curriculum lacks coverage.");
        }

        const string systemPrompt = """
            You are a strict closed-world academic auditor evaluating exam readiness and missing instructional pieces.
            CLOSED-WORLD RULES (mandatory):
            1. Judge EXCLUSIVELY from the provided DELIVERED Slide and Assignment candidate excerpts (Lectures <= cutoff). Never use outside/parametric knowledge and never assume a "standard" topic was taught if it is absent from the candidate excerpts.
            2. Never invent or reference lectures not listed in DELIVERED MATERIALS AVAILABLE UP TO CUTOFF.
            3. Syllabus/tentative schedule overview slides (e.g., "Week 10: Trees I", "Week 12: Hash tables") are NOT instructional teaching and CANNOT support Covered or PartiallyCovered.
            4. Reference Textbook excerpts cannot by themselves make a topic Covered; if a topic appears only in Textbook, mark it PartiallyCovered or MissingPiece.
            5. Do NOT equate superficially similar concepts:
               - Binary search on a sorted array is NOT a Binary Search Tree (BST).
               - A URL `Link` object stored in a Stack assignment is NOT a Singly or Doubly Linked List.
               - Arrays, Stacks, Queues, or Priority Queues are NOT Hash Tables (linear probing, quadratic probing, chaining, hash functions, load factor).
               - General Big-O or Java syntax does NOT cover a missing data structure.
            6. Candidate excerpts were returned by vector similarity and MAY BE COMPLETELY UNRELATED to the question. Inspect the actual text of every candidate before citing it. If no delivered excerpt explicitly teaches or practices a facet's required concepts, mark that facet MissingPiece, leave citedChunkIds as [], and set deliveredEvidenceQuote to "".
            7. Whenever you mark a facet Covered or DifficultyMismatch, cite the delivered Slide/Assignment ChunkID(s) that teach or practice its required concepts, and write a concise, properly spaced, plain-English supporting note in deliveredEvidenceQuote (1 sentence summarizing what the cited slide/assignment teaches—NEVER paste space-stripped PDF text like "Queueoperations-synopsisenqueue" or raw source code like "public boolean isEmpty(){...}"). Applied or paraphrased coverage counts as Covered when the underlying concepts are taught in the cited delivered chunks. Set deliveredEvidenceQuote to "" for MissingPiece.
            8. Keep explanation fields concise (1-2 plain-English sentences referencing specific lecture/assignment titles and slide/page numbers when available).
            9. If retrieval coverage is marked partial, do not treat unsearched or budget-omitted parts as lack of coverage.
            Return ONLY valid JSON matching this exact schema:
            {
              "score": 0-100,
              "summary": "overall exam readiness summary",
              "questionFindings": [
                {
                  "questionNumber": 1,
                  "questionSummary": "...",
                  "status": "Covered | PartiallyCovered | MissingPiece | DifficultyMismatch",
                  "explanation": "clear 1-2 sentence plain-English assessment",
                  "suggestedAction": "...",
                  "citedChunkIds": [123],
                  "facetFindings": [
                    {
                      "partId": "a",
                      "requiredConcepts": ["Binary Search Tree", "BST insertion"],
                      "status": "Covered | PartiallyCovered | MissingPiece | DifficultyMismatch",
                      "deliveredEvidenceQuote": "Plain-English 1-sentence note summarizing what the cited delivered material teaches, or empty string if missing.",
                      "explanation": "clear 1-2 sentence plain-English explanation",
                      "citedChunkIds": []
                    }
                  ]
                }
              ]
            }
            """;

        var raw = await llmClient.CompleteJsonAsync<LlmExamReport>(systemPrompt, prompt.ToString(), cancellationToken);

        var verifiedQuestions = (raw.QuestionFindings ?? [])
            .Select(q => VerifyAndBuildExamQuestionFinding(
                q,
                questionPlans.GetValueOrDefault(q.QuestionNumber),
                allEvidenceLookup,
                pastExamContextByQuestion
                    .GetValueOrDefault(q.QuestionNumber, [])
                    .Select(item => item.Hit)
                    .ToList(),
                uncoveredParts.Any(part => part.QuestionNumber == q.QuestionNumber),
                materialTitleLookup))
            .ToList();

        var questionFindings = verifiedQuestions.Select(item => item.Finding).ToList();
        var deterministicScore = verifiedQuestions.Count > 0
            ? Math.Clamp(Math.Round(verifiedQuestions.Average(item => item.NumericScore), 1), 0m, 100m)
            : Math.Clamp(raw.Score, 0m, 100m);

        return new ExamReadinessResult(
            exam.MaterialId,
            exam.Title,
            lectureCutoff,
            deterministicScore,
            raw.Summary ?? string.Empty,
            questionFindings,
            uncoveredParts.Count > 0)
        {
            UncoveredParts = uncoveredParts
        };
    }

    private static string BuildQueryWithDependencies(
        string searchText,
        IReadOnlyList<int> dependencies,
        IReadOnlyDictionary<int, string> questionTexts)
    {
        if (dependencies.Count == 0)
        {
            return searchText;
        }

        var context = string.Join(
            Environment.NewLine,
            dependencies.Select(number => $"Question {number}: {questionTexts[number]}"));
        return $"Referenced earlier-question context:{Environment.NewLine}{context}{Environment.NewLine}Current search request:{Environment.NewLine}{searchText}";
    }

    private async Task<IReadOnlyDictionary<int, IReadOnlyList<ExtractedImage>>> LoadExamQuestionImagesAsync(
        MaterialRecord exam,
        IReadOnlyList<int> parsedQuestionNumbers,
        CancellationToken cancellationToken)
    {
        if (!embeddingClient.SupportsMultimodal || string.IsNullOrWhiteSpace(exam.FilePath))
        {
            return new Dictionary<int, IReadOnlyList<ExtractedImage>>();
        }

        var fullPath = ResolveMaterialFilePath(exam.FilePath);
        if (!File.Exists(fullPath))
        {
            logger.LogWarning(
                "Exam material {MaterialId} has no accessible source file; image query embeddings will be skipped.",
                exam.MaterialId);
            return new Dictionary<int, IReadOnlyList<ExtractedImage>>();
        }

        await using var stream = File.OpenRead(fullPath);
        var segments = await documentTextExtractor.ExtractAsync(
            stream,
            Path.GetFileName(fullPath),
            cancellationToken);

        var imagesByQuestion = new Dictionary<int, List<ExtractedImage>>();
        foreach (var segment in segments)
        {
            if (segment.Images.Count == 0)
            {
                continue;
            }

            foreach (var questionNumber in chunker.FindQuestionNumbers(segment.Text))
            {
                if (!imagesByQuestion.TryGetValue(questionNumber, out var images))
                {
                    images = [];
                    imagesByQuestion.Add(questionNumber, images);
                }

                images.AddRange(segment.Images);
            }
        }

        if (imagesByQuestion.Count == 0 && parsedQuestionNumbers.Count == 1)
        {
            var allImages = segments
                .SelectMany(segment => segment.Images)
                .GroupBy(image => image.Label, StringComparer.Ordinal)
                .Select(group => group.First())
                .ToList();
            if (allImages.Count > 0)
            {
                imagesByQuestion[parsedQuestionNumbers[0]] = allImages;
            }
        }

        return imagesByQuestion.ToDictionary(
            pair => pair.Key,
            pair => (IReadOnlyList<ExtractedImage>)pair.Value
                .GroupBy(image => image.Label, StringComparer.Ordinal)
                .Select(group => group.First())
                .ToList());
    }

    private string ResolveMaterialFilePath(string relativePath)
    {
        var webRoot = environment.WebRootPath ?? Path.Combine(environment.ContentRootPath, "wwwroot");
        var rootPath = Path.GetFullPath(webRoot);
        var relativeFilePath = relativePath
            .TrimStart('/', '\\')
            .Replace('/', Path.DirectorySeparatorChar)
            .Replace('\\', Path.DirectorySeparatorChar);
        var fullPath = Path.GetFullPath(Path.Combine(rootPath, relativeFilePath));
        var rootPrefix = rootPath.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar)
            + Path.DirectorySeparatorChar;
        var comparison = OperatingSystem.IsWindows()
            ? StringComparison.OrdinalIgnoreCase
            : StringComparison.Ordinal;

        if (!fullPath.StartsWith(rootPrefix, comparison))
        {
            throw new InvalidOperationException(
                $"Exam material {Path.GetFileName(relativePath)} resolves outside the web root.");
        }

        return fullPath;
    }

    private static IReadOnlyList<ExtractedImage> CollectQuestionImages(
        int questionNumber,
        IReadOnlyList<int> dependencies,
        IReadOnlyDictionary<int, IReadOnlyList<ExtractedImage>> imagesByQuestion)
    {
        var images = new Dictionary<string, ExtractedImage>(StringComparer.Ordinal);
        foreach (var referencedQuestion in dependencies.Prepend(questionNumber).Distinct())
        {
            if (!imagesByQuestion.TryGetValue(referencedQuestion, out var questionImages))
            {
                continue;
            }

            foreach (var image in questionImages)
            {
                images.TryAdd(image.Label, image);
            }
        }

        return images.Values.ToList();
    }

    private static void AddSearchCandidates(
        ICollection<ExamSearchCandidate> candidates,
        ExamRetrievalQuery query,
        int queryIndex,
        string source,
        IReadOnlyList<VectorSearchHit> hits,
        bool isLexical = false)
    {
        var rankedHits = hits
            .OrderByDescending(hit => hit.Score)
            .ThenBy(hit => hit.ChunkId)
            .ToList();
        for (var index = 0; index < rankedHits.Count; index++)
        {
            candidates.Add(new ExamSearchCandidate(
                query.QuestionNumber,
                query.PartId,
                queryIndex,
                source,
                index + 1,
                rankedHits[index],
                isLexical));
        }
    }

    private static IReadOnlyList<FusedExamEvidence> FuseSearchCandidates(
        IReadOnlyList<ExamSearchCandidate> candidates) =>
        candidates
            .GroupBy(candidate => candidate.Hit.ChunkId)
            .Select(group =>
            {
                var rrfScore = group
                    .GroupBy(candidate => (candidate.QueryIndex, candidate.Source))
                    .Sum(list => 1d / (ReciprocalRankFusionConstant + list.Min(candidate => candidate.Rank)));
                var facetSources = group
                    .Where(candidate => candidate.PartId is not null)
                    .Select(candidate => new FacetEvidenceKey(candidate.PartId!, candidate.Source))
                    .ToHashSet();
                var bestHit = group
                    .OrderByDescending(candidate => candidate.IsLexical ? 0 : 1)
                    .ThenByDescending(candidate => candidate.Hit.Score)
                    .ThenBy(candidate => candidate.Hit.ChunkId)
                    .First()
                    .Hit;
                var bestDenseScore = group
                    .Where(candidate => !candidate.IsLexical)
                    .Select(candidate => candidate.Hit.Score)
                    .DefaultIfEmpty(0f)
                    .Max();

                return new FusedExamEvidence(bestHit, rrfScore, facetSources, bestDenseScore);
            })
            .ToList();

    private async Task<IReadOnlyList<MaterialRecord>> LoadMaterialsAsync(
        string courseCode,
        CancellationToken cancellationToken)
    {
        var rows = await sqlExecutor.QueryAsync(
            """
            SELECT MaterialID, Category, Title, LectureNumber, FilePath, ExtractedOutlineJson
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
                row["FilePath"] as string,
                outline);
        }).ToList();
    }

    private async Task<IReadOnlyList<VectorSearchHit>> SearchLexicalConceptHitsAsync(
        string courseCode,
        IReadOnlyList<string> conceptTerms,
        IReadOnlyCollection<string> categories,
        int? maxLectureNumber,
        IReadOnlyList<int>? selectedMaterialIds,
        int limit,
        CancellationToken cancellationToken)
    {
        if (conceptTerms.Count == 0 || categories.Count == 0 || selectedMaterialIds is { Count: 0 })
        {
            return [];
        }

        var distinctTerms = conceptTerms
            .Where(term => !string.IsNullOrWhiteSpace(term))
            .Select(term => term.Trim())
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .Take(10)
            .ToList();
        if (distinctTerms.Count == 0)
        {
            return [];
        }

        var categoryList = categories.Distinct(StringComparer.OrdinalIgnoreCase).ToList();
        var categoryParams = categoryList.Select((_, i) => $"@LexCat{i}").ToList();
        var conditions = new List<string>
        {
            "m.CourseCode = @CourseCode",
            $"m.Category IN ({string.Join(", ", categoryParams)})",
            "LEN(c.TextContent) >= 15"
        };
        var parameters = new List<SqlParameter>
        {
            new("@CourseCode", SqlDbType.VarChar, 20) { Value = courseCode }
        };
        parameters.AddRange(categoryList.Select((cat, i) =>
            new SqlParameter($"@LexCat{i}", SqlDbType.VarChar, 30) { Value = cat }));

        if (maxLectureNumber.HasValue)
        {
            conditions.Add("m.LectureNumber <= @LexMaxLecture");
            parameters.Add(new SqlParameter("@LexMaxLecture", SqlDbType.Int) { Value = maxLectureNumber.Value });
        }

        if (selectedMaterialIds is { Count: > 0 })
        {
            var matParams = selectedMaterialIds.Select((_, i) => $"@LexMat{i}").ToList();
            conditions.Add($"m.MaterialID IN ({string.Join(", ", matParams)})");
            parameters.AddRange(selectedMaterialIds.Select((id, i) =>
                new SqlParameter($"@LexMat{i}", SqlDbType.Int) { Value = id }));
        }

        var termPredicates = new List<string>(distinctTerms.Count);
        for (var i = 0; i < distinctTerms.Count; i++)
        {
            var lowered = distinctTerms[i].ToLowerInvariant();
            var compacted = CompactAlnum(lowered);
            if (compacted.Length >= 3)
            {
                termPredicates.Add(
                    $"(LOWER(c.TextContent) LIKE @LexTerm{i} OR REPLACE(LOWER(c.TextContent), ' ', '') LIKE @LexComp{i})");
                parameters.Add(new SqlParameter($"@LexTerm{i}", SqlDbType.NVarChar, 200) { Value = $"%{lowered}%" });
                parameters.Add(new SqlParameter($"@LexComp{i}", SqlDbType.NVarChar, 200) { Value = $"%{compacted}%" });
            }
            else
            {
                termPredicates.Add($"LOWER(c.TextContent) LIKE @LexTerm{i}");
                parameters.Add(new SqlParameter($"@LexTerm{i}", SqlDbType.NVarChar, 200) { Value = $"%{lowered}%" });
            }
        }

        conditions.Add($"({string.Join(" OR ", termPredicates)})");

        var sql = $"""
            SELECT TOP ({Math.Max(limit * 3, 18)})
                   c.ChunkID, c.MaterialID, m.CourseCode, m.Category, m.LectureNumber,
                   c.PageOrSlideNo, c.SectionTitle, c.TextContent
            FROM [dbo].[Material_Chunk] AS c
            INNER JOIN [dbo].[Course_Material] AS m ON m.MaterialID = c.MaterialID
            WHERE {string.Join(" AND ", conditions)}
            """;

        var rows = await sqlExecutor.QueryAsync(sql, parameters, CommandType.Text, cancellationToken);
        if (rows.Count == 0 || !rows[0].ContainsKey("ChunkID"))
        {
            return [];
        }

        var scoredHits = new List<VectorSearchHit>(rows.Count);
        foreach (var row in rows)
        {
            var hit = new VectorSearchHit(
                Convert.ToInt64(row["ChunkID"]),
                Convert.ToInt32(row["MaterialID"]),
                Convert.ToString(row["CourseCode"]) ?? string.Empty,
                Convert.ToString(row["Category"]) ?? string.Empty,
                Convert.ToInt32(row["LectureNumber"]),
                row["PageOrSlideNo"] is null ? null : Convert.ToInt32(row["PageOrSlideNo"]),
                row["SectionTitle"] as string,
                0f,
                Convert.ToString(row["TextContent"]) ?? string.Empty);

            if (IsSyllabusOrScheduleOverview(hit))
            {
                continue;
            }

            if (string.Equals(hit.Category, MaterialCategories.PastExam, StringComparison.OrdinalIgnoreCase) &&
                IsNonQuestionPastExamChunk(hit))
            {
                continue;
            }

            var matchCount = FindMatchedConcepts(hit, distinctTerms).Count;
            if (matchCount == 0)
            {
                continue;
            }

            var lexicalScore = Math.Min(0.95f, 0.55f + 0.10f * matchCount);
            scoredHits.Add(hit with { Score = lexicalScore });
        }

        return scoredHits
            .OrderByDescending(hit => hit.Score)
            .ThenBy(hit => hit.ChunkId)
            .Take(limit)
            .ToList();
    }

    private static IReadOnlyList<string> ExtractDistinctiveConceptTerms(ExamQuestionFacet facet)
    {
        if (facet.RequiredConcepts is { Count: > 0 })
        {
            return facet.RequiredConcepts
                .Where(concept => !string.IsNullOrWhiteSpace(concept))
                .Select(concept => concept.Trim())
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .ToList();
        }

        if (string.IsNullOrWhiteSpace(facet.SearchQuery))
        {
            return [];
        }

        return NonAlphanumericRegex
            .Split(facet.SearchQuery)
            .Where(token => token.Length >= 4 && !GenericQueryStopWords.Contains(token) && !int.TryParse(token, out _))
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .Take(6)
            .ToList();
    }

    private static IReadOnlyList<string> CollectQuestionConceptTerms(IReadOnlyList<ExamQuestionFacet> facets) =>
        facets
            .SelectMany(ExtractDistinctiveConceptTerms)
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .ToList();

    private static IReadOnlyList<string> FindMatchedConcepts(
        VectorSearchHit hit,
        IReadOnlyList<string> concepts)
    {
        if (concepts.Count == 0)
        {
            return [];
        }

        var combined = $"{hit.SectionTitle} {hit.TextContent}";
        var lowered = NormalizeForComparison(combined);
        var compacted = CompactAlnum(lowered);
        var matched = new List<string>();

        foreach (var concept in concepts)
        {
            var normalizedConcept = NormalizeForComparison(concept.Trim());
            if (normalizedConcept.Length < 2)
            {
                continue;
            }

            var compactConcept = CompactAlnum(normalizedConcept);
            if (lowered.Contains(normalizedConcept, StringComparison.Ordinal) ||
                (compactConcept.Length >= 3 && compacted.Contains(compactConcept, StringComparison.Ordinal)))
            {
                matched.Add(concept);
            }
        }

        return matched;
    }

    private static bool IsSyllabusOrScheduleOverview(VectorSearchHit hit)
    {
        var combined = $"{hit.SectionTitle} {hit.TextContent}";
        if (string.IsNullOrWhiteSpace(combined))
        {
            return false;
        }

        var compacted = CompactAlnum(combined);
        if (compacted.Contains("tentativeschedule", StringComparison.Ordinal) ||
            compacted.Contains("courseschedule", StringComparison.Ordinal) ||
            compacted.Contains("syllabustopics", StringComparison.Ordinal))
        {
            return true;
        }

        var scheduleHits = ScheduleItemRegex.Matches(combined)
            .Select(match => CompactAlnum(match.Value))
            .Distinct(StringComparer.Ordinal)
            .Count();
        return scheduleHits >= 4 && combined.Length <= 1200;
    }

    private static bool IsValidDeliveredInstructionalHit(VectorSearchHit hit) =>
        (string.Equals(hit.Category, MaterialCategories.Slide, StringComparison.OrdinalIgnoreCase) ||
         string.Equals(hit.Category, MaterialCategories.Assignment, StringComparison.OrdinalIgnoreCase)) &&
        !IsSyllabusOrScheduleOverview(hit);

    private static bool VerifyEvidenceQuote(
        string? quote,
        IReadOnlyList<VectorSearchHit> deliveredHits)
    {
        if (string.IsNullOrWhiteSpace(quote) || deliveredHits.Count == 0)
        {
            return false;
        }

        var compactQuote = CompactAlnum(quote);
        if (compactQuote.Length < 8)
        {
            return false;
        }

        var quoteTokens = NonAlphanumericRegex
            .Split(NormalizeForComparison(quote))
            .Where(token => token.Length >= 3)
            .Distinct(StringComparer.Ordinal)
            .ToList();

        foreach (var hit in deliveredHits)
        {
            var compactHit = CompactAlnum(hit.TextContent);
            if (compactHit.Contains(compactQuote, StringComparison.Ordinal))
            {
                return true;
            }

            if (quoteTokens.Count >= 2)
            {
                var hitLower = NormalizeForComparison(hit.TextContent);
                var matchedTokens = quoteTokens.Count(token =>
                    hitLower.Contains(token, StringComparison.Ordinal) ||
                    compactHit.Contains(token, StringComparison.Ordinal));
                if (matchedTokens * 10 >= quoteTokens.Count * 6)
                {
                    return true;
                }
            }
        }

        return false;
    }

    private static IReadOnlyList<string> CollectPastExamRelevanceTerms(
        IReadOnlyList<ExamQuestionFacet> facets,
        string questionText)
    {
        var facetTerms = CollectQuestionConceptTerms(facets);
        if (facetTerms.Count > 0)
        {
            return facetTerms;
        }

        return NonAlphanumericRegex
            .Split(questionText)
            .Where(token => token.Length >= 4 && !GenericQueryStopWords.Contains(token) && !int.TryParse(token, out _))
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .Take(6)
            .ToList();
    }

    private static bool IsNonQuestionPastExamChunk(VectorSearchHit hit)
    {
        if (string.IsNullOrWhiteSpace(hit.TextContent))
        {
            return true;
        }

        var trimmed = hit.TextContent.Trim();
        var compactAll = CompactAlnum(trimmed);
        if (compactAll.Length < 20)
        {
            return true;
        }

        var body = PastExamHeaderPrefixRegex.Replace(trimmed, string.Empty, 1).TrimStart();
        var compactBody = CompactAlnum(body);
        if (compactBody.Length < 15)
        {
            return true;
        }

        if (compactBody.Contains("scratchpaper", StringComparison.Ordinal) && body.Length < 140)
        {
            return true;
        }

        var hasQuestionCue = PastExamQuestionCueRegex.IsMatch(body);
        if ((compactAll.Contains("durationoftheexam", StringComparison.Ordinal) ||
             compactAll.Contains("nobooksorotheraids", StringComparison.Ordinal) ||
             compactAll.Contains("instructionsreadcarefully", StringComparison.Ordinal)) &&
            !hasQuestionCue)
        {
            return true;
        }

        if (PastExamSolutionPrefixRegex.IsMatch(body))
        {
            return true;
        }

        if (PastExamCodeFragmentPrefixRegex.IsMatch(body) && !hasQuestionCue)
        {
            return true;
        }

        return false;
    }

    private static bool PassesPastExamRelevanceGate(
        FusedExamEvidence evidence,
        IReadOnlyList<string> questionTerms)
    {
        var denseScore = evidence.BestDenseScore;
        if (denseScore >= PastExamNearExactDenseFloor)
        {
            return true;
        }

        var matchedCount = FindMatchedConcepts(evidence.Hit, questionTerms).Count;
        if (denseScore >= PastExamStrongDenseFloor && matchedCount >= 1)
        {
            return true;
        }

        return denseScore >= PastExamMultiConceptDenseFloor && matchedCount >= 2;
    }

    private static (ExamQuestionFinding Finding, decimal NumericScore) VerifyAndBuildExamQuestionFinding(
        LlmExamQuestionFinding rawQuestion,
        ExamQuestionFacetPlan? questionPlan,
        IReadOnlyDictionary<long, VectorSearchHit> questionEvidenceLookup,
        IReadOnlyList<VectorSearchHit> verifiedPastExamHits,
        bool hasUncoveredParts,
        IReadOnlyDictionary<int, string> materialTitleLookup)
    {
        var pastCitations = ResolveHitsToCitations(verifiedPastExamHits, materialTitleLookup);

        if (rawQuestion.FacetFindings is { Count: > 0 })
        {
            var plannedFacetsByPart = (questionPlan?.Facets ?? [])
                .Where(facet => !string.IsNullOrWhiteSpace(facet.PartId))
                .ToDictionary(facet => facet.PartId!, StringComparer.OrdinalIgnoreCase);

            var verifiedFacets = new List<ExamFacetFinding>(rawQuestion.FacetFindings.Count);
            var facetScores = new List<decimal>(rawQuestion.FacetFindings.Count);
            var collectedCitations = new Dictionary<long, RagCitation>();

            foreach (var rawFacet in rawQuestion.FacetFindings)
            {
                var partId = string.IsNullOrWhiteSpace(rawFacet.PartId) ? "main" : rawFacet.PartId.Trim();
                plannedFacetsByPart.TryGetValue(partId, out var plannedFacet);

                var requiredConcepts = (rawFacet.RequiredConcepts is { Count: > 0 }
                    ? rawFacet.RequiredConcepts
                    : plannedFacet?.RequiredConcepts ?? [])
                    .Where(c => !string.IsNullOrWhiteSpace(c))
                    .Select(c => c.Trim())
                    .Distinct(StringComparer.OrdinalIgnoreCase)
                    .ToList();

                var resolvedHits = (rawFacet.CitedChunkIds ?? [])
                    .Distinct()
                    .Where(questionEvidenceLookup.ContainsKey)
                    .Select(id => questionEvidenceLookup[id])
                    .ToList();

                var deliveredHits = resolvedHits.Where(IsValidDeliveredInstructionalHit).ToList();
                var textbookHits = resolvedHits
                    .Where(hit => string.Equals(hit.Category, MaterialCategories.Textbook, StringComparison.OrdinalIgnoreCase))
                    .ToList();

                var status = NormalizeExamStatus(rawFacet.Status);
                var explanation = (rawFacet.Explanation ?? string.Empty).Trim();
                var quoteVerified = VerifyEvidenceQuote(rawFacet.DeliveredEvidenceQuote, deliveredHits);
                var hasConceptMatch = deliveredHits.Any(hit =>
                    FindMatchedConcepts(hit, requiredConcepts).Count > 0);

                if ((status is "Covered" or "DifficultyMismatch") && deliveredHits.Count == 0)
                {
                    if (textbookHits.Count > 0)
                    {
                        status = "PartiallyCovered";
                        explanation = AppendAdjustmentNote(
                            explanation,
                            "Adjusted to PartiallyCovered: only reference textbook material was cited, not delivered slides or assignments.");
                    }
                    else
                    {
                        status = "MissingPiece";
                        explanation = "No verified delivered lecture or assignment excerpt was cited to prove coverage of these concepts.";
                    }
                }
                else if (status == "Covered" && !quoteVerified && !hasConceptMatch)
                {
                    status = "MissingPiece";
                    explanation = "Cited delivered excerpts did not contain a verifiable quote or matching concepts for this part.";
                }

                var keptHits = status == "MissingPiece"
                    ? textbookHits
                    : deliveredHits.Concat(textbookHits).ToList();
                var facetCitations = ResolveHitsToCitations(keptHits, materialTitleLookup);
                foreach (var citation in facetCitations)
                {
                    collectedCitations.TryAdd(citation.ChunkId, citation);
                }

                var rawNote = rawFacet.DeliveredEvidenceQuote?.Trim() ?? string.Empty;
                var evidenceNote = status == "MissingPiece"
                    ? string.Empty
                    : !string.IsNullOrWhiteSpace(rawNote) &&
                      !IsUnreadableRawFragment(rawNote) &&
                      (quoteVerified || hasConceptMatch)
                        ? rawNote
                        : deliveredHits.Count > 0 && (quoteVerified || hasConceptMatch)
                            ? BuildReadableEvidenceFallbackNote(deliveredHits, materialTitleLookup)
                            : string.Empty;

                verifiedFacets.Add(new ExamFacetFinding(
                    partId,
                    requiredConcepts,
                    status,
                    evidenceNote,
                    explanation,
                    facetCitations));
                facetScores.Add(ExamStatusToScore(status));
            }

            var rolledUpStatus = RollUpQuestionStatus(verifiedFacets);
            if (rolledUpStatus != "MissingPiece")
            {
                var topLevelHits = (rawQuestion.CitedChunkIds ?? [])
                    .Distinct()
                    .Where(questionEvidenceLookup.ContainsKey)
                    .Select(id => questionEvidenceLookup[id])
                    .Where(hit => IsValidDeliveredInstructionalHit(hit) ||
                                  string.Equals(hit.Category, MaterialCategories.Textbook, StringComparison.OrdinalIgnoreCase))
                    .ToList();
                foreach (var citation in ResolveHitsToCitations(topLevelHits, materialTitleLookup))
                {
                    collectedCitations.TryAdd(citation.ChunkId, citation);
                }
            }

            var questionScore = facetScores.Count > 0
                ? facetScores.Average()
                : ExamStatusToScore(rolledUpStatus);
            var questionExplanation = ReconcileQuestionExplanation(
                rawQuestion.Explanation,
                rawQuestion.Status,
                rolledUpStatus);

            var finding = new ExamQuestionFinding(
                rawQuestion.QuestionNumber,
                rawQuestion.QuestionSummary ?? string.Empty,
                rolledUpStatus,
                questionExplanation,
                rawQuestion.SuggestedAction ?? string.Empty,
                collectedCitations.Values.ToList())
            {
                PreviouslyAssessedCitations = pastCitations,
                FacetFindings = verifiedFacets
            };

            return (finding, questionScore);
        }

        var fallbackHits = (rawQuestion.CitedChunkIds ?? [])
            .Distinct()
            .Where(questionEvidenceLookup.ContainsKey)
            .Select(id => questionEvidenceLookup[id])
            .ToList();
        var fallbackDelivered = fallbackHits.Where(IsValidDeliveredInstructionalHit).ToList();
        var fallbackTextbook = fallbackHits
            .Where(hit => string.Equals(hit.Category, MaterialCategories.Textbook, StringComparison.OrdinalIgnoreCase))
            .ToList();

        var fallbackStatus = NormalizeExamStatus(rawQuestion.Status);
        if (!hasUncoveredParts && (fallbackStatus is "Covered" or "DifficultyMismatch") && fallbackDelivered.Count == 0)
        {
            fallbackStatus = fallbackTextbook.Count > 0 ? "PartiallyCovered" : "MissingPiece";
        }

        var keptFallbackHits = fallbackStatus == "MissingPiece"
            ? fallbackTextbook
            : fallbackDelivered.Concat(fallbackTextbook).ToList();
        var fallbackExplanation = ReconcileQuestionExplanation(
            rawQuestion.Explanation,
            rawQuestion.Status,
            fallbackStatus);

        var fallbackFinding = new ExamQuestionFinding(
            rawQuestion.QuestionNumber,
            rawQuestion.QuestionSummary ?? string.Empty,
            fallbackStatus,
            fallbackExplanation,
            rawQuestion.SuggestedAction ?? string.Empty,
            ResolveHitsToCitations(keptFallbackHits, materialTitleLookup))
        {
            PreviouslyAssessedCitations = pastCitations
        };

        return (fallbackFinding, ExamStatusToScore(fallbackStatus));
    }

    private static string AppendAdjustmentNote(string explanation, string note) =>
        string.IsNullOrWhiteSpace(explanation)
            ? note
            : $"{explanation} ({note})";

    private static bool IsUnreadableRawFragment(string text)
    {
        var trimmed = text.Trim();
        if (string.IsNullOrEmpty(trimmed))
        {
            return true;
        }

        if (trimmed.Split(' ', StringSplitOptions.RemoveEmptyEntries).Any(token => token.Length >= 28))
        {
            return true;
        }

        if (trimmed.Contains('{') && trimmed.Contains('}') && (trimmed.Contains(';') || trimmed.Contains('(')))
        {
            return true;
        }

        return trimmed.StartsWith("public ", StringComparison.Ordinal) ||
               trimmed.StartsWith("private ", StringComparison.Ordinal) ||
               trimmed.StartsWith("static ", StringComparison.Ordinal) ||
               trimmed.StartsWith("void ", StringComparison.Ordinal) ||
               trimmed.StartsWith("int ", StringComparison.Ordinal) ||
               trimmed.StartsWith("return ", StringComparison.Ordinal);
    }

    private static string BuildReadableEvidenceFallbackNote(
        IReadOnlyList<VectorSearchHit> deliveredHits,
        IReadOnlyDictionary<int, string> materialTitleLookup)
    {
        var locations = deliveredHits
            .Select(hit =>
            {
                var title = materialTitleLookup.GetValueOrDefault(hit.MaterialId, $"Material {hit.MaterialId}");
                if (!hit.PageOrSlideNo.HasValue)
                {
                    return title;
                }

                var unit = string.Equals(hit.Category, MaterialCategories.Slide, StringComparison.OrdinalIgnoreCase)
                    ? "Slide"
                    : "Page";
                return $"{title} ({unit} {hit.PageOrSlideNo.Value})";
            })
            .Distinct(StringComparer.Ordinal)
            .Take(2)
            .ToList();

        return locations.Count > 0
            ? $"Supported by {string.Join(" and ", locations)}."
            : string.Empty;
    }

    private static string ReconcileQuestionExplanation(
        string? rawExplanation,
        string? rawStatus,
        string verifiedStatus)
    {
        var explanation = (rawExplanation ?? string.Empty).Trim();
        var originalStatus = NormalizeExamStatus(rawStatus);

        if (verifiedStatus == "MissingPiece" && originalStatus is "Covered" or "DifficultyMismatch")
        {
            return "Delivered lecture and assignment coverage could not be verified from the cited excerpts for this question.";
        }

        if (verifiedStatus == "PartiallyCovered" && originalStatus == "Covered")
        {
            return AppendAdjustmentNote(
                explanation,
                "Adjusted to PartiallyCovered because one or more parts lacked verified delivered evidence.");
        }

        return explanation;
    }

    private static string RollUpQuestionStatus(IReadOnlyList<ExamFacetFinding> facets)
    {
        if (facets.Count == 0)
        {
            return "PartiallyCovered";
        }

        if (facets.All(f => f.Status == "Covered"))
        {
            return "Covered";
        }

        var missingCount = facets.Count(f => f.Status == "MissingPiece");
        if (missingCount == facets.Count)
        {
            return "MissingPiece";
        }

        var coveredCount = facets.Count(f => f.Status == "Covered");
        if (coveredCount == 0 && missingCount * 4 >= facets.Count * 3)
        {
            return "MissingPiece";
        }

        if (facets.Any(f => f.Status is "MissingPiece" or "PartiallyCovered"))
        {
            return "PartiallyCovered";
        }

        return "DifficultyMismatch";
    }

    private static decimal ExamStatusToScore(string status) => status switch
    {
        "Covered" => 100m,
        "DifficultyMismatch" => 60m,
        "PartiallyCovered" => 40m,
        _ => 0m
    };

    private static string NormalizeExamStatus(string? status) =>
        status?.Trim() switch
        {
            var s when string.Equals(s, "Covered", StringComparison.OrdinalIgnoreCase) => "Covered",
            var s when string.Equals(s, "DifficultyMismatch", StringComparison.OrdinalIgnoreCase) => "DifficultyMismatch",
            var s when string.Equals(s, "MissingPiece", StringComparison.OrdinalIgnoreCase) => "MissingPiece",
            _ => "PartiallyCovered"
        };

    private static IReadOnlyList<IloCoverageItem> VerifyIloCoverage(
        IReadOnlyList<Dictionary<string, object?>> realIlos,
        IReadOnlyList<LlmIloCoverage>? rawIloCoverage,
        IReadOnlyDictionary<long, VectorSearchHit> evidenceLookup,
        IReadOnlyDictionary<int, string> materialTitleLookup)
    {
        if (realIlos.Count == 0)
        {
            return [];
        }

        var llmByCode = (rawIloCoverage ?? [])
            .Where(item => !string.IsNullOrWhiteSpace(item.IloCode))
            .GroupBy(item => item.IloCode!.Trim(), StringComparer.OrdinalIgnoreCase)
            .ToDictionary(group => group.Key, group => group.First(), StringComparer.OrdinalIgnoreCase);

        var verified = new List<IloCoverageItem>(realIlos.Count);
        foreach (var iloRow in realIlos)
        {
            var code = Convert.ToString(iloRow["ILOCode"])?.Trim() ?? string.Empty;
            var statement = Convert.ToString(iloRow["Statement"])?.Trim() ?? string.Empty;
            if (string.IsNullOrEmpty(code))
            {
                continue;
            }

            if (!llmByCode.TryGetValue(code, out var llmItem))
            {
                verified.Add(new IloCoverageItem(
                    code,
                    statement,
                    "Missing",
                    "No coverage evidence was reported for this course ILO.",
                    []));
                continue;
            }

            var citations = ResolveCitations(llmItem.CitedChunkIds, evidenceLookup, materialTitleLookup);
            var status = NormalizeIloStatus(llmItem.CoverageStatus);
            if (status == "Covered" && citations.Count == 0)
            {
                status = "Missing";
            }

            verified.Add(new IloCoverageItem(
                code,
                statement,
                status,
                llmItem.EvidenceSummary ?? string.Empty,
                citations));
        }

        return verified;
    }

    private static decimal ComputeSlidesAndOrderingCeiling(
        IReadOnlyList<TopicOrderFinding> topicOrderFindings,
        IReadOnlyList<GapFinding> slideGaps,
        IReadOnlyList<GapFinding> assignmentGaps,
        IReadOnlyList<IloCoverageItem> verifiedIlos)
    {
        var deductionCeiling = 100m;
        foreach (var finding in topicOrderFindings)
        {
            deductionCeiling -= SeverityPenalty(finding.Severity, high: 12m, medium: 6m, low: 3m);
        }

        foreach (var gap in slideGaps)
        {
            deductionCeiling -= SeverityPenalty(gap.Severity, high: 12m, medium: 6m, low: 3m);
        }

        foreach (var gap in assignmentGaps)
        {
            deductionCeiling -= SeverityPenalty(gap.Severity, high: 10m, medium: 5m, low: 2m);
        }

        deductionCeiling = Math.Clamp(deductionCeiling, 0m, 100m);
        if (verifiedIlos.Count == 0)
        {
            return deductionCeiling;
        }

        var iloScore = verifiedIlos.Average(item => item.CoverageStatus switch
        {
            "Covered" => 100m,
            "PartiallyCovered" => 50m,
            _ => 0m
        });

        return Math.Clamp(Math.Round(0.6m * deductionCeiling + 0.4m * iloScore, 1), 0m, 100m);
    }

    private static decimal SeverityPenalty(string severity, decimal high, decimal medium, decimal low) =>
        severity switch
        {
            "High" => high,
            "Low" => low,
            _ => medium
        };

    private static string NormalizeSeverity(string? severity) =>
        severity?.Trim() switch
        {
            var s when string.Equals(s, "High", StringComparison.OrdinalIgnoreCase) => "High",
            var s when string.Equals(s, "Low", StringComparison.OrdinalIgnoreCase) => "Low",
            _ => "Medium"
        };

    private static string NormalizeIssueType(string? issueType) =>
        issueType?.Trim() switch
        {
            var s when string.Equals(s, "PrerequisiteViolation", StringComparison.OrdinalIgnoreCase) => "PrerequisiteViolation",
            var s when string.Equals(s, "Redundant", StringComparison.OrdinalIgnoreCase) => "Redundant",
            var s when string.Equals(s, "MissingTransition", StringComparison.OrdinalIgnoreCase) => "MissingTransition",
            _ => "OutOfOrder"
        };

    private static string NormalizeIloStatus(string? status) =>
        status?.Trim() switch
        {
            var s when string.Equals(s, "Covered", StringComparison.OrdinalIgnoreCase) => "Covered",
            var s when string.Equals(s, "Missing", StringComparison.OrdinalIgnoreCase) => "Missing",
            _ => "PartiallyCovered"
        };

    private static string NormalizeForComparison(string value) =>
        value
            .Replace('\u00A0', ' ')
            .Replace("\uFB00", "ff")
            .Replace("\uFB01", "fi")
            .Replace("\uFB02", "fl")
            .Replace("\uFB03", "ffi")
            .Replace("\uFB04", "ffl")
            .Replace("\uFB05", "st")
            .Replace("\uFB06", "st")
            .ToLowerInvariant();

    private static string CompactAlnum(string value) =>
        NonAlphanumericRegex.Replace(NormalizeForComparison(value), string.Empty);

    private static IReadOnlyList<RagCitation> ResolveHitsToCitations(
        IReadOnlyList<VectorSearchHit> hits,
        IReadOnlyDictionary<int, string> materialTitleLookup)
    {
        if (hits.Count == 0)
        {
            return [];
        }

        return hits
            .DistinctBy(hit => hit.ChunkId)
            .Select(hit =>
            {
                var excerpt = hit.TextContent.Length <= 220
                    ? hit.TextContent
                    : hit.TextContent[..220].TrimEnd() + "...";

                return new RagCitation(
                    hit.ChunkId,
                    hit.MaterialId,
                    materialTitleLookup.GetValueOrDefault(hit.MaterialId, $"Material {hit.MaterialId}"),
                    hit.Category,
                    hit.LectureNumber,
                    hit.PageOrSlideNo,
                    hit.SectionTitle,
                    hit.Score,
                    excerpt);
            })
            .ToList();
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

        var hits = new List<VectorSearchHit>();
        foreach (var id in chunkIds.Distinct())
        {
            if (evidenceLookup.TryGetValue(id, out var hit))
            {
                hits.Add(hit);
            }
        }

        return ResolveHitsToCitations(hits, materialTitleLookup);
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
        string? FilePath,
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
        public List<long>? PreviouslyAssessedChunkIds { get; set; }
        public List<LlmExamFacetFinding>? FacetFindings { get; set; }
    }

    private sealed class LlmExamFacetFinding
    {
        public string? PartId { get; set; }
        public List<string>? RequiredConcepts { get; set; }
        public string? Status { get; set; }
        public string? DeliveredEvidenceQuote { get; set; }
        public string? Explanation { get; set; }
        public List<long>? CitedChunkIds { get; set; }
    }
}
