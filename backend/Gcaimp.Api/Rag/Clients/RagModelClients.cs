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
    string ModelIdentity { get; }
    bool SupportsMultimodal { get; }
    Task<IReadOnlyList<float[]>> EmbedBatchAsync(IReadOnlyList<string> inputs, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<float[]>> EmbedQueriesAsync(IReadOnlyList<EmbeddingInput> inputs, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<float[]>> EmbedDocumentsAsync(IReadOnlyList<EmbeddingInput> inputs, CancellationToken cancellationToken = default);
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
    public string ModelIdentity => EmbeddingModelIdentity.Create(options.Embedding);
    public bool SupportsMultimodal => UsesGeminiEmbedding2;

    public Task<IReadOnlyList<float[]>> EmbedBatchAsync(
        IReadOnlyList<string> inputs,
        CancellationToken cancellationToken = default) =>
        UsesGeminiEmbedding2
            ? EmbedGeminiEmbedding2Async(inputs.Select(text => new EmbeddingInput(text)).ToList(), cancellationToken)
            : EmbedOpenAiCompatibleAsync(inputs, cancellationToken);

    public Task<IReadOnlyList<float[]>> EmbedQueriesAsync(
        IReadOnlyList<EmbeddingInput> inputs,
        CancellationToken cancellationToken = default)
    {
        if (!UsesGeminiEmbedding2)
        {
            if (inputs.Any(input => input.Images is { Count: > 0 }))
            {
                throw new InvalidOperationException(
                    $"Embedding model '{options.Embedding.Model}' does not support image query inputs.");
            }

            return EmbedOpenAiCompatibleAsync(inputs.Select(input => input.Text).ToList(), cancellationToken);
        }

        var queries = inputs.Select(input =>
        {
            var hasImages = input.Images is { Count: > 0 };
            return hasImages
                ? input
                : input with { Text = $"task: search result | query: {input.Text}" };
        }).ToList();

        return EmbedGeminiEmbedding2Async(queries, cancellationToken);
    }

    public Task<IReadOnlyList<float[]>> EmbedDocumentsAsync(
        IReadOnlyList<EmbeddingInput> inputs,
        CancellationToken cancellationToken = default)
    {
        if (!UsesGeminiEmbedding2)
        {
            return EmbedBatchAsync(inputs.Select(input => input.Text).ToList(), cancellationToken);
        }

        var documents = inputs.Select(input =>
        {
            var images = input.Images ?? [];
            var text = images.Count == 0 && !string.IsNullOrWhiteSpace(input.Title)
                ? $"title: {input.Title} | text: {input.Text}"
                : input.Text;
            return input with { Text = text };
        }).ToList();

        return EmbedGeminiEmbedding2Async(documents, cancellationToken);
    }

    private bool UsesGeminiEmbedding2
    {
        get
        {
            var model = options.Embedding.Model.Trim();
            if (model.StartsWith("models/", StringComparison.OrdinalIgnoreCase))
            {
                model = model["models/".Length..];
            }

            return string.Equals(model, "gemini-embedding-2", StringComparison.OrdinalIgnoreCase);
        }
    }

    private async Task<IReadOnlyList<float[]>> EmbedOpenAiCompatibleAsync(
        IReadOnlyList<string> inputs,
        CancellationToken cancellationToken)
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

    private async Task<IReadOnlyList<float[]>> EmbedGeminiEmbedding2Async(
        IReadOnlyList<EmbeddingInput> inputs,
        CancellationToken cancellationToken)
    {
        if (inputs.Count == 0)
        {
            return [];
        }

        EnsureConfigured(options.Embedding, "RAG_EMBEDDING_API_KEY / RAG_CHAT_API_KEY");

        using var concurrency = new SemaphoreSlim(4);
        var tasks = inputs.Select(async input =>
        {
            await concurrency.WaitAsync(cancellationToken);
            try
            {
                return await EmbedGeminiEmbedding2InputAsync(input, cancellationToken);
            }
            finally
            {
                concurrency.Release();
            }
        });

        return await Task.WhenAll(tasks);
    }

    private async Task<float[]> EmbedGeminiEmbedding2InputAsync(
        EmbeddingInput input,
        CancellationToken cancellationToken)
    {
        var imageGroups = (input.Images ?? []).Chunk(6).ToList();
        if (imageGroups.Count == 0)
        {
            imageGroups.Add([]);
        }

        var vectors = new List<float[]>(imageGroups.Count);
        foreach (var imageGroup in imageGroups)
        {
            var parts = new List<object> { new { text = input.Text } };
            parts.AddRange(imageGroup.Select(image => (object)new
            {
                inlineData = new
                {
                    mimeType = image.MimeType,
                    data = Convert.ToBase64String(image.Bytes)
                }
            }));

            var model = options.Embedding.Model.Trim();
            if (model.StartsWith("models/", StringComparison.OrdinalIgnoreCase))
            {
                model = model["models/".Length..];
            }

            var endpoint = new Uri(options.Embedding.BaseUrl, UriKind.Absolute);
            var apiVersion = endpoint.AbsolutePath
                .Split('/', StringSplitOptions.RemoveEmptyEntries)
                .FirstOrDefault(segment => segment is "v1" or "v1beta")
                ?? "v1beta";
            var url = $"{endpoint.GetLeftPart(UriPartial.Authority)}/{apiVersion}/models/{Uri.EscapeDataString(model)}:embedContent";

            using var request = new HttpRequestMessage(HttpMethod.Post, url);
            request.Headers.Add("x-goog-api-key", options.Embedding.ApiKey);
            request.Content = new StringContent(
                JsonSerializer.Serialize(new
                {
                    model = $"models/{model}",
                    content = new { parts }
                }, JsonOptions),
                Encoding.UTF8,
                "application/json");

            using var response = await httpClient.SendAsync(request, cancellationToken);
            var body = await response.Content.ReadAsStringAsync(cancellationToken);
            if (!response.IsSuccessStatusCode)
            {
                throw new InvalidOperationException(
                    $"Gemini embedding request to '{url}' failed ({(int)response.StatusCode}): {Truncate(body, 600)}");
            }

            var parsed = JsonSerializer.Deserialize<GeminiEmbeddingResponse>(body, JsonOptions)
                ?? throw new InvalidOperationException("Gemini embedding response was empty.");
            var vector = parsed.Embedding?.Values ?? parsed.Embeddings?.FirstOrDefault()?.Values;
            if (vector is null || vector.Length == 0 || vector.Any(value => !float.IsFinite(value)))
            {
                throw new InvalidOperationException("Gemini embedding response contained no valid vector values.");
            }

            vectors.Add(vector);
        }

        if (vectors.Select(vector => vector.Length).Distinct().Count() != 1)
        {
            throw new InvalidOperationException("Gemini returned inconsistent vector dimensions for a document.");
        }

        if (vectors.Count == 1)
        {
            return vectors[0];
        }

        var averaged = new float[vectors[0].Length];
        foreach (var vector in vectors)
        {
            for (var i = 0; i < vector.Length; i++)
            {
                averaged[i] += vector[i] / vectors.Count;
            }
        }

        return averaged;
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

    private sealed class GeminiEmbeddingResponse
    {
        [JsonPropertyName("embedding")]
        public GeminiEmbeddingValue? Embedding { get; set; }

        [JsonPropertyName("embeddings")]
        public List<GeminiEmbeddingValue>? Embeddings { get; set; }
    }

    private sealed class GeminiEmbeddingValue
    {
        [JsonPropertyName("values")]
        public float[] Values { get; set; } = [];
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

        EnsureConfigured(options.Chat, "RAG_CHAT_API_KEY");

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

        var url = $"{options.Chat.BaseUrl.TrimEnd('/')}/chat/completions";
        var payload = new
        {
            model = options.Chat.Model,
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

        return await SendChatCompletionAsync(url, options.Chat.ApiKey, payload, cancellationToken);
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
