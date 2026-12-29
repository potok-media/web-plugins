using System.Net;
using System.Text.RegularExpressions;
using Microsoft.Extensions.Caching.Memory;

namespace OnlineBalancers.Providers;

public abstract class UkrProvider(HttpClient http, IMemoryCache? cache, string name, string host)
    : ProviderBase(http, cache), IOnlineProvider
{
    public string Id { get; } = name.ToLowerInvariant();
    public string Name { get; } = $"{name} (UA)";
    protected Uri Root { get; } = new(host);

    protected sealed record Track(int Season, int Number, string Voice, string? Url, int WatchId = 0);
    private sealed record Choice(int Season, int Number, string Voice);

    public Task<IReadOnlyList<SourceItem>> SearchAsync(MediaQuery query, CancellationToken token)
    {
        var term = (string.IsNullOrWhiteSpace(query.OriginalTitle) ? query.Title : query.OriginalTitle)?.Trim();
        if (string.IsNullOrEmpty(term)) return Task.FromResult<IReadOnlyList<SourceItem>>([]);
        return CachedAsync($"{Id}:search:{query.Type}:{term}", TimeSpan.FromMinutes(30),
            () => SearchCatalogAsync(term, query.Type ?? "movie", token));
    }

    protected abstract Task<IReadOnlyList<SourceItem>> SearchCatalogAsync(string term, string type, CancellationToken token);
    protected abstract Task<Track[]> LoadAsync(string source, CancellationToken token);

    private Task<Track[]> TracksAsync(string source, CancellationToken token) =>
        CachedAsync($"{Id}:tracks:{source}", TimeSpan.FromMinutes(5), () => LoadAsync(source, token));

    public async Task<EpisodesResult> GetEpisodesAsync(SourceSelection selection, CancellationToken token)
    {
        var tracks = await TracksAsync(selection.SourceId, token);
        var episodes = new List<EpisodeItem>();
        foreach (var group in tracks.GroupBy(t => (t.Season, t.Number)).OrderBy(g => g.Key))
        {
            var (season, number) = group.Key;
            var id = $"{Id}:{selection.SourceId}:{season}:{number}";
            var audios = group.DistinctBy(t => t.Voice).Select((t, i) => new AudioItem($"{id}:{i}", t.Voice,
                LocatorCodec.Encode(new Choice(season, number, t.Voice)))).ToArray();
            episodes.Add(new(id, season, number, selection.Query.Type == "movie" ? "Фильм" : $"{number} серия",
                audios[0].Name, null, audios, audios[0].Locator));
        }
        return new(episodes, episodes.LastOrDefault()?.Season ?? 0);
    }

    public async Task<ResolvedPlayback> ResolveAsync(PlaybackSelection selection, CancellationToken token)
    {
        var choice = string.IsNullOrWhiteSpace(selection.Locator) ? null : LocatorCodec.Decode<Choice>(selection.Locator);
        var tracks = await TracksAsync(selection.SourceId, token);
        var voice = choice?.Voice ?? selection.Voice;
        var track = tracks.FirstOrDefault(t =>
            ((selection.Season ?? choice?.Season) is not int s || s == t.Season) &&
            ((selection.Episode ?? choice?.Number) is not double e || e == t.Number) &&
            (string.IsNullOrEmpty(voice) || voice == t.Voice))
            ?? throw new ProviderException($"{Name}: stream unavailable.");
        var url = await StreamAsync(track, token);
        if (!IsStream(url)) throw new ProviderException($"{Name}: no direct video.");
        var mp4 = new Uri(url!).AbsolutePath.EndsWith(".mp4", StringComparison.OrdinalIgnoreCase);
        return new(url!, mp4 ? "MP4" : "HLS", track.Voice);
    }

    protected virtual Task<string?> StreamAsync(Track track, CancellationToken token) => Task.FromResult(track.Url);

    protected static bool IsStream(string? url) =>
        Uri.TryCreate(url, UriKind.Absolute, out var uri) && uri.Scheme is "http" or "https" &&
        uri.UserInfo.Length == 0 && (uri.AbsolutePath.EndsWith(".m3u8", StringComparison.OrdinalIgnoreCase) ||
                                  uri.AbsolutePath.EndsWith(".mp4", StringComparison.OrdinalIgnoreCase));

    protected bool IsPage(string source) =>
        Uri.TryCreate(Root, source, out var uri) && uri.Scheme == Root.Scheme && uri.Authority == Root.Authority &&
        uri.UserInfo.Length == 0 && uri.AbsolutePath.EndsWith(".html", StringComparison.OrdinalIgnoreCase);

    protected Task<string> PageAsync(string source, CancellationToken token)
    {
        if (!IsPage(source)) throw new ProviderException($"{Name}: invalid page.");
        return GetStringAsync(Get(new Uri(Root, source).AbsoluteUri), token);
    }

    protected static IEnumerable<Match> Matches(string html, string pattern) =>
        Regex.Matches(html, pattern, RegexOptions.IgnoreCase | RegexOptions.Singleline | RegexOptions.CultureInvariant,
            TimeSpan.FromSeconds(1));

    protected static string Read(string html, string pattern) =>
        WebUtility.HtmlDecode(Matches(html, pattern).FirstOrDefault()?.Groups[1].Value ?? "").Trim();

    protected static string Attr(string tag, string key) => Read(tag, $"""(?:^|\s){key}\s*=\s*["']([^"']*)["']""");
    protected static int Number(string text, int fallback = 1) =>
        int.TryParse(Read(text, @"(\d+)"), out var n) && n > 0 ? n : fallback;
}
