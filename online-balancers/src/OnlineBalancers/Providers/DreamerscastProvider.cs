using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.Extensions.Caching.Memory;

namespace OnlineBalancers.Providers;

// Search and release format: https://github.com/lampac-nextgen/lampac/tree/main/Modules/OnlineAnime/Dreamerscast
// Playerjs playlist fields: https://playerjs.com/docs/en=playlist
public sealed class DreamerscastProvider(HttpClient http, IMemoryCache? cache = null)
    : ProviderBase(http, cache), IOnlineProvider
{
    private static readonly Uri Site = new("https://dreamerscast.com/");
    private static readonly JsonSerializerOptions PlayerOptions = new(JsonSerializerDefaults.Web)
    {
        AllowTrailingCommas = true
    };

    public string Id => "dreamerscast";
    public string Name => "Dreamerscast";
    public ProviderDescriptor Descriptor => new(Id, Name, "anime");

    public async Task<IReadOnlyList<SourceItem>> SearchAsync(MediaQuery query, CancellationToken cancellationToken)
    {
        var title = (string.IsNullOrWhiteSpace(query.Title) ? query.OriginalTitle : query.Title)?.Trim();
        if (string.IsNullOrEmpty(title)) return [];

        var catalog = await CachedAsync($"dreamerscast:search:{title}", TimeSpan.FromHours(4), () =>
        {
            var request = new HttpRequestMessage(HttpMethod.Post, Site)
            {
                Content = new FormUrlEncodedContent(new Dictionary<string, string>
                {
                    ["search"] = title, ["status"] = "", ["pageSize"] = "16", ["pageNumber"] = "1"
                })
            };
            request.Headers.Add("X-Requested-With", "XMLHttpRequest");
            return GetJsonAsync<Catalog>(request, cancellationToken);
        });

        var items = new List<SourceItem>();
        foreach (var release in catalog.Releases ?? [])
        {
            if (release is null || ReleaseUri(release.Url) is not { } page) continue;
            var name = string.IsNullOrWhiteSpace(release.Russian) ? release.Original : release.Russian;
            if (string.IsNullOrWhiteSpace(name)) continue;
            var ordinal = Regex.Match(release.Original ?? "", @"\b([1-9][0-9]*)(?:st|nd|rd|th)\s+Season\b",
                RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
            var season = int.TryParse(ordinal.Groups[1].Value, out var number) ? number : 1;
            var poster = !string.IsNullOrWhiteSpace(release.Image) && Uri.TryCreate(Site, release.Image, out var image)
                && image.Scheme is "http" or "https" ? image.AbsoluteUri : null;
            items.Add(new(Id, Name, $"{season}|{page.PathAndQuery}", name, release.Original, release.DateIssue,
                poster, "", Name, query.Type == "movie" ? "movie" : "tv"));
        }
        return items;
    }

    public async Task<EpisodesResult> GetEpisodesAsync(SourceSelection selection, CancellationToken cancellationToken)
    {
        var (season, tracks) = await LoadAsync(selection.SourceId, cancellationToken);
        var episodes = tracks.Select(track =>
        {
            var locator = $"{selection.SourceId}:{track.Number}";
            return new EpisodeItem($"{Id}:{locator}", season, track.Number, track.Title, Name, null,
                [new AudioItem(Id, Name, locator)], locator);
        }).ToArray();
        return new(episodes, episodes.Length == 0 ? 0 : season);
    }

    public async Task<ResolvedPlayback> ResolveAsync(PlaybackSelection selection, CancellationToken cancellationToken)
    {
        var (season, tracks) = await LoadAsync(selection.SourceId, cancellationToken);
        var track = tracks.FirstOrDefault(item =>
            (selection.Season is null || selection.Season == season) &&
            (selection.Episode is null || selection.Episode == item.Number) &&
            (string.IsNullOrEmpty(selection.Locator) || selection.Locator == $"{selection.SourceId}:{item.Number}"));
        if (track is null || (selection.Episode is null && string.IsNullOrEmpty(selection.Locator) && tracks.Count != 1))
            throw new ProviderException("Dreamerscast episode is unavailable.");
        return new(track.Url, "HLS", Name);
    }

    private static Uri? ReleaseUri(string? path) =>
        path is { Length: > 1 } && path[0] == '/' && path[1] != '/' && !path.Contains('\\') &&
        Uri.TryCreate(Site, path, out var page) && page.Authority == Site.Authority && page.AbsolutePath != "/"
            ? page : null;

    private async Task<(int Season, List<Track> Tracks)> LoadAsync(string sourceId, CancellationToken cancellationToken)
    {
        var parts = sourceId.Split('|', 2);
        if (parts.Length != 2 || !int.TryParse(parts[0], out var season) || season < 1 ||
            ReleaseUri(parts[1]) is not { } page)
            throw new ProviderException("Invalid Dreamerscast release.");
        var tracks = await CachedAsync($"dreamerscast:release:{page}", TimeSpan.FromMinutes(5),
            async () => ParseTracks(await GetStringAsync(Get(page.AbsoluteUri), cancellationToken)));
        return (season, tracks);
    }

    private static List<Track> ParseTracks(string html)
    {
        var match = Regex.Match(html, """Playerjs\s*\(\s*["']#2([^"']+)["']""");
        if (!match.Success) return [];
        Player? player;
        try
        {
            var payload = Regex.Replace(match.Groups[1].Value, "//[^=]+==", "", RegexOptions.NonBacktracking);
            player = JsonSerializer.Deserialize<Player>(Convert.FromBase64String(payload), PlayerOptions);
        }
        catch (Exception ex) when (ex is FormatException or JsonException) { return []; }

        var tracks = new List<Track>();
        var seen = new HashSet<int>();
        foreach (var entry in player?.File ?? [])
        {
            if (entry?.File is null) continue;
            var url = Regex.Matches(entry.File, @"https?://[^\s,;]+")
                .Select(m => m.Value).FirstOrDefault(IsHls);
            if (url is null) continue;
            var digits = Regex.Match(entry.Title ?? "", "[0-9]+").Value;
            var number = int.TryParse(digits, out var n) ? n : tracks.Count + 1;
            if (seen.Add(number))
                tracks.Add(new(number, string.IsNullOrWhiteSpace(entry.Title) ? $"{number} серия" : entry.Title, url));
        }
        return tracks;
    }

    private static bool IsHls(string url) =>
        Uri.TryCreate(url, UriKind.Absolute, out var uri) && uri.AbsolutePath.Contains("/hls/", StringComparison.Ordinal)
        && uri.HostNameType == UriHostNameType.Dns && uri.Host.Contains('.') && !uri.IsLoopback
        && uri.UserInfo.Length == 0 && !uri.Host.EndsWith(".local", StringComparison.OrdinalIgnoreCase);

    private sealed record Catalog(Release?[]? Releases);
    private sealed record Release(string? Url, string? Russian, string? Original, int? DateIssue, string? Image);
    private sealed record Player(Entry?[]? File);
    private sealed record Entry(string? Title, string? File);
    private sealed record Track(int Number, string Title, string Url);
}
