using System.Data;
using Gcaimp.Api.Data;
using Microsoft.Data.SqlClient;

namespace Gcaimp.Api.Services;

/// <summary>
/// Sends the "decision made on your proposal / initiative" notification (Component 5, Notifications a).
/// Any controller that records a decision calls NotifyDecisionAsync right after the decision succeeds.
/// </summary>
public sealed class NotificationService(ISqlExecutor sqlExecutor)
{
    public async Task<SqlExecutionResult?> NotifyDecisionAsync(
        string itemType,
        int itemId,
        string decision,
        CancellationToken cancellationToken = default)
    {
        var ownerQuery = itemType == "Proposal"
            ? "SELECT ProposerID FROM dbo.Modification_Proposal WHERE ProposalID = @ItemID"
            : "SELECT SubmitterID FROM dbo.Innovation_Initiative WHERE InitiativeID = @ItemID";

        var ownerId = await sqlExecutor.ExecuteScalarAsync<int?>(
            ownerQuery,
            [new SqlParameter("@ItemID", itemId)],
            CommandType.Text,
            cancellationToken);

        if (ownerId is null)
        {
            return null;
        }

        return await sqlExecutor.ExecuteWithResultAsync(
            "dbo.NotifyApprovalDecision",
            [
                new SqlParameter("@MemberID", ownerId.Value),
                new SqlParameter("@ItemType", itemType),
                new SqlParameter("@ItemID", itemId),
                new SqlParameter("@Decision", decision)
            ],
            CommandType.StoredProcedure,
            cancellationToken);
    }
}
