using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using Gcaimp.Api.Rag.Configuration;
using Gcaimp.Api.Rag.Models;

namespace Gcaimp.Api.Rag.Clients;

public interface IEmbeddingClient
{
    string ModelName { get; }
    Task<IReadOnlyList<float[]>> EmbedBatchAsync(IReadOnlyList<string> inputs, CancellationToken cancellationToken = default);
}

public interface ILlmClient
{
    Task<T> CompleteJsonAsync<T>(string systemPrompt, string userPrompt, CancellationToken cancellationToken = default);
    Task<string> DescribeImagesAsync(IReadOnlyList<ExtractedImage> images, string context, CancellationToken cancellationToken = default);
}

public sealed class OpenAiCompatibleEmbeddingClient(HttpClient httpClient, RagOptions options) : IEmbeddingClient
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);

    public string ModelName => options.Embedding.Model;

    public async Task<IReadOnlyList<float[]>> EmbedBatchAsync(
        IReadOnlyList<string> inputs,
        CancellationToken cancellationToken = default)
    {
        if (inputs.Count == 0)
        {
            return [];
        }

        EnsureConfigured(options.Embedding, "RAG_EMBEDDING_API_KEY / RAG_CHAT_API_KEY");

        const int maxBatchSize = 32;
        var allVectors = new List<float[]>(inputs.Count);

        for (var offset = 0; offset < inputs.Count; offset += maxBatchSize)
        {
            var batch = inputs.Skip(offset).Take(maxBatchSize).ToArray();
            var url = $"{options.Embedding.BaseUrl.TrimEnd('/')}/embeddings";
            using var request = new HttpRequestMessage(HttpMethod.Post, url);
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", options.Embedding.ApiKey);
            request.Content = new StringContent(
                JsonSerializer.Serialize(new
                {
                    model = options.Embedding.Model,
                    input = batch
                }, JsonOptions),
                Encoding.UTF8,
                "application/json");

            using var response = await httpClient.SendAsync(request, cancellationToken);
            var body = await response.Content.ReadAsStringAsync(cancellationToken);
            if (!response.IsSuccessStatusCode)
            {
                throw new InvalidOperationException(
                    $"Embedding request to '{url}' failed ({(int)response.StatusCode}): {Truncate(body, 600)}");
            }

            var parsed = JsonSerializer.Deserialize<EmbeddingResponse>(body, JsonOptions)
                ?? throw new InvalidOperationException("Embedding response was empty.");

            var ordered = parsed.Data
                .OrderBy(d => d.Index)
                .Select(d => d.Embedding)
                .ToList();

            if (ordered.Count != batch.Length)
            {
                throw new InvalidOperationException(
                    $"Embedding API returned {ordered.Count} vectors for {batch.Length} inputs.");
            }

            allVectors.AddRange(ordered);
        }

        return allVectors;
    }

    private static void EnsureConfigured(ProviderEndpointOptions endpoint, string keyHint)
    {
        if (string.IsNullOrWhiteSpace(endpoint.BaseUrl) || string.IsNullOrWhiteSpace(endpoint.ApiKey))
        {
            throw new InvalidOperationException(
                $"AI endpoint is not configured. Set {keyHint} in .env or environment variables.");
        }
    }

    private static string Truncate(string value, int maxLen) =>
        value.Length <= maxLen ? value : value[..maxLen] + "...";

    private sealed class EmbeddingResponse
    {
        [JsonPropertyName("data")]
        public List<EmbeddingItem> Data { get; set; } = [];
    }

    private sealed class EmbeddingItem
    {
        [JsonPropertyName("index")]
        public int Index { get; set; }

        [JsonPropertyName("embedding")]
        public float[] Embedding { get; set; } = [];
    }
}

