using Gcaimp.Api.Rag.Clients;
using Gcaimp.Api.Rag.Configuration;
using Gcaimp.Api.Rag.Evaluation;
using Gcaimp.Api.Rag.Models;
using Xunit;

namespace Gcaimp.Api.Tests;

public sealed class GeminiIntegrationFactAttribute : FactAttribute
{
    public GeminiIntegrationFactAttribute()
    {
        var root = FindEnvironmentRoot();
        DotEnvLoader.LoadFromDefaultLocations(root);
        var options = RagOptions.FromEnvironment();

        if (!bool.TryParse(Environment.GetEnvironmentVariable("RAG_RUN_GEMINI_INTEGRATION_TESTS"), out var enabled) ||
            !enabled)
        {
            Skip = "Set RAG_RUN_GEMINI_INTEGRATION_TESTS=true in .env to opt in to live Gemini calls.";
            return;
        }

        if (IsPlaceholder(options.Chat.ApiKey) ||
            IsPlaceholder(options.Chat.Model) ||
            IsPlaceholder(options.Embedding.Model))
        {
            Skip = "Replace the Google API key and enabled chat/embedding model placeholders in .env before running live Gemini tests.";
        }
    }

    private static bool IsPlaceholder(string value) =>
        string.IsNullOrWhiteSpace(value) ||
        value.StartsWith("YOUR_", StringComparison.OrdinalIgnoreCase);

    private static string FindEnvironmentRoot()
    {
        var current = new DirectoryInfo(Directory.GetCurrentDirectory());
        while (current is not null)
        {
            if (File.Exists(Path.Combine(current.FullName, ".env")))
            {
                return current.FullName;
            }

            current = current.Parent;
        }

        return Directory.GetCurrentDirectory();
    }
}

public sealed class GeminiIntegrationTests
{
    private const string SmokePngBase64 =
        "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAXElEQVR4nO3NoRWAIABFUcZ5k/xJaDYbjUaj2Wg0G41mo7nBH8Y5PIe7wA1EcZhTJJNFMVVcpolubjHMFI9Z4nUgmkOcJolsiqjmEs10cZshpnnEMq/CHvbwm+EDxe5RkDf/jegAAAAASUVORK5CYII=";

    [GeminiIntegrationFact]
    [Trait("Category", "GeminiIntegration")]
    public async Task GeminiEmbeddingSmoke_HandlesImageQueries()
    {
        var root = FindEnvironmentRoot();
        DotEnvLoader.LoadFromDefaultLocations(root);
        var options = RagOptions.FromEnvironment();
        using var httpClient = new HttpClient { Timeout = TimeSpan.FromMinutes(2) };
        var embeddingClient = new OpenAiCompatibleEmbeddingClient(httpClient, options);

        Assert.True(
            embeddingClient.SupportsMultimodal,
            "Set RAG_EMBEDDING_MODEL to gemini-embedding-2 for the multimodal smoke check.");

        var tinyPng = Convert.FromBase64String(SmokePngBase64);
        var imageVector = await embeddingClient.EmbedQueriesAsync(
            [new EmbeddingInput(
                "Find material relevant to this question image.",
                Images: [new ExtractedImage(tinyPng, "image/png", "smoke-test-image")])]);
        Assert.Single(imageVector);
        Assert.All(imageVector[0], value => Assert.True(float.IsFinite(value)));
    }

    [GeminiIntegrationFact]
    [Trait("Category", "GeminiIntegration")]
    public async Task ConfiguredGeminiModelsPlanFacetsAndEmbedTextAndImages()
    {
        var root = FindEnvironmentRoot();
        DotEnvLoader.LoadFromDefaultLocations(root);
        var options = RagOptions.FromEnvironment();

        using var chatHttpClient = new HttpClient { Timeout = TimeSpan.FromMinutes(3) };
        using var embeddingHttpClient = new HttpClient { Timeout = TimeSpan.FromMinutes(2) };
        var llmClient = new OpenAiCompatibleLlmClient(chatHttpClient, options);
        var embeddingClient = new OpenAiCompatibleEmbeddingClient(embeddingHttpClient, options);
        var planner = new ExamQuestionFacetPlanner(llmClient);

        var questions = new[]
        {
            new ExamQuestionInput(
                1,
                "For relation R(A,B,C) with A->B and B->C: (a) identify a candidate key; (b) state whether R is in 3NF."),
            new ExamQuestionInput(
                2,
                "Using the relation and dependencies stated in Question 1, decompose R into 3NF.")
        };

        var plan = await planner.PlanAsync(questions);
        var firstQuestion = Assert.Single(plan.Questions!, item => item.QuestionNumber == 1);
        var secondQuestion = Assert.Single(plan.Questions!, item => item.QuestionNumber == 2);
        Assert.True(firstQuestion.Facets!.Count >= 2);
        Assert.Contains(1, secondQuestion.DependsOnQuestionNumbers!);
        Assert.NotEmpty(secondQuestion.Facets!);

        var plannedQuestions = plan.Questions!;
        var embeddingInputs = plannedQuestions
            .SelectMany(question => question.Facets!)
            .Select(facet => facet.SearchQuery!)
            .ToList();
        var vectors = await embeddingClient.EmbedQueriesAsync(
            embeddingInputs.Select(text => new EmbeddingInput(text)).ToList());

        Assert.Equal(embeddingInputs.Count, vectors.Count);
        Assert.All(vectors, vector =>
        {
            Assert.NotEmpty(vector);
            Assert.All(vector, value => Assert.True(float.IsFinite(value)));
        });
        Assert.InRange(vectors[0].Length, 1, 3996);

        var tinyPng = Convert.FromBase64String(SmokePngBase64);
        var imageEmbedding = await embeddingClient.EmbedDocumentsAsync(
            [new EmbeddingInput(
                "A tiny synthetic image for multimodal embedding validation.",
                Images: [new ExtractedImage(tinyPng, "image/png", "integration-pixel")])]);
        Assert.Single(imageEmbedding);
        Assert.NotEmpty(imageEmbedding[0]);

        var imageQueryEmbedding = await embeddingClient.EmbedQueriesAsync(
            [new EmbeddingInput(
                "Identify the database diagram in this exam question.",
                Images: [new ExtractedImage(tinyPng, "image/png", "integration-pixel")])]);
        Assert.Single(imageQueryEmbedding);
        Assert.NotEmpty(imageQueryEmbedding[0]);

        if (options.EnableImageExtraction)
        {
            var description = await llmClient.DescribeImagesAsync(
                [new ExtractedImage(tinyPng, "image/png", "integration-pixel")],
                "Gemini integration test image");
            Assert.False(string.IsNullOrWhiteSpace(description));
        }
    }

    private static string FindEnvironmentRoot()
    {
        var current = new DirectoryInfo(Directory.GetCurrentDirectory());
        while (current is not null)
        {
            if (File.Exists(Path.Combine(current.FullName, ".env")))
            {
                return current.FullName;
            }

            current = current.Parent;
        }

        return Directory.GetCurrentDirectory();
    }
}
