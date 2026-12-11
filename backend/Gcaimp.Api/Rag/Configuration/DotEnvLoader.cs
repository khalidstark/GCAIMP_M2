namespace Gcaimp.Api.Rag.Configuration;

/// <summary>
/// Loads key-value pairs from .env files into process environment variables
/// without overwriting already-configured OS environment variables.
/// </summary>
public static class DotEnvLoader
{
    public static void LoadFromDefaultLocations(string contentRootPath)
    {
        var candidates = new List<string>();
        var current = new DirectoryInfo(contentRootPath);
        for (var i = 0; i < 4 && current is not null; i++)
        {
            candidates.Add(Path.Combine(current.FullName, ".env"));
            current = current.Parent;
        }

        // Load nearest first; existing OS env vars or already-loaded keys are never overwritten.
        foreach (var path in candidates.Where(File.Exists))
        {
            foreach (var (key, value) in ParseFile(path))
            {
                if (string.IsNullOrEmpty(Environment.GetEnvironmentVariable(key)))
                {
                    Environment.SetEnvironmentVariable(key, value);
                }
            }
        }
    }

    public static IReadOnlyDictionary<string, string> ParseFile(string path)
    {
        var values = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var rawLine in File.ReadLines(path))
        {
            var line = rawLine.Trim();
            if (string.IsNullOrEmpty(line) || line.StartsWith('#'))
            {
                continue;
            }

            if (line.StartsWith("export ", StringComparison.Ordinal))
            {
                line = line["export ".Length..].TrimStart();
            }

            var eqIndex = line.IndexOf('=');
            if (eqIndex <= 0)
            {
                continue;
            }

            var key = line[..eqIndex].Trim();
            var value = line[(eqIndex + 1)..].Trim();

            if (value.Length >= 2 &&
                ((value.StartsWith('"') && value.EndsWith('"')) ||
                 (value.StartsWith('\'') && value.EndsWith('\''))))
            {
                value = value[1..^1];
            }

            values[key] = value;
        }

        return values;
    }
}
