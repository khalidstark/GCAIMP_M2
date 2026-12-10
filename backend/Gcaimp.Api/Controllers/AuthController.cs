using System.Data;
using System.Security.Claims;
using Gcaimp.Api.Auth;
using Gcaimp.Api.Data;
using Gcaimp.Api.Models;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Data.SqlClient;

namespace Gcaimp.Api.Controllers;

[ApiController]
[Route("api/[controller]")]
public sealed class AuthController(
    AuthService authService,
    ISqlExecutor sqlExecutor,
    IWebHostEnvironment environment) : ControllerBase
{
    private const long MaxAvatarBytes = 2 * 1024 * 1024;
    private static readonly HashSet<string> AllowedAvatarExtensions = new(StringComparer.OrdinalIgnoreCase)
    {
        ".jpg", ".jpeg", ".png", ".webp"
    };

    [AllowAnonymous]
    [HttpPost("register-admin")]
    public async Task<IActionResult> RegisterAdmin(
        [FromBody] RegisterAdminRequest request,
        CancellationToken cancellationToken)
    {
        var (snapshot, error) = await authService.RegisterSystemAdminAsync(request, cancellationToken);
        if (error is not null || snapshot is null)
        {
            return BadRequest(error ?? new ApiErrorResponse(
                "Registration failed.",
                "Unable to create System Admin account.",
                "Verify all required fields and try again."));
        }

        await HttpContext.SignInAsync(
            CookieAuthenticationDefaults.AuthenticationScheme,
            AuthService.BuildPrincipal(snapshot));

        return Created("/api/auth/me", snapshot);
    }

    [AllowAnonymous]
    [HttpPost("login")]
    public async Task<IActionResult> Login(
        [FromBody] LoginRequest request,
        CancellationToken cancellationToken)
    {
        var (snapshot, error) = await authService.LoginAsync(request, cancellationToken);
        if (error is not null || snapshot is null)
        {
            return Unauthorized(error ?? new ApiErrorResponse(
                "Sign in failed.",
                "Invalid credentials.",
                "Check your email and password and try again."));
        }

        await HttpContext.SignInAsync(
            CookieAuthenticationDefaults.AuthenticationScheme,
            AuthService.BuildPrincipal(snapshot));

        return Ok(snapshot);
    }

    [Authorize]
    [HttpPost("logout")]
    public async Task<IActionResult> Logout()
    {
        await HttpContext.SignOutAsync(CookieAuthenticationDefaults.AuthenticationScheme);
        return Ok(new { message = "Signed out successfully." });
    }

    [Authorize]
    [HttpGet("me")]
    public async Task<IActionResult> Me(CancellationToken cancellationToken)
    {
        if (!TryGetCurrentMemberId(out var memberId))
        {
            return Unauthorized(new ApiErrorResponse(
                "Session invalid.",
                "No valid member identity was found in the current session.",
                "Sign in again to continue."));
        }

        var snapshot = await authService.GetOrLoadSnapshotAsync(memberId, cancellationToken);
        if (snapshot is null)
        {
            return Unauthorized(new ApiErrorResponse(
                "Session invalid.",
                "Your member account no longer exists.",
                "Sign in again with a valid account."));
        }

        return Ok(snapshot);
    }

    [Authorize]
    [HttpPost("profile-picture")]
    public async Task<IActionResult> UploadProfilePicture(
        IFormFile? file,
        CancellationToken cancellationToken)
    {
        if (!TryGetCurrentMemberId(out var memberId))
        {
            return Unauthorized();
        }

        if (file is null || file.Length == 0)
        {
            return BadRequest(new ApiErrorResponse(
                "Upload failed.",
                "No image file was provided.",
                "Choose a .jpg, .jpeg, .png, or .webp image up to 2 MB and try again."));
        }

        if (file.Length > MaxAvatarBytes)
        {
            return BadRequest(new ApiErrorResponse(
                "Upload failed.",
                "File exceeds the 2 MB maximum size.",
                "Resize or compress your image below 2 MB and try again."));
        }

        var extension = Path.GetExtension(file.FileName);
        if (string.IsNullOrWhiteSpace(extension) || !AllowedAvatarExtensions.Contains(extension))
        {
            return BadRequest(new ApiErrorResponse(
                "Upload failed.",
                $"Unsupported file type '{extension}'.",
                "Upload an image with extension .jpg, .jpeg, .png, or .webp."));
        }

        var webRoot = environment.WebRootPath ?? Path.Combine(environment.ContentRootPath, "wwwroot");
        var avatarsDir = Path.Combine(webRoot, "uploads", "avatars");
        Directory.CreateDirectory(avatarsDir);

        var fileName = $"member-{memberId}-{Guid.NewGuid():N}{extension.ToLowerInvariant()}";
        var filePath = Path.Combine(avatarsDir, fileName);

        await using (var stream = System.IO.File.Create(filePath))
        {
            await file.CopyToAsync(stream, cancellationToken);
        }

        var relativeUrl = $"/uploads/avatars/{fileName}";
        await sqlExecutor.ExecuteAsync(
            "UPDATE dbo.User_Account SET ProfilePictureUrl = @Url WHERE MemberID = @MemberID",
            [
                new SqlParameter("@Url", relativeUrl),
                new SqlParameter("@MemberID", memberId)
            ],
            CommandType.Text,
            cancellationToken);

        authService.InvalidateMember(memberId);
        return Ok(new { profilePictureUrl = relativeUrl });
    }

    private bool TryGetCurrentMemberId(out int memberId)
    {
        var raw = User.FindFirstValue(ClaimTypes.NameIdentifier);
        return int.TryParse(raw, out memberId);
    }
}
