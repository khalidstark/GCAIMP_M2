using Gcaimp.Api.Data;
using Gcaimp.Api.Rag.Models;

namespace Gcaimp.Api.Rag.VectorStore;

public interface IVectorIndexService
{
    Task UpsertChunksAsync(
        IReadOnlyList<IndexedChunkPoint> chunks,
        CancellationToken cancellationToken = default);

    Task UpsertChunksAsync(
        IReadOnlyList<IndexedChunkPoint> chunks,
        ISqlExecutor transactionExecutor,
        CancellationToken cancellationToken = default);

    Task<IReadOnlyList<VectorSearchHit>> SearchAsync(
        string courseCode,
        float[] queryVector,
        IReadOnlyCollection<string> categories,
        int? maxLectureNumber = null,
        int limit = 8,
        CancellationToken cancellationToken = default,
        IReadOnlyCollection<int>? materialIds = null);

    Task DeleteByMaterialAsync(
        int materialId,
        CancellationToken cancellationToken = default);

    Task DeleteByMaterialAsync(
        int materialId,
        ISqlExecutor transactionExecutor,
        CancellationToken cancellationToken = default);
}
