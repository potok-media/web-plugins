using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace OnlineBalancers.Providers;

internal static class GeoParsing
{
    public const string Voice = "Грузинский";

    public static string SearchTerm(MediaQuery query) =>
        Uri.EscapeDataString((string.IsNullOrWhiteSpace(query.OriginalTitle) ? query.Title : query.OriginalTitle)?.Trim() ?? "");

    public static string DleSearch(string host, string term) =>
        $"{host}/index.php?do=search&subaction=search&search_start=0&full_search=0&story={term}";

    public static IEnumerable<string> Cards(string html, string css) =>
        Regex.Split(html, $@"<div\b[^>]*\bclass\s*=\s*['""]{css}['""][^>]*>",
            RegexOptions.IgnoreCase, TimeSpan.FromSeconds(1)).Skip(1);

    public static string Text(string html, string pattern) =>
        WebUtility.HtmlDecode(Regex.Match(html, pattern, RegexOptions.IgnoreCase, TimeSpan.FromSeconds(1))
            .Groups[1].Value).Trim();

    public static int? Number(string? title) =>
        int.TryParse(Text(title ?? "", @"(\d+)"), out var n) && n > 0 ? n : null;

    public static string? Path(string host, string link)
    {
        if (string.IsNullOrWhiteSpace(link) || !Uri.TryCreate(new Uri(host), link, out var uri)
            || uri.Scheme is not ("http" or "https") || !uri.IsDefaultPort || uri.UserInfo.Length != 0
            || uri.Host != new Uri(host).Host || uri.AbsolutePath is "/" || uri.AbsolutePath.StartsWith("//"))
            return null;
        return uri.PathAndQuery;
    }

    public static string Page(string host, string sourceId) =>
        host + (Path(host, sourceId) ?? throw new ProviderException("Invalid source page."));

    public static string Url(string url)
    {
        if (url.StartsWith("//")) url = "https:" + url;
        if (!Uri.TryCreate(url, UriKind.Absolute, out var uri) || uri.Scheme is not ("http" or "https")
            || uri.HostNameType != UriHostNameType.Dns || !uri.Host.Contains('.') || uri.IsLoopback
            || uri.UserInfo.Length != 0 || !uri.IsDefaultPort)
            throw new ProviderException("Invalid player URL.");
        return uri.AbsoluteUri;
    }

    public static string FileUrl(string html) =>
        Url(Text(html, """\bfile\s*:\s*["']([^"']+)""").Replace(@"\/", "/"));

    public static string Quality(string url) =>
        new Uri(url).AbsolutePath.EndsWith(".mp4", StringComparison.OrdinalIgnoreCase) ? "MP4" : "HLS";

    internal sealed record Entry(string? Title, string? File, string? Download, Entry?[]? Folder);

    // Read one JSON value: AsiaGe continues with unrelated JS player settings.
    public static Entry[] Playlist(string input)
    {
        try
        {
            var reader = new Utf8JsonReader(Encoding.UTF8.GetBytes(input), new JsonReaderOptions { AllowTrailingCommas = true });
            return JsonSerializer.Deserialize<Entry?[]>(ref reader, JsonSerializerOptions.Web)?.OfType<Entry>().ToArray() ?? [];
        }
        catch (JsonException)
        {
            throw new ProviderException("Invalid player playlist.");
        }
    }

    internal sealed record Track(int Season, int Number, string Title, string Url);

    public static EpisodesResult Episodes(string id, string source, IEnumerable<Track> tracks)
    {
        var items = tracks.Where(t => t.Season > 0).DistinctBy(t => (t.Season, t.Number))
            .OrderBy(t => t.Season).ThenBy(t => t.Number)
            .Select(t => new EpisodeItem($"{id}:{source}:{t.Season}:{t.Number}", t.Season, t.Number,
                t.Title, Voice, null, [], LocatorCodec.Encode(new Position(t.Season, t.Number)))).ToArray();
        return new(items, items.LastOrDefault()?.Season ?? 0);
    }

    private sealed record Position(int Season, int Number);

    public static Track Select(IEnumerable<Track> tracks, PlaybackSelection selection)
    {
        var position = string.IsNullOrWhiteSpace(selection.Locator) ? null : LocatorCodec.Decode<Position>(selection.Locator);
        var season = selection.Season ?? position?.Season ?? 1;
        var number = selection.Episode ?? position?.Number ?? 1;
        return tracks.FirstOrDefault(t => t.Season == season && t.Number == number)
            ?? throw new ProviderException("Requested episode is unavailable.");
    }
}
