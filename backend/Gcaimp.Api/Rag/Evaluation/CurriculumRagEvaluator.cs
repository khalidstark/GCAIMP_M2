using System.Data;
using System.Text;
using System.Text.Json;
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
    private const int PastExamContextChunksPerQuestion = 3;
    private const int MaxPastExamContextChunksPerExam = 24;
    private const int ReciprocalRankFusionConstant = 60;
    private const string DeliveredEvidenceSource = "Delivered";
    private const string TextbookEvidenceSource = "Textbook";
    private const string PreviouslyAssessedEvidenceSource = "PreviouslyAssessed";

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
        VectorSearchHit Hit);

    private sealed record FacetEvidenceKey(string PartId, string Source);

    private sealed record FusedExamEvidence(
        VectorSearchHit Hit,
        double RrfScore,
        IReadOnlySet<FacetEvidenceKey> FacetSources);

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
                    ? exam.LectureNumber
                    : availableLectureCutoff;
                var examResult = await EvaluateSingleExamAsync(
                    trimmedCourse,
                    exam,
                    lectureCutoff,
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
        int lectureCutoff,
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

        var rankedPastExamByQuestion = questions.ToDictionary(
            question => question.QuestionNumber,
            question => FuseSearchCandidates(pastExamCandidates
                    .Where(candidate => candidate.QuestionNumber == question.QuestionNumber)
                    .ToList())
                .OrderByDescending(item => item.RrfScore)
                .ThenByDescending(item => item.Hit.Score)
                .ThenBy(item => item.Hit.ChunkId)
                .ToList());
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

            evidencePlan.RankedCandidates.AddRange(
                fusedEvidence.OrderByDescending(item => item.RrfScore)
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

            prompt.AppendLine($"=== Question {questionNumber} ===");
            prompt.AppendLine(question.QuestionText);
            prompt.AppendLine(questionPlan.DependsOnQuestionNumbers is { Count: > 0 } dependencies
                ? $"Depends on earlier questions: {string.Join(", ", dependencies)}."
                : "No earlier-question dependency was identified.");
            prompt.AppendLine("Search facets:");
            foreach (var facet in questionPlan.Facets!)
            {
                var searchStatus = searchedFacetIds.Contains(facet.PartId!)
                    ? facet.SearchQuery
                    : $"{facet.SearchQuery} [NOT SEARCHED: exam facet-query budget exceeded]";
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

            prompt.AppendLine("Retrieved evidence (cite only these exact ChunkIDs):");
            foreach (var evidence in selectedEvidence
                         .OrderBy(item => item.Hit.Category.Equals(MaterialCategories.Textbook, StringComparison.OrdinalIgnoreCase) ? 1 : 0)
                         .ThenByDescending(item => item.RrfScore))
            {
                var hit = evidence.Hit;
                var title = materialTitleLookup.GetValueOrDefault(hit.MaterialId, $"Material {hit.MaterialId}");
                var parts = evidence.FacetSources.Count == 0
                    ? "whole-question query"
                    : string.Join(", ", evidence.FacetSources.Select(source => source.PartId).Distinct(StringComparer.OrdinalIgnoreCase));
                prompt.AppendLine(
                    $"  [ChunkID={hit.ChunkId} | {hit.Category} | {title} | Lecture={hit.LectureNumber} | Page/Slide={hit.PageOrSlideNo?.ToString() ?? "?"} | Supports={parts} | Score={hit.Score:F3}] {hit.TextContent}");
            }

            prompt.AppendLine("Previously assessed in past exams (cite these only as historical assessment references, never as evidence of instruction):");
            var pastExamContext = pastExamContextByQuestion[questionNumber];
            if (pastExamContext.Count == 0)
            {
                prompt.AppendLine("  No matching past-exam references were retrieved.");
            }
            else
            {
                foreach (var evidence in pastExamContext)
                {
                    var hit = evidence.Hit;
                    var title = materialTitleLookup.GetValueOrDefault(hit.MaterialId, $"Material {hit.MaterialId}");
                    prompt.AppendLine(
                        $"  [PastExam ChunkID={hit.ChunkId} | {title} | Page/Slide={hit.PageOrSlideNo?.ToString() ?? "?"}] {hit.TextContent}");
                }
            }

            prompt.AppendLine();
        }

        if (uncoveredParts.Count > 0)
        {
            prompt.AppendLine("OVERALL RETRIEVAL COVERAGE IS PARTIAL. Do not treat parts marked NOT SEARCHED or evidence omitted by a budget as proof that the curriculum lacks coverage.");
        }

        const string systemPrompt = """
            You are evaluating exam readiness and missing instructional pieces.
            For each exam question, judge whether it was adequately taught in the DELIVERED slides & assignments (Lectures <= cutoff).
            If a topic only appears in the Reference Textbook (or not at all in delivered slides/assignments), flag it as MissingPiece or PartiallyCovered.
            Past exams are historical-assessment references only. Use them only to identify topics previously assessed, return their IDs in previouslyAssessedChunkIds, and never treat them as proof that instruction was delivered or as a basis for the readiness score or coverage status.
            Some question parts may depend on earlier question statements; use only the stated dependency context and do not invent answers to earlier questions.
            If the prompt marks retrieval coverage as partial, do not treat unsearched parts or budget-omitted evidence as proof that the curriculum lacks coverage.
            Use citedChunkIds only for instructional evidence and previouslyAssessedChunkIds only for the past-exam references listed for that question.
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
                  "citedChunkIds": [123],
                  "previouslyAssessedChunkIds": [456]
                }
              ]
            }
            """;

        var raw = await llmClient.CompleteJsonAsync<LlmExamReport>(systemPrompt, prompt.ToString(), cancellationToken);

        var questionFindings = (raw.QuestionFindings ?? []).Select(q =>
        {
            var questionPastExamLookup = pastExamContextByQuestion
                .GetValueOrDefault(q.QuestionNumber, [])
                .Select(item => item.Hit)
                .ToDictionary(hit => hit.ChunkId);
            return new ExamQuestionFinding(
                q.QuestionNumber,
                q.QuestionSummary ?? string.Empty,
                q.Status ?? "PartiallyCovered",
                q.Explanation ?? string.Empty,
                q.SuggestedAction ?? string.Empty,
                ResolveCitations(q.CitedChunkIds, allEvidenceLookup, materialTitleLookup))
            {
                PreviouslyAssessedCitations = ResolveCitations(
                    q.PreviouslyAssessedChunkIds,
                    questionPastExamLookup,
                    materialTitleLookup)
            };
        }).ToList();

        return new ExamReadinessResult(
            exam.MaterialId,
            exam.Title,
            lectureCutoff,
            Math.Clamp(raw.Score, 0m, 100m),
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
        IReadOnlyList<VectorSearchHit> hits)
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
                rankedHits[index]));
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
                    .OrderByDescending(candidate => candidate.Hit.Score)
                    .ThenBy(candidate => candidate.Hit.ChunkId)
                    .First()
                    .Hit;

                return new FusedExamEvidence(bestHit, rrfScore, facetSources);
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
    }
}
