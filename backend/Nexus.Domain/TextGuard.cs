namespace Nexus.Domain;

/// <summary>Shared string-length helper ensuring composite audit notes never exceed SQL Server column bounds.</summary>
public static class TextGuard
{
    /// <summary>Returns <paramref name="value"/> trimmed to at most <paramref name="maxLength"/> characters.</summary>
    public static string Truncate(string? value, int maxLength)
    {
        if (string.IsNullOrEmpty(value) || value.Length <= maxLength)
            return value ?? "";
        return maxLength <= 3 ? value[..maxLength] : string.Concat(value.AsSpan(0, maxLength - 3), "...");
    }
}
