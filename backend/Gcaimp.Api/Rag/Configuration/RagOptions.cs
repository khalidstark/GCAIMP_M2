using System.Security.Cryptography;
using System.Text;

namespace Gcaimp.Api.Rag.Configuration;

public sealed record ProviderEndpointOptions(
    string BaseUrl,
    string ApiKey,
    string Model);

public sealed class RagOptions
{
    public const string DefaultGeminiBaseUrl = "https://generativelanguage.googleapis.com/v1beta/openai/";
    public const string DefaultChatModel = "gemini-2.5-flash";
    public const string DefaultEmbeddingModel = "gemini-embedding-001";

    public ProviderEndpointOptions Chat { get; init; } = new(DefaultGeminiBaseUrl, string.Empty, DefaultChatModel);
    public ProviderEndpointOptions Embedding { get; init; } = new(DefaultGeminiBaseUrl, string.Empty, DefaultEmbeddingModel);
    public bool EnableImageExtraction { get; init; } = true;

    public static RagOptions FromEnvironment(IConfiguration? configuration = null)
    {
        string? Read(string key) =>
            Environment.GetEnvironmentVariable(key) is { Length: > 0 } envVal
                ? envVal
                : configuration?[key];

        var chatBaseUrl = FirstNonEmpty(Read("RAG_CHAT_BASE_URL"), DefaultGeminiBaseUrl);
        var chatApiKey = FirstNonEmpty(Read("RAG_CHAT_API_KEY"), string.Empty);
        var chatModel = FirstNonEmpty(Read("RAG_CHAT_MODEL"), DefaultChatModel);

        var embeddingBaseUrl = FirstNonEmpty(Read("RAG_EMBEDDING_BASE_URL"), chatBaseUrl);
        var embeddingApiKey = FirstNonEmpty(Read("RAG_EMBEDDING_API_KEY"), chatApiKey);
        var embeddingModel = FirstNonEmpty(Read("RAG_EMBEDDING_MODEL"), DefaultEmbeddingModel);

        var enableImageExtraction = !bool.TryParse(Read("RAG_ENABLE_IMAGE_EXTRACTION"), out var parsedImg) || parsedImg;

        return new RagOptions
        {
            Chat = new ProviderEndpointOptions(chatBaseUrl, chatApiKey, chatModel),
            Embedding = new ProviderEndpointOptions(embeddingBaseUrl, embeddingApiKey, embeddingModel),
            EnableImageExtraction = enableImageExtraction
        };
    }

    private static string FirstNonEmpty(params string?[] candidates)
    {
        foreach (var candidate in candidates)
        {
            if (!string.IsNullOrWhiteSpace(candidate))
            {
                return candidate.Trim();
            }
        }

        return string.Empty;
    }
}

public static class EmbeddingModelIdentity
{
    public static string Create(ProviderEndpointOptions embedding)
    {
        var identity = $"{embedding.BaseUrl.Trim().TrimEnd('/')}\n{embedding.Model.Trim()}";
        return Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(identity))).ToLowerInvariant();
    }
}
