namespace OnlineBalancers;

public static class OnlineSession
{
    public const string HeaderName = "X-Potok-Online-Session";
    private const int MaxLength = 128;

    public static string? Read(HttpRequest request)
    {
        if (!request.Headers.TryGetValue(HeaderName, out var values) || values.Count == 0)
            return null;
        if (values.Count != 1)
            throw new ProviderException("Online session header must contain one value.");

        var value = values[0]?.Trim();
        if (string.IsNullOrEmpty(value) || value.Length > MaxLength ||
            value.Any(character => !char.IsAsciiLetterOrDigit(character) && character is not ('-' or '_' or '.')))
            throw new ProviderException("Online session id is invalid.");
        return value;
    }
}
