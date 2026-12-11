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
    public ProviderEndpointOptions Vision { get; init; } = new(DefaultGeminiBaseUrl, string.Empty, DefaultChatModel);
    public ProviderEndpointOptions Embedding { get; init; } = new(DefaultGeminiBaseUrl, string.Empty, DefaultEmbeddingModel);
    public bool EnableImageExtraction { get; init; } = true;

    public string QdrantHost { get; init; } = "localhost";
    public int QdrantPort { get; init; } = 6334;
    public string QdrantCollectionPrefix { get; init; } = "gcaimp_material_chunks";

    public static RagOptions FromEnvironment(IConfiguration? configuration = null)
    {
        string? Read(string key) =>
            Environment.GetEnvironmentVariable(key) is { Length: > 0 } envVal
                ? envVal
                : configuration?[key];

        var chatBaseUrl = FirstNonEmpty(Read("RAG_CHAT_BASE_URL"), DefaultGeminiBaseUrl);
        var chatApiKey = FirstNonEmpty(Read("RAG_CHAT_API_KEY"), string.Empty);
        var chatModel = FirstNonEmpty(Read("RAG_CHAT_MODEL"), DefaultChatModel);

        var visionBaseUrl = FirstNonEmpty(Read("RAG_VISION_BASE_URL"), chatBaseUrl);
        var visionApiKey = FirstNonEmpty(Read("RAG_VISION_API_KEY"), chatApiKey);
        var visionModel = FirstNonEmpty(Read("RAG_VISION_MODEL"), chatModel);

        var embeddingBaseUrl = FirstNonEmpty(Read("RAG_EMBEDDING_BASE_URL"), chatBaseUrl);
        var embeddingApiKey = FirstNonEmpty(Read("RAG_EMBEDDING_API_KEY"), chatApiKey);
        var embeddingModel = FirstNonEmpty(Read("RAG_EMBEDDING_MODEL"), DefaultEmbeddingModel);

        var enableImageExtraction = !bool.TryParse(Read("RAG_ENABLE_IMAGE_EXTRACTION"), out var parsedImg) || parsedImg;
        var qdrantHost = FirstNonEmpty(Read("QDRANT_HOST"), "localhost");
        var qdrantPort = int.TryParse(Read("QDRANT_PORT"), out var parsedPort) && parsedPort > 0 ? parsedPort : 6334;
        var collectionPrefix = FirstNonEmpty(Read("QDRANT_COLLECTION_PREFIX"), "gcaimp_material_chunks");

        return new RagOptions
        {
            Chat = new ProviderEndpointOptions(chatBaseUrl, chatApiKey, chatModel),
            Vision = new ProviderEndpointOptions(visionBaseUrl, visionApiKey, visionModel),
            Embedding = new ProviderEndpointOptions(embeddingBaseUrl, embeddingApiKey, embeddingModel),
            EnableImageExtraction = enableImageExtraction,
            QdrantHost = qdrantHost,
            QdrantPort = qdrantPort,
            QdrantCollectionPrefix = collectionPrefix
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
