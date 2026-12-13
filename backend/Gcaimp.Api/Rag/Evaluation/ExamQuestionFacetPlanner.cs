using System.Text.Json;
using Gcaimp.Api.Rag.Clients;

namespace Gcaimp.Api.Rag.Evaluation;

public sealed record ExamQuestionInput(int QuestionNumber, string QuestionText);

public sealed class ExamFacetPlan
{
    public List<ExamQuestionFacetPlan>? Questions { get; set; }
}

public sealed class ExamQuestionFacetPlan
{
    public int QuestionNumber { get; set; }
    public List<int>? DependsOnQuestionNumbers { get; set; }
    public List<ExamQuestionFacet>? Facets { get; set; }
}

public sealed class ExamQuestionFacet
{
    public string? PartId { get; set; }
    public List<string>? RequiredConcepts { get; set; }
    public string? SearchQuery { get; set; }
}

public sealed class InvalidExamFacetPlanException : InvalidOperationException
{
    public InvalidExamFacetPlanException(string message)
        : base(message)
    {
    }

    public InvalidExamFacetPlanException(string message, Exception innerException)
        : base(message, innerException)
    {
    }
}

public sealed class ExamQuestionFacetPlanner(ILlmClient llmClient)
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    private const string SystemPrompt = """
        You prepare retrieval queries for an exam-readiness evaluator. Do not answer or solve any exam question.
        For every requiredQuestionNumber in the input, return exactly one plan with that questionNumber, dependsOnQuestionNumbers, and facets.
        The questions array must contain exactly the required question numbers; never omit, merge, duplicate, or renumber a question.
        Preserve every explicit subpart and independent requirement as a facet. Use its printed label as partId when available; otherwise use a stable short label such as "main".
        For each facet, extract 1 to 5 specific requiredConcepts naming the exact data structures, algorithms, theorems, operations, or techniques needed to solve that part (for example: ["Binary Search Tree", "BST insertion", "tree height"] or ["Hash table", "linear probing", "chaining", "load factor"]). Extract only reusable domain/curriculum concepts—never exam-specific story or scenario wrapper names (e.g., omit story names like "HospitalQueue" or "Patient treatment dispatch" and use ["Queue", "Priority queue", "dequeue"] instead).
        A facet searchQuery must be standalone and focus on the technical concepts, constraints, and requested task from that part rather than noisy literal sample numbers (e.g., 42 20 24) or mark allocations (e.g., 15 Marks).
        If a question explicitly refers to an earlier question, list that earlier question number in dependsOnQuestionNumbers and resolve the reference in searchQuery using only information stated in the earlier question. Never invent an answer or unstated data.
        Include each earlier question only when the current question depends on it. If there are no explicit parts, return one "main" facet. Do not omit any part because it appears similar to another.
        Return only valid JSON with this shape:
        {
          "questions": [
            {
              "questionNumber": 1,
              "dependsOnQuestionNumbers": [],
              "facets": [
                {
                  "partId": "a",
                  "requiredConcepts": ["Binary Search Tree", "BST insertion"],
                  "searchQuery": "..."
                }
              ]
            }
          ]
        }
        """;

    public async Task<ExamFacetPlan> PlanAsync(
        IReadOnlyList<ExamQuestionInput> questions,
        CancellationToken cancellationToken = default)
    {
        if (questions.Count == 0)
        {
            return new ExamFacetPlan { Questions = [] };
        }

        var userPrompt = JsonSerializer.Serialize(new
        {
            requiredQuestionNumbers = questions.Select(question => question.QuestionNumber),
            questions = questions.Select(question => new
            {
                questionNumber = question.QuestionNumber,
                questionText = question.QuestionText
            })
        }, JsonOptions);

        ExamFacetPlan plan;
        try
        {
            plan = await llmClient.CompleteJsonAsync<ExamFacetPlan>(
                SystemPrompt,
                userPrompt,
                cancellationToken);
        }
        catch (JsonException ex)
        {
            throw new InvalidExamFacetPlanException(
                "Exam question facet planner returned invalid JSON.",
                ex);
        }

        ValidatePlan(plan, questions);
        var questionOrder = questions
            .Select((question, index) => (question.QuestionNumber, index))
            .ToDictionary(item => item.QuestionNumber, item => item.index);
        plan.Questions = plan.Questions!
            .OrderBy(item => questionOrder[item.QuestionNumber])
            .ToList();

        return plan;
    }

    private static void ValidatePlan(ExamFacetPlan? plan, IReadOnlyList<ExamQuestionInput> questions)
    {
        var plans = plan?.Questions
            ?? throw new InvalidExamFacetPlanException("Exam question facet planner returned no question plans.");
        var questionNumbers = questions.Select(question => question.QuestionNumber).ToHashSet();
        var duplicateInputNumbers = questions
            .GroupBy(question => question.QuestionNumber)
            .Where(group => group.Count() > 1)
            .Select(group => group.Key)
            .Order()
            .ToArray();
        if (duplicateInputNumbers.Length > 0)
        {
            throw new InvalidExamFacetPlanException(
                $"Exam parsing produced duplicate question numbers: {string.Join(", ", duplicateInputNumbers)}.");
        }

        var questionOrder = questions
            .Select((question, index) => (question.QuestionNumber, index))
            .ToDictionary(item => item.QuestionNumber, item => item.index);

        var returnedQuestionNumbers = plans
            .Where(item => item is not null)
            .Select(item => item.QuestionNumber)
            .ToArray();
        var missingQuestionNumbers = questionNumbers
            .Except(returnedQuestionNumbers)
            .Order()
            .ToArray();
        var unexpectedQuestionNumbers = returnedQuestionNumbers
            .Except(questionNumbers)
            .Distinct()
            .Order()
            .ToArray();
        var duplicatePlanNumbers = returnedQuestionNumbers
            .GroupBy(number => number)
            .Where(group => group.Count() > 1)
            .Select(group => group.Key)
            .Order()
            .ToArray();

        if (plans.Count != questions.Count ||
            plans.Any(item => item is null) ||
            missingQuestionNumbers.Length > 0 ||
            unexpectedQuestionNumbers.Length > 0 ||
            duplicatePlanNumbers.Length > 0)
        {
            var diagnostics = new List<string>
            {
                $"Expected {questions.Count} plans, received {plans.Count}."
            };
            if (missingQuestionNumbers.Length > 0)
            {
                diagnostics.Add($"Missing question numbers: {string.Join(", ", missingQuestionNumbers)}.");
            }
            if (unexpectedQuestionNumbers.Length > 0)
            {
                diagnostics.Add($"Unexpected question numbers: {string.Join(", ", unexpectedQuestionNumbers)}.");
            }
            if (duplicatePlanNumbers.Length > 0)
            {
                diagnostics.Add($"Duplicate plans for question numbers: {string.Join(", ", duplicatePlanNumbers)}.");
            }
            if (plans.Any(item => item is null))
            {
                diagnostics.Add("The response contained a null question plan.");
            }

            throw new InvalidExamFacetPlanException(
                $"Exam question facet planner must return exactly one plan for every input question. {string.Join(" ", diagnostics)}");
        }

        foreach (var questionPlan in plans)
        {
            var dependencies = questionPlan.DependsOnQuestionNumbers
                ?? throw new InvalidExamFacetPlanException(
                    $"Facet plan for question {questionPlan.QuestionNumber} has no dependency list.");
            var questionPlanOrder = questionOrder[questionPlan.QuestionNumber];

            if (dependencies.Distinct().Count() != dependencies.Count ||
                dependencies.Any(dependency =>
                    !questionOrder.TryGetValue(dependency, out var dependencyOrder) ||
                    dependencyOrder >= questionPlanOrder))
            {
                throw new InvalidExamFacetPlanException(
                    $"Facet plan for question {questionPlan.QuestionNumber} contains a missing or non-prior question dependency.");
            }

            var facets = questionPlan.Facets
                ?? throw new InvalidExamFacetPlanException(
                    $"Facet plan for question {questionPlan.QuestionNumber} has no facet list.");
            if (facets.Any(facet =>
                    facet is null ||
                    string.IsNullOrWhiteSpace(facet.PartId) ||
                    string.IsNullOrWhiteSpace(facet.SearchQuery)) ||
                facets.Select(facet => facet.PartId!.Trim())
                    .Distinct(StringComparer.OrdinalIgnoreCase)
                    .Count() != facets.Count)
            {
                throw new InvalidExamFacetPlanException(
                    $"Facet plan for question {questionPlan.QuestionNumber} contains an empty or duplicate facet.");
            }

            foreach (var facet in facets)
            {
                facet.PartId = facet.PartId!.Trim();
                facet.SearchQuery = facet.SearchQuery!.Trim();
                facet.RequiredConcepts = (facet.RequiredConcepts ?? [])
                    .Where(concept => !string.IsNullOrWhiteSpace(concept))
                    .Select(concept => concept.Trim())
                    .Distinct(StringComparer.OrdinalIgnoreCase)
                    .Take(5)
                    .ToList();
            }
        }
    }
}
