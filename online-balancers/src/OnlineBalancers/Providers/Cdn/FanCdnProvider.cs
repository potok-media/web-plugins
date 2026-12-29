using System.Globalization;
using System.Net;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.Extensions.Caching.Memory;

namespace OnlineBalancers.Providers;

// https://github.com/lampac-nextgen/lampac/tree/f8001bb0d76ca9314c9279b09129a39aab7ca3e6/Modules/OnlineRUS/FanCDN
// The injected client must disable redirects and cookie storage: session cookies are request-scoped.
public sealed class FanCdnProvider(HttpClient http, IMemoryCache? cache = null) : ProviderBase(http, cache), IOnlineProvider
{
    private const string Site = "https://fanserial.me";
    public string Id => "fancdn";
    public string Name => "FanCDN";
    public ProviderDescriptor Descriptor => new(Id, Name, Access: "account", AuthMode: "session");

    public Task<IReadOnlyList<SourceItem>> SearchAsync(MediaQuery query, CancellationToken cancellationToken) =>
        throw AccountRequired();

    public Task<EpisodesResult> GetEpisodesAsync(SourceSelection selection, CancellationToken cancellationToken) =>
        throw AccountRequired();

    public Task<ResolvedPlayback> ResolveAsync(PlaybackSelection selection, CancellationToken cancellationToken) =>
        throw AccountRequired();

    public async Task<IReadOnlyList<SourceItem>> SearchAsync(
        MediaQuery query, ProviderRequestContext context, CancellationToken cancellationToken)
    {
        var cookie = ReadCookie(context);
        if (MovieId(query) is not { } id || await FindKey(query, id, cookie, cancellationToken) is null)
            return [];

        return [new(Id, Name, id, query.Title!.Trim(), query.OriginalTitle, query.Year, null, "HLS", null, "movie")];
    }

    public Task<EpisodesResult> GetEpisodesAsync(
        SourceSelection selection, ProviderRequestContext context, CancellationToken cancellationToken)
    {
        ReadCookie(context);
        ValidateSource(selection.Query, selection.SourceId);
        return Task.FromResult(new EpisodesResult([], 0));
    }

    public async Task<ResolvedPlayback> ResolveAsync(
        PlaybackSelection selection, ProviderRequestContext context, CancellationToken cancellationToken)
    {
        var cookie = ReadCookie(context);
        var id = selection.SourceId;
        ValidateSource(selection.Query, id);
        var key = await FindKey(selection.Query, id, cookie, cancellationToken)
            ?? throw new ProviderException("FanCDN movie not found.");
        var files = await ReadArray($"/film.php?kp={id}&key={key}", cookie, cancellationToken);
        var voices = new List<ResolvedPlaybackVoice>();
        foreach (var file in files)
        {
            if (!Uri.TryCreate(Text(file, "file"), UriKind.Absolute, out var url) ||
                url.Scheme != Uri.UriSchemeHttps || url.UserInfo.Length != 0 || url.IsLoopback ||
                !url.AbsolutePath.EndsWith(".m3u8", StringComparison.OrdinalIgnoreCase))
                continue;

            var title = Text(file, "title") ?? $"FanCDN {voices.Count + 1}";
            voices.Add(new(title, title, [new(url.AbsoluteUri, "HLS")]));
        }

        var selected = voices.FirstOrDefault(v => string.IsNullOrWhiteSpace(selection.Voice) ||
            string.Equals(v.Name, selection.Voice, StringComparison.OrdinalIgnoreCase))
            ?? throw new ProviderException("FanCDN audio track unavailable.");
        return new(selected.Qualities[0].Url, "HLS", selected.Name, Player: Name,
            Players: [new(Id, Name, voices)]);
    }

    private async Task<string?> FindKey(MediaQuery query, string id, string cookie, CancellationToken token)
    {
        var title = Uri.EscapeDataString(query.Title!.Trim());
        var hits = await ReadArray($"/engine/ajax/msearch.php?q={title}", cookie, token);
        foreach (var hit in hits)
        {
            if (!int.TryParse(Text(hit, "year"), out var year) || Math.Abs((long)year - query.Year!.Value) > 1 ||
                !(Matches(Text(hit, "title"), query.Title) || Matches(Text(hit, "original_title"), query.OriginalTitle)))
                continue;

            var path = Text(hit, "url");
            if (path is not ['/', not '/', ..] || path.Contains('\\') || path.Any(char.IsControl))
                continue;

            var page = await GetStringAsync(Request(path, cookie), token);
            var match = Regex.Match(page, """src=["']/movies/([0-9]+)\?key=([^"'&\s]+)""",
                RegexOptions.IgnoreCase, TimeSpan.FromSeconds(1));
            if (match.Success && match.Groups[1].Value == id)
                return Uri.EscapeDataString(Uri.UnescapeDataString(match.Groups[2].Value));
        }
        return null;
    }

    private async Task<JsonElement[]> ReadArray(string path, string cookie, CancellationToken token)
    {
        try { return await GetJsonAsync<JsonElement[]>(Request(path, cookie), token); }
        catch (JsonException) { throw new ProviderException("Unexpected FanCDN response. Check your session."); }
    }

    private static HttpRequestMessage Request(string path, string cookie)
    {
        var request = Get(Site + path);
        request.Headers.Add("Cookie", cookie);
        return request;
    }

    private static string? Text(JsonElement item, string name) =>
        item.ValueKind == JsonValueKind.Object && item.TryGetProperty(name, out var value) &&
        value.ValueKind is JsonValueKind.String or JsonValueKind.Number ? value.ToString().Trim() : null;

    private static bool Matches(string? hit, string? title) =>
        !string.IsNullOrWhiteSpace(title) && string.Equals(WebUtility.HtmlDecode(hit), title.Trim(), StringComparison.OrdinalIgnoreCase);

    private static string? MovieId(MediaQuery query) =>
        (string.IsNullOrWhiteSpace(query.Type) || query.Type.Equals("movie", StringComparison.OrdinalIgnoreCase)) &&
        query.Year > 0 && !string.IsNullOrWhiteSpace(query.Title)
            ? query.GetNumericIdentifier(MediaIdentifierTypes.Kinopoisk)?.ToString(CultureInfo.InvariantCulture)
            : null;

    private static void ValidateSource(MediaQuery query, string id)
    {
        if (string.IsNullOrEmpty(id) || MovieId(query) != id)
            throw new ProviderException("Invalid FanCDN movie selection.");
    }

    private string ReadCookie(ProviderRequestContext context)
    {
        var values = context.RequireAccount(Id, "cookie");
        if (!values.TryGetValue("cookie", out var cookie) || string.IsNullOrWhiteSpace(cookie) ||
            cookie.Any(char.IsControl) || !cookie.Contains('='))
            throw AccountRequired();
        return cookie;
    }

    private static ProviderException AccountRequired() => new("FanCDN requires your own session cookie.");
}