public sealed class OpenAiCompatibleLlmClient(HttpClient httpClient, RagOptions options) : ILlmClient
{
    private static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web)
    {
        PropertyNameCaseInsensitive = true
    };

    public async Task<T> CompleteJsonAsync<T>(
        string systemPrompt,
        string userPrompt,
        CancellationToken cancellationToken = default)
    {
        EnsureConfigured(options.Chat, "RAG_CHAT_API_KEY");

        var url = $"{options.Chat.BaseUrl.TrimEnd('/')}/chat/completions";
        var payload = new
        {
            model = options.Chat.Model,
            temperature = 0.1,
            response_format = new { type = "json_object" },
            messages = new object[]
            {
                new { role = "system", content = systemPrompt },
                new { role = "user", content = userPrompt }
            }
        };

        var content = await SendChatCompletionAsync(url, options.Chat.ApiKey, payload, cancellationToken);
        var cleaned = StripMarkdownFences(content);

        return JsonSerializer.Deserialize<T>(cleaned, JsonOptions)
            ?? throw new InvalidOperationException("Chat completion returned null JSON payload.");
    }

    public async Task<string> DescribeImagesAsync(
        IReadOnlyList<ExtractedImage> images,
        string context,
        CancellationToken cancellationToken = default)
    {
        if (images.Count == 0 || !options.EnableImageExtraction)
        {
            return string.Empty;
        }

        EnsureConfigured(options.Vision, "RAG_VISION_API_KEY / RAG_CHAT_API_KEY");

        var contentParts = new List<object>
        {
            new
            {
                type = "text",
                text = $"Transcribe and describe all diagrams, schemas, equations, tables, code, and visible text in these images from {context}. Be concise, factual, and preserve technical terms."
            }
        };

        foreach (var image in images)
        {
            var dataUri = $"data:{image.MimeType};base64,{Convert.ToBase64String(image.Bytes)}";
            contentParts.Add(new
            {
                type = "image_url",
                image_url = new { url = dataUri }
            });
        }

        var url = $"{options.Vision.BaseUrl.TrimEnd('/')}/chat/completions";
        var payload = new
        {
            model = options.Vision.Model,
            temperature = 0.1,
            messages = new object[]
            {
                new
                {
                    role = "system",
                    content = "You are an academic document transcription assistant. Extract all educational content from slide/page images accurately."
                },
                new
                {
                    role = "user",
                    content = contentParts
                }
            }
        };

        return await SendChatCompletionAsync(url, options.Vision.ApiKey, payload, cancellationToken);
    }

    private async Task<string> SendChatCompletionAsync(
        string url,
        string apiKey,
        object payload,
        CancellationToken cancellationToken)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, url);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", apiKey);
        request.Content = new StringContent(
            JsonSerializer.Serialize(payload, JsonOptions),
            Encoding.UTF8,
            "application/json");

        using var response = await httpClient.SendAsync(request, cancellationToken);
        var body = await response.Content.ReadAsStringAsync(cancellationToken);
        if (!response.IsSuccessStatusCode)
        {
            throw new InvalidOperationException(
                $"Chat completion request to '{url}' failed ({(int)response.StatusCode}): {Truncate(body, 600)}");
        }

        var parsed = JsonSerializer.Deserialize<ChatCompletionResponse>(body, JsonOptions)
            ?? throw new InvalidOperationException("Chat completion response was empty.");

        var message = parsed.Choices.FirstOrDefault()?.Message?.Content;
        if (string.IsNullOrWhiteSpace(message))
        {
            throw new InvalidOperationException("Chat completion returned no message content.");
        }

        return message.Trim();
    }

    internal static string StripMarkdownFences(string raw)
    {
        var trimmed = raw.Trim();
        if (!trimmed.StartsWith("```", StringComparison.Ordinal))
        {
            return trimmed;
        }

        var firstNewLine = trimmed.IndexOf('\n');
        if (firstNewLine < 0)
        {
            return trimmed;
        }

        var inner = trimmed[(firstNewLine + 1)..];
        var lastFence = inner.LastIndexOf("```", StringComparison.Ordinal);
        return (lastFence >= 0 ? inner[..lastFence] : inner).Trim();
    }

    private static void EnsureConfigured(ProviderEndpointOptions endpoint, string keyHint)
    {
        if (string.IsNullOrWhiteSpace(endpoint.BaseUrl) || string.IsNullOrWhiteSpace(endpoint.ApiKey))
        {
            throw new InvalidOperationException(
                $"AI endpoint is not configured. Set {keyHint} in .env or environment variables.");
        }
    }

    private static string Truncate(string value, int maxLen) =>
        value.Length <= maxLen ? value : value[..maxLen] + "...";

    private sealed class ChatCompletionResponse
    {
        [JsonPropertyName("choices")]
        public List<ChatChoice> Choices { get; set; } = [];
    }

    private sealed class ChatChoice
    {
        [JsonPropertyName("message")]
        public ChatMessage? Message { get; set; }
    }

    private sealed class ChatMessage
    {
        [JsonPropertyName("content")]
        public string? Content { get; set; }
    }
}
