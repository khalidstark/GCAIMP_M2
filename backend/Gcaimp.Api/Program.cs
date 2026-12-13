using System.Security.Claims;
using Gcaimp.Api.Auth;
using Gcaimp.Api.Data;
using Gcaimp.Api.Models;
using Gcaimp.Api.Services;
using Gcaimp.Api.Rag.Clients;
using Gcaimp.Api.Rag.Configuration;
using Gcaimp.Api.Rag.Evaluation;
using Gcaimp.Api.Rag.Ingestion;
using Gcaimp.Api.Rag.VectorStore;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.HttpOverrides;

var builder = WebApplication.CreateBuilder(args);

DotEnvLoader.LoadFromDefaultLocations(builder.Environment.ContentRootPath);
var ragOptions = RagOptions.FromEnvironment(builder.Configuration);

var allowedOrigins = builder.Configuration.GetSection("Cors:AllowedOrigins").Get<string[]>()
    ?? ["http://localhost:5173"];

builder.Services.AddCors(options =>
{
    options.AddPolicy("Frontend", policy =>
    {
        policy.WithOrigins(allowedOrigins)
            .AllowAnyHeader()
            .AllowAnyMethod()
            .AllowCredentials();
    });
});

builder.Services.AddMemoryCache();
builder.Services.AddSingleton<ISqlExecutor, SqlExecutor>();
builder.Services.AddSingleton<AuthService>();
builder.Services.AddSingleton<NotificationService>();
builder.Services.AddSingleton<OutcomeService>();
builder.Services.AddHostedService<AuthSeedHostedService>();

builder.Services.AddSingleton(ragOptions);
builder.Services.AddHttpClient<IEmbeddingClient, OpenAiCompatibleEmbeddingClient>(client =>
{
    client.Timeout = TimeSpan.FromMinutes(2);
});
builder.Services.AddHttpClient<ILlmClient, OpenAiCompatibleLlmClient>(client =>
{
    client.Timeout = TimeSpan.FromMinutes(3);
});
builder.Services.AddSingleton<DocumentTextExtractor>();
builder.Services.AddSingleton<TextChunker>();
builder.Services.AddSingleton<IVectorIndexService, SqlServerVectorIndexService>();
builder.Services.AddScoped<MaterialIngestionService>();
builder.Services.AddScoped<CurriculumRagEvaluator>();

builder.Services.AddAuthentication(CookieAuthenticationDefaults.AuthenticationScheme)
    .AddCookie(options =>
    {
        options.Cookie.Name = "gcaimp.session";
        options.Cookie.HttpOnly = true;
        options.Cookie.SameSite = SameSiteMode.Lax;
        options.Cookie.SecurePolicy = CookieSecurePolicy.SameAsRequest;
        options.ExpireTimeSpan = TimeSpan.FromHours(8);
        options.SlidingExpiration = true;

        options.Events = new CookieAuthenticationEvents
        {
            OnRedirectToLogin = context =>
            {
                context.Response.StatusCode = StatusCodes.Status401Unauthorized;
                return context.Response.WriteAsJsonAsync(new ApiErrorResponse(
                    "Authentication required.",
                    "You are not signed in or your session expired.",
                    "Sign in to continue."));
            },
            OnRedirectToAccessDenied = context =>
            {
                context.Response.StatusCode = StatusCodes.Status403Forbidden;
                return context.Response.WriteAsJsonAsync(new ApiErrorResponse(
                    "Access denied.",
                    "Your current role does not have permission for this action.",
                    "Sign in with an authorized role or ask a System Admin for access."));
            },
            OnValidatePrincipal = async context =>
            {
                var rawId = context.Principal?.FindFirstValue(ClaimTypes.NameIdentifier);
                if (!int.TryParse(rawId, out var memberId))
                {
                    context.RejectPrincipal();
                    await context.HttpContext.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
                    return;
                }

                var authService = context.HttpContext.RequestServices.GetRequiredService<AuthService>();
                var snapshot = await authService.GetOrLoadSnapshotAsync(memberId, context.HttpContext.RequestAborted);

                if (snapshot is null || !string.Equals(snapshot.AccountStatus, "Active", StringComparison.OrdinalIgnoreCase))
                {
                    context.RejectPrincipal();
                    await context.HttpContext.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
                    return;
                }

                var currentRoles = context.Principal!.FindAll(ClaimTypes.Role)
                    .Select(c => c.Value)
                    .OrderBy(r => r, StringComparer.Ordinal);

                var latestRoles = snapshot.Roles.OrderBy(r => r, StringComparer.Ordinal);

                if (!currentRoles.SequenceEqual(latestRoles, StringComparer.Ordinal))
                {
                    context.ReplacePrincipal(AuthService.BuildPrincipal(snapshot));
                    context.ShouldRenew = true;
                }
            }
        };
    });

builder.Services.AddAuthorization();
builder.Services.Configure<ForwardedHeadersOptions>(options =>
{
    options.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
    options.KnownIPNetworks.Clear();
    options.KnownProxies.Clear();
});
builder.Services.AddControllers();
builder.Services.AddOpenApi();

var app = builder.Build();

var webRoot = app.Environment.WebRootPath ?? Path.Combine(app.Environment.ContentRootPath, "wwwroot");
Directory.CreateDirectory(webRoot);

app.UseForwardedHeaders();

if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();
}
else if (app.Configuration.GetValue("HttpsRedirection:Enabled", true))
{
    app.UseHttpsRedirection();
}

app.UseStaticFiles();
app.UseCors("Frontend");
app.UseAuthentication();
app.UseAuthorization();
app.MapControllers();

app.Run();
