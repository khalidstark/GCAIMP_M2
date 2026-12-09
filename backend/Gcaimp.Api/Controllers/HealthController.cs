using Gcaimp.Api.Data;
using Microsoft.AspNetCore.Mvc;

namespace Gcaimp.Api.Controllers;

[ApiController]
[Route("api/[controller]")]
public sealed class HealthController(ISqlExecutor sqlExecutor) : ControllerBase
{
    /// <summary>
    /// Reports API availability and checks whether the GCAIMP SQL Server database is reachable.
    /// </summary>
    [HttpGet]
    public async Task<IActionResult> Get(CancellationToken cancellationToken)
    {
        try
        {
            var databaseName = await sqlExecutor.ExecuteScalarAsync<string>(
                "SELECT DB_NAME()",
                cancellationToken: cancellationToken);

            return Ok(new
            {
                status = "ok",
                service = "Gcaimp.Api",
                databaseConnected = true,
                databaseName
            });
        }
        catch (Exception ex)
        {
            return Ok(new
            {
                status = "degraded",
                service = "Gcaimp.Api",
                databaseConnected = false,
                databaseError = ex.Message
            });
        }
    }
}
