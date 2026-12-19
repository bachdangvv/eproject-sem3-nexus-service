using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using Nexus.Domain;

namespace Nexus.Application;

/// <summary>Generates normalized, collision-safe customer portal usernames and cryptographically random temporary passwords.</summary>
public static class CustomerCredentialGenerator
{
    private const int MaxUsernameLength = 40;
    private const int MaxBaseSlugLength = 32;
    private const string UpperChars = "ABCDEFGHJKLMNPQRSTUVWXYZ";
    private const string LowerChars = "abcdefghijkmnopqrstuvwxyz";
    private const string DigitChars = "23456789";
    private const string SymbolChars = "!@#$%&*";
    private const string AllPasswordChars = UpperChars + LowerChars + DigitChars + SymbolChars;
    private const string RandomSuffixAlphabet = "abcdefghijkmnopqrstuvwxyz0123456789";

    /// <summary>
    /// Converts a customer display name (including Vietnamese diacritics and đ/Đ) into a lowercase ASCII username slug
    /// matching ^[a-z0-9._-]{3,40}$ and never matching reserved CUS-&lt;number&gt; codes.
    /// </summary>
    public static string BuildBaseUsername(string? customerName, string? phone)
    {
        var decomposed = (customerName ?? string.Empty).Trim().Normalize(NormalizationForm.FormD);
        var sb = new StringBuilder(decomposed.Length);
        var lastWasDot = true;

        foreach (var ch in decomposed)
        {
            if (CharUnicodeInfo.GetUnicodeCategory(ch) == UnicodeCategory.NonSpacingMark)
                continue;

            var mapped = ch is 'đ' or 'Đ' ? 'd' : char.ToLowerInvariant(ch);
            if (mapped is >= 'a' and <= 'z' or >= '0' and <= '9')
            {
                sb.Append(mapped);
                lastWasDot = false;
            }
            else if (!lastWasDot)
            {
                sb.Append('.');
                lastWasDot = true;
            }
        }

        var slug = sb.ToString().Trim('.');
        if (slug.Length < 3)
        {
            var digits = ExtractLastDigits(phone, 4);
            slug = slug.Length > 0 ? $"{slug}.{digits}" : $"member.{digits}";
        }

        if (ReservedUsernames.IsReservedCustomerCode(slug))
            slug = $"member.{slug}";

        if (slug.Length > MaxBaseSlugLength)
            slug = slug[..MaxBaseSlugLength].TrimEnd('.');

        if (slug.Length < 3)
            slug = $"member.{ExtractLastDigits(phone, 4)}";

        if (ReservedUsernames.IsReservedCustomerCode(slug))
            slug = $"u.{slug}";

        return slug;
    }

    /// <summary>Derives the Nth deduplicated username candidate (attempt 0 = base, 1..9 = .2..10, 10+ = random suffix).</summary>
    public static string BuildCandidateUsername(string baseSlug, int attempt)
    {
        if (attempt <= 0)
            return baseSlug.Length <= MaxUsernameLength ? baseSlug : baseSlug[..MaxUsernameLength].TrimEnd('.');

        string suffix;
        if (attempt <= 9)
        {
            suffix = (attempt + 1).ToString(CultureInfo.InvariantCulture);
        }
        else
        {
            Span<char> randomChars = stackalloc char[6];
            for (var i = 0; i < randomChars.Length; i++)
                randomChars[i] = RandomSuffixAlphabet[RandomNumberGenerator.GetInt32(RandomSuffixAlphabet.Length)];
            suffix = new string(randomChars);
        }

        var maxPrefix = MaxUsernameLength - 1 - suffix.Length;
        var prefix = baseSlug.Length > maxPrefix ? baseSlug[..maxPrefix].TrimEnd('.') : baseSlug;
        if (prefix.Length == 0) prefix = "member";
        var candidate = $"{prefix}.{suffix}";
        if (ReservedUsernames.IsReservedCustomerCode(candidate))
            candidate = $"m.{candidate}"[..Math.Min(MaxUsernameLength, candidate.Length + 2)].TrimEnd('.');

        return candidate;
    }

    /// <summary>Generates a 14-char cryptographically random password containing upper, lower, digit, and safe symbol (!@#$%&amp;*).</summary>
    public static string GenerateTemporaryPassword(int length = 14)
    {
        if (length < 12 || length > 128)
            throw new ArgumentOutOfRangeException(nameof(length), "Temporary password length must be between 12 and 128 characters.");

        var chars = new char[length];
        chars[0] = UpperChars[RandomNumberGenerator.GetInt32(UpperChars.Length)];
        chars[1] = LowerChars[RandomNumberGenerator.GetInt32(LowerChars.Length)];
        chars[2] = DigitChars[RandomNumberGenerator.GetInt32(DigitChars.Length)];
        chars[3] = SymbolChars[RandomNumberGenerator.GetInt32(SymbolChars.Length)];

        for (var i = 4; i < length; i++)
            chars[i] = AllPasswordChars[RandomNumberGenerator.GetInt32(AllPasswordChars.Length)];

        for (var i = length - 1; i > 0; i--)
        {
            var j = RandomNumberGenerator.GetInt32(i + 1);
            (chars[i], chars[j]) = (chars[j], chars[i]);
        }

        return new string(chars);
    }

    private static string ExtractLastDigits(string? phone, int count)
    {
        if (string.IsNullOrEmpty(phone)) return "0000";
        var sb = new StringBuilder(phone.Length);
        foreach (var ch in phone)
        {
            if (char.IsAsciiDigit(ch))
                sb.Append(ch);
        }

        if (sb.Length == 0) return "0000";
        var all = sb.ToString();
        return all.Length >= count ? all[^count..] : all.PadLeft(count, '0');
    }
}
