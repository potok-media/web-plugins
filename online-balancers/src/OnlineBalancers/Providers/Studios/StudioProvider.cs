using Microsoft.Extensions.Caching.Memory;
using System.Net;
using System.Text.RegularExpressions;

namespace OnlineBalancers.Providers;

public abstract class StudioProvider(HttpClient http, IMemoryCache? cache, string origin)
    : ProviderBase(http, cache), IOnlineProvider
{
    protected readonly Uri Site = new(origin);
    public abstract string Id { get; }
    public abstract string Name { get; }
    public abstract Task<IReadOnlyList<SourceItem>> SearchAsync(MediaQuery query, CancellationToken cancellationToken);

    protected sealed record Entry(int Season, int Number, string Title, string Referer, PlaybackVariant[] Videos)
    {
        public string Key => $"{Season}:{Number}";
    }

    protected abstract Task<Entry[]> ReadAsync(Uri page, CancellationToken token);
    protected virtual bool IsPage(Uri page) => page.AbsolutePath.EndsWith(".html") && page.Query == "";

    protected Uri? Page(string path) =>
        Uri.TryCreate(Site, WebUtility.HtmlDecode(path), out var uri) && uri.Scheme == Site.Scheme &&
        uri.Authority == Site.Authority && uri.UserInfo == "" && uri.Fragment == "" && IsPage(uri) ? uri : null;

    protected static Uri? External(Uri parent, string path) =>
        Uri.TryCreate(parent, WebUtility.HtmlDecode(path), out var uri) && uri.Scheme is "http" or "https" &&
        uri.HostNameType == UriHostNameType.Dns && uri.Host.Contains('.') && !uri.IsLoopback &&
        uri.UserInfo == "" && uri.IsDefaultPort ? uri : null;

    protected static string Capture(string text, string pattern) =>
        Regex.Match(text, pattern, RegexOptions.IgnoreCase, TimeSpan.FromSeconds(1)).Groups[1].Value.Trim();

    protected static string Text(string html) => WebUtility.HtmlDecode(Regex.Replace(html, "<[^>]*>", " ")).Trim();
    protected static IEnumerable<string> Titles(params string?[] values) =>
        values.OfType<string>().Select(t => t.Trim()).Where(t => t.Length > 0).Distinct(StringComparer.OrdinalIgnoreCase);

    protected static bool Matches(string title, string query)
    {
        static string Fold(string value) => Regex.Replace(value.ToLowerInvariant().Replace('ё', 'е'), @"[\W_]", "");
        return Fold(query) is { Length: > 0 } key && Fold(title) == key;
    }

    protected Task<Entry[]> EntriesAsync(string sourceId, CancellationToken token)
    {
        var page = Page(sourceId) ?? throw new ProviderException($"{Name}: invalid page.");
        return CachedAsync($"{Id}:playlist:{page.PathAndQuery}", TimeSpan.FromMinutes(2), () => ReadAsync(page, token));
    }

    public async Task<EpisodesResult> GetEpisodesAsync(SourceSelection selection, CancellationToken cancellationToken)
    {
        var entries = await EntriesAsync(selection.SourceId, cancellationToken);
        var episodes = entries.DistinctBy(e => e.Key).OrderBy(e => e.Season).ThenBy(e => e.Number)
            .Select(e => new EpisodeItem($"{Id}:{selection.SourceId}:{e.Key}", e.Season, e.Number, e.Title,
                Name, null, [new AudioItem(e.Key, Name, e.Key)], e.Key)).ToArray();
        return new(episodes, episodes.Select(e => e.Season).Distinct().Count());
    }

    public async Task<ResolvedPlayback> ResolveAsync(PlaybackSelection selection, CancellationToken cancellationToken)
    {
        var entries = await EntriesAsync(selection.SourceId, cancellationToken);
        var key = selection.Locator ?? $"{selection.Season ?? 1}:{selection.Episode ?? 1}";
        var entry = entries.FirstOrDefault(e => e.Key == key)
            ?? throw new ProviderException($"{Name}: episode unavailable.");
        var best = entry.Videos[0];
        return new(best.Url, best.Quality, Name, new Dictionary<string, string> { ["Referer"] = entry.Referer }, entry.Videos);
    }

    protected static PlaybackVariant[] Videos(string file)
    {
        var variants = new List<(int Height, PlaybackVariant Video)>();
        void Add(string url, string quality)
        {
            if (!Uri.TryCreate(url, UriKind.Absolute, out var uri) || External(uri, url) is null)
                return;
            int.TryParse(quality, out var height);
            variants.Add((height, new(url, height > 0 ? $"{height}p" : null)));
        }

        var range = Regex.Match(file, @"\[(\d+(?:,\d+)+)\](?=\.mp4(?:\?|$))");
        if (range.Success)
        {
            foreach (var height in range.Groups[1].Value.Split(','))
                Add(file.Replace(range.Value, height), height);
        }
        else
        {
            foreach (Match m in Regex.Matches(file.Replace(@"\/", "/"), @"(?:\[(\d+)p?\])?(https?://[^\s,\[""']+)", RegexOptions.IgnoreCase))
                Add(m.Groups[2].Value, m.Groups[1].Value);
        }
        return variants.AsEnumerable().Reverse().OrderByDescending(v => v.Height)
            .Select(v => v.Video).DistinctBy(v => v.Url).ToArray();
    }
}
