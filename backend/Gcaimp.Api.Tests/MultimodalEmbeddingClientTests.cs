using System.Net;
using System.Net.Http.Headers;
using System.Text;
using Gcaimp.Api.Rag.Clients;
using Gcaimp.Api.Rag.Configuration;
using Gcaimp.Api.Rag.Models;
using Xunit;

namespace Gcaimp.Api.Tests;

public sealed class MultimodalEmbeddingClientTests
{
    [Fact]
    public async Task EmbedDocumentsAsync_ReportsRateLimitAndRetryDelay()
    {
        using var httpClient = new HttpClient(new CapturingHandler((_, _) =>
        {
            var response = new HttpResponseMessage(HttpStatusCode.TooManyRequests)
            {
                Content = new StringContent("{\"error\":\"quota exceeded\"}")
            };
            response.Headers.RetryAfter = new RetryConditionHeaderValue(TimeSpan.FromSeconds(30));
            return Task.FromResult(response);
        }));
        var options = new RagOptions
        {
            Embedding = new ProviderEndpointOptions(
                "https://generativelanguage.googleapis.com/v1beta/openai/",
                "test-api-key",
                "gemini-embedding-2")
        };
        var client = new OpenAiCompatibleEmbeddingClient(httpClient, options);

        var error = await Assert.ThrowsAsync<RagProviderException>(
            () => client.EmbedDocumentsAsync([new EmbeddingInput("A chunk.")]));

        Assert.Equal(HttpStatusCode.TooManyRequests, error.StatusCode);
        Assert.Equal(TimeSpan.FromSeconds(30), error.RetryAfter);
        Assert.Contains("quota exceeded", error.Message);
    }

    [Fact]
    public async Task EmbedQueriesAsync_SendsTextAndImageToGeminiNativeEndpoint()
    {
        string? requestUrl = null;
        string? apiKey = null;
        string? requestBody = null;
        using var httpClient = new HttpClient(new CapturingHandler(async (request, cancellationToken) =>
        {
            requestUrl = request.RequestUri?.ToString();
            apiKey = request.Headers.GetValues("x-goog-api-key").Single();
            requestBody = await request.Content!.ReadAsStringAsync(cancellationToken);
            return new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent(
                    """{"embedding":{"values":[0.1,0.2,0.3]}}""",
                    Encoding.UTF8,
                    "application/json")
            };
        }));
        var options = new RagOptions
        {
            Embedding = new ProviderEndpointOptions(
                "https://generativelanguage.googleapis.com/v1beta/openai/",
                "test-api-key",
                "gemini-embedding-2")
        };
        var client = new OpenAiCompatibleEmbeddingClient(httpClient, options);
        var image = new ExtractedImage([0, 1, 2], "image/png", "query-image");

        var vectors = await client.EmbedQueriesAsync(
            [new EmbeddingInput("Find content relevant to this diagram.", Images: [image])]);

        Assert.True(client.SupportsMultimodal);
        Assert.Equal("https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-2:embedContent", requestUrl);
        Assert.Equal("test-api-key", apiKey);
        Assert.Contains("Find content relevant to this diagram.", requestBody);
        Assert.Contains("image/png", requestBody);
        Assert.Contains(Convert.ToBase64String(image.Bytes), requestBody);
        Assert.DoesNotContain("task: search result", requestBody);
        Assert.Equal(new[] { 0.1f, 0.2f, 0.3f }, Assert.Single(vectors));
    }

    private sealed class CapturingHandler(
        Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> sendAsync) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request,
            CancellationToken cancellationToken) =>
            sendAsync(request, cancellationToken);
    }
}
