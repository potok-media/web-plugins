using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.Extensions.Caching.Memory;

namespace OnlineBalancers.Providers;

public sealed class AiLibertyProvider(HttpClient http, IMemoryCache? cache = null)
    : ProviderBase(http, cache), IOnlineProvider
{
    private static readonly Uri Site = new("https://ailiberty.top/");
    private const RegexOptions Html = RegexOptions.IgnoreCase | RegexOptions.Singleline;
    private static readonly TimeSpan Timeout = TimeSpan.FromSeconds(1);

    public string Id => "ailiberty";
    public string Name => "AiLiberty";
    public ProviderDescriptor Descriptor => new(Id, Name, "anime", Slow: true);

    public async Task<IReadOnlyList<SourceItem>> SearchAsync(MediaQuery query, CancellationToken cancellationToken)
    {
        var title = (string.IsNullOrWhiteSpace(query.Title) ? query.OriginalTitle : query.Title)?.Trim();
        if (string.IsNullOrEmpty(title)) return [];

        return await CachedAsync($"{Id}:search:{title}", TimeSpan.FromHours(4), async () =>
        {
            var html = await PageAsync($"?search={Uri.EscapeDataString(title)}", cancellationToken);
            return Catalog(html).DistinctBy(x => x.SourceId).ToArray();
        });
    }

    private IEnumerable<SourceItem> Catalog(string html)
    {
        const string card = """<a\b[^>]*?\shref=["'](?:https?://ailiberty\.top)?/releases/([\w-]+)/?["'][^>]*>(.*?)</a>""";
        foreach (Match match in Regex.Matches(html, card, Html, Timeout))
        {
            var body = match.Groups[2].Value;
            var title = Text(Capture(body, @"<h3\b[^>]*>(.*?)</h3>"));
            if (title.Length == 0) continue;
            var image = Capture(body, """<img\b[^>]*?\ssrc=["']([^"']+)""");
            var date = Capture(body, @"<div\b[^>]*text-gray-500[^>]*>(.*?)</div>");
            var year = Capture(Text(date), @"\b(\d{4})\b");
            yield return new SourceItem(Id, Name, match.Groups[1].Value, title, null,
                int.TryParse(year, out var value) ? value : null, Url(WebUtility.HtmlDecode(image)), "", null, "tv");
        }
    }

    public async Task<EpisodesResult> GetEpisodesAsync(SourceSelection selection, CancellationToken cancellationToken)
    {
        var release = await ReleaseAsync(selection.SourceId, cancellationToken);
        var episodes = release.Tracks.Select(track => new EpisodeItem(
            $"{Id}:{selection.SourceId}:{track.Index}", release.Season, track.Number, track.Title,
            null, null, [], LocatorCodec.Encode(track.Index))).ToArray();
        return new EpisodesResult(episodes, release.Season);
    }

    public async Task<ResolvedPlayback> ResolveAsync(PlaybackSelection selection, CancellationToken cancellationToken)
    {
        int? index = string.IsNullOrWhiteSpace(selection.Locator) ? null : LocatorCodec.Decode<int>(selection.Locator);
        // PlayerJS URLs are short-lived. Only the episode identity survives between requests.
        var release = await ReleaseAsync(selection.SourceId, cancellationToken);
        if (selection.Season is > 0 && selection.Season != release.Season)
            throw new ProviderException("AiLiberty season was not found.");
        if (index is null && selection.Episode is null && release.Tracks.Count != 1)
            throw new ProviderException("Select an AiLiberty episode.");
        var track = release.Tracks.FirstOrDefault(t =>
            (index is null || t.Index == index) && (selection.Episode is null || t.Number == selection.Episode))
            ?? throw new ProviderException("AiLiberty episode was not found.");
        var best = track.Streams[0];
        return new ResolvedPlayback(best.Url, best.Quality, Variants: track.Streams);
    }

    // Keep HTTP/1.1: repeated HTTP/2 requests can fail with COMPRESSION_ERROR.
    private Task<string> PageAsync(string path, CancellationToken token) =>
        GetStringAsync(Get(new Uri(Site, path).AbsoluteUri), token);

    private async Task<Release> ReleaseAsync(string slug, CancellationToken token)
    {
        if (string.IsNullOrEmpty(slug) || !Regex.IsMatch(slug, @"\A[\w-]{1,256}\z"))
            throw new ProviderException("Invalid AiLiberty release.");

        var html = await PageAsync($"releases/{slug}", token);
        var heading = Capture(html, @"<h1\b[^>]*>(.*?)</h1>");
        if (heading.Length == 0) heading = Capture(html, @"<title\b[^>]*>(.*?)</title>");
        if (heading.Length == 0) heading = Capture(html, """og:title["']\s+content=["']([^"']+)""");
        return new Release(Season(Text(heading)), Playlist(html));
    }

    private static List<Track> Playlist(string html)
    {
        foreach (Match start in Regex.Matches(html, """\bfile["']?\s*:\s*(?=\[)""", Html, Timeout))
        {
            // Read a single JSON value, leaving subsequent JavaScript options untouched.
            var reader = new Utf8JsonReader(Encoding.UTF8.GetBytes(html[(start.Index + start.Length)..]));
            try
            {
                using var document = JsonDocument.ParseValue(ref reader);
                var tracks = new List<Track>();
                var index = -1;
                foreach (var item in document.RootElement.EnumerateArray())
                {
                    index++;
                    if (item.ValueKind != JsonValueKind.Object || !item.TryGetProperty("file", out var file)
                        || file.ValueKind != JsonValueKind.String) continue;
                    var streams = Variants(file.GetString()!);
                    if (streams.Length == 0) continue;
                    var name = item.TryGetProperty("title", out var title) && title.ValueKind == JsonValueKind.String
                        ? Text(title.GetString()!) : "";
                    var label = Capture(name, @"(?:серия|эпизод|episode|#)\s*#?\s*(\d{1,4})\b");
                    if (label.Length == 0) label = Capture(name, @"\b(\d{1,4})\b(?!.*\b\d+\b)");
                    var number = int.TryParse(label, out var n) ? n : index + 1;
                    tracks.Add(new Track(index, number, name.Length == 0 ? $"{number} серия" : name, streams));
                }
                if (tracks.Count > 0) return tracks;
            }
            catch (JsonException) { /* Another script may contain a non-JSON file option. */ }
        }
        throw new ProviderException("AiLiberty returned no playable episodes.");
    }

    private static PlaybackVariant[] Variants(string file)
    {
        var urls = new Dictionary<int, string>();
        foreach (Match entry in Regex.Matches(file, @"\[(360|480|720|1080)p\]\s*([^,\[]+)", Html, Timeout))
            if (Url(entry.Groups[2].Value.Trim()) is { } url)
                urls.TryAdd(int.Parse(entry.Groups[1].Value), url);
        return urls.OrderByDescending(x => x.Key).Select(x => new PlaybackVariant(x.Value, $"{x.Key}p")).ToArray();
    }

    private static string? Url(string path) =>
        !string.IsNullOrWhiteSpace(path) && Uri.TryCreate(Site, path, out var uri)
        && uri.Scheme is "http" or "https" && !uri.IsLoopback && uri.UserInfo.Length == 0
            ? uri.AbsoluteUri : null;

    private static int Season(string title)
    {
        var digits = Capture(title, @"\b(?:сезон[ае]?|season|tv|sez)\s*[-–—]?\s*(\d{1,2})\b");
        if (digits.Length == 0)
            digits = Capture(title, @"(?<![\d.,])\b(\d{1,2})(?:\s*[-–—]?\s*(?:й|ой|ый|nd|rd|th|st)?\s*(?:сезон|season|sez)|\s*[:–—]|\s+-\s|\s*$)");
        if (int.TryParse(digits, out var n) && n is > 0 and <= 30) return n;
        var roman = Regex.Match(title, @"\b(XXX|X{0,2}(?:IX|IV|V?I{1,3}|V|X))\b(?=\s*[:–—]|\s*$)").Value;
        return roman.Length == 0 ? 1 : roman.Replace("IX", "VIIII").Replace("IV", "IIII")
            .Sum(c => c switch { 'X' => 10, 'V' => 5, _ => 1 });
    }

    private static string Capture(string html, string pattern) =>
        Regex.Match(html, pattern, Html, Timeout).Groups[1].Value.Trim();

    private static string Text(string html) =>
        WebUtility.HtmlDecode(Regex.Replace(html, "<[^>]*>", " ", Html, Timeout)).Trim();

    private sealed record Release(int Season, List<Track> Tracks);
    private sealed record Track(int Index, int Number, string Title, PlaybackVariant[] Streams);
}
