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
    public string? SearchQuery { get; set; }
}

public sealed class ExamQuestionFacetPlanner(ILlmClient llmClient)
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    private const string SystemPrompt = """
        You prepare retrieval queries for an exam-readiness evaluator. Do not answer or solve any exam question.
        For every input question, return exactly one plan with its questionNumber, dependsOnQuestionNumbers, and facets.
        Preserve every explicit subpart and independent requirement as a facet. Use its printed label as partId when available; otherwise use a stable short label such as "main".
        A facet searchQuery must be standalone and preserve the technical terms, constraints, and requested task from that part.
        If a question explicitly refers to an earlier question, list that earlier question number in dependsOnQuestionNumbers and resolve the reference in searchQuery using only information stated in the earlier question. Never invent an answer or unstated data.
        Include each earlier question only when the current question depends on it. If there are no explicit parts, return one "main" facet. Do not omit any part because it appears similar to another.
        Return only valid JSON with this shape:
        {
          "questions": [
            {
              "questionNumber": 1,
              "dependsOnQuestionNumbers": [],
              "facets": [
                { "partId": "a", "searchQuery": "..." }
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
            questions = questions.Select(question => new
            {
                questionNumber = question.QuestionNumber,
                questionText = question.QuestionText
            })
        }, JsonOptions);

        var plan = await llmClient.CompleteJsonAsync<ExamFacetPlan>(
            SystemPrompt,
            userPrompt,
            cancellationToken);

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
            ?? throw new InvalidOperationException("Exam question facet planner returned no question plans.");
        var questionNumbers = questions.Select(question => question.QuestionNumber).ToHashSet();
        var questionOrder = questions
            .Select((question, index) => (question.QuestionNumber, index))
            .ToDictionary(item => item.QuestionNumber, item => item.index);

        if (plans.Count != questions.Count ||
            plans.Any(item => item is null) ||
            plans.Select(item => item.QuestionNumber).Distinct().Count() != questions.Count ||
            plans.Any(item => !questionNumbers.Contains(item.QuestionNumber)))
        {
            throw new InvalidOperationException(
                "Exam question facet planner must return exactly one plan for every input question.");
        }

        foreach (var questionPlan in plans)
        {
            var dependencies = questionPlan.DependsOnQuestionNumbers
                ?? throw new InvalidOperationException(
                    $"Facet plan for question {questionPlan.QuestionNumber} has no dependency list.");
            var questionPlanOrder = questionOrder[questionPlan.QuestionNumber];

            if (dependencies.Distinct().Count() != dependencies.Count ||
                dependencies.Any(dependency =>
                    !questionOrder.TryGetValue(dependency, out var dependencyOrder) ||
                    dependencyOrder >= questionPlanOrder))
            {
                throw new InvalidOperationException(
                    $"Facet plan for question {questionPlan.QuestionNumber} contains a missing or non-prior question dependency.");
            }

            var facets = questionPlan.Facets
                ?? throw new InvalidOperationException(
                    $"Facet plan for question {questionPlan.QuestionNumber} has no facet list.");
            if (facets.Any(facet =>
                    facet is null ||
                    string.IsNullOrWhiteSpace(facet.PartId) ||
                    string.IsNullOrWhiteSpace(facet.SearchQuery)) ||
                facets.Select(facet => facet.PartId!.Trim())
                    .Distinct(StringComparer.OrdinalIgnoreCase)
                    .Count() != facets.Count)
            {
                throw new InvalidOperationException(
                    $"Facet plan for question {questionPlan.QuestionNumber} contains an empty or duplicate facet.");
            }

            foreach (var facet in facets)
            {
                facet.PartId = facet.PartId!.Trim();
                facet.SearchQuery = facet.SearchQuery!.Trim();
            }
        }
    }
}
