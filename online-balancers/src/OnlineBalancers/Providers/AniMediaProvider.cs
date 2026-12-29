using System.Globalization;
using System.Net;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.Extensions.Caching.Memory;

namespace OnlineBalancers.Providers;

/// <summary>
/// AniMedia (amd.online) — RU anime via DLE search and /vod/ Playerjs embeds.
/// </summary>
public sealed partial class AniMediaProvider(HttpClient http, IMemoryCache? cache = null)
    : ProviderBase(http, cache), IOnlineProvider
{
    private const string Host = "https://amd.online";

    public string Id => "animedia";
    public string Name => "AniMedia";
    public ProviderDescriptor Descriptor => new(Id, Name, "anime");

    public Task<IReadOnlyList<SourceItem>> SearchAsync(MediaQuery query, CancellationToken cancellationToken)
    {
        var story = query.Title ?? query.OriginalTitle;
        if (string.IsNullOrWhiteSpace(story))
            return Task.FromResult<IReadOnlyList<SourceItem>>([]);

        return CachedAsync<IReadOnlyList<SourceItem>>(
            $"animedia:search:{story}",
            TimeSpan.FromHours(4),
            async () =>
            {
                var body = $"do=search&subaction=search&from_page=0&story={Uri.EscapeDataString(story)}";
                using var request = new HttpRequestMessage(HttpMethod.Post, $"{Host}/index.php?do=search")
                {
                    Content = new StringContent(body, Encoding.UTF8, "application/x-www-form-urlencoded"),
                };
                request.Headers.Referrer = new Uri(Host + "/");
                var html = await GetStringAsync(request, cancellationToken);

                var articleParts = html.Split("</article>", StringSplitOptions.None);
                var scope = articleParts.Length > 1 ? articleParts[1] : html;
                var rows = scope.Split("grid-item d-flex fd-column", StringSplitOptions.None);
                var items = new List<SourceItem>();
                var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

                for (var i = 1; i < rows.Length; i++)
                {
                    var row = rows[i];
                    var match = PosterLinkRegex().Match(row);
                    if (!match.Success)
                        continue;
                    var path = match.Groups[1].Value.Trim();
                    var title = WebUtility.HtmlDecode(match.Groups[2].Value).Trim();
                    if (string.IsNullOrWhiteSpace(path) || string.IsNullOrWhiteSpace(title) || !seen.Add(path))
                        continue;

                    var imgMatch = PosterImgRegex().Match(row);
                    var poster = imgMatch.Success
                        ? (imgMatch.Groups[1].Value.StartsWith("http", StringComparison.OrdinalIgnoreCase)
                            ? imgMatch.Groups[1].Value
                            : $"{Host}/{imgMatch.Groups[1].Value.TrimStart('/')}")
                        : null;

                    items.Add(new SourceItem(
                        Id,
                        Name,
                        path,
                        title,
                        null,
                        null,
                        poster,
                        "1080p",
                        "AniMedia",
                        "tv"));
                }

                return items.ToArray();
            });
    }

    public async Task<EpisodesResult> GetEpisodesAsync(SourceSelection selection, CancellationToken cancellationToken)
    {
        var pageUrl = selection.SourceId.StartsWith("http", StringComparison.OrdinalIgnoreCase)
            ? selection.SourceId
            : $"{Host}/{selection.SourceId.TrimStart('/')}";

        var html = await CachedAsync(
            $"animedia:page:{selection.SourceId}",
            TimeSpan.FromHours(1),
            () => GetStringAsync(Get(pageUrl, Host + "/"), cancellationToken));

        var seasonMatch = SeasonRegex().Match(html);
        var seasonNumber = seasonMatch.Success && int.TryParse(seasonMatch.Groups[1].Value, out var parsedSeason) && parsedSeason > 0
            ? parsedSeason
            : 1;

        var seenEpisodes = new HashSet<int>();
        var episodes = new List<EpisodeItem>();
        foreach (Match match in EpisodeRegex().Matches(html))
        {
            if (!int.TryParse(match.Groups[1].Value, out var epNum) || epNum <= 0)
                continue;
            var vod = WebUtility.HtmlDecode(match.Groups[2].Value).Trim();
            if (string.IsNullOrWhiteSpace(vod) || !vod.Contains("/vod/", StringComparison.OrdinalIgnoreCase))
                continue;
            if (!seenEpisodes.Add(epNum))
                continue;

            var vodUrl = vod.StartsWith("//", StringComparison.Ordinal)
                ? "https:" + vod
                : vod.StartsWith("http", StringComparison.OrdinalIgnoreCase)
                    ? vod
                    : $"{Host}/{vod.TrimStart('/')}";
            var locator = LocatorCodec.Encode(new AniMediaLocator(vodUrl));
            var epId = $"{Id}:{selection.SourceId}:{seasonNumber}:{epNum}";
            var audio = new AudioItem($"{epId}:0", "AniMedia", locator);
            episodes.Add(new EpisodeItem(
                epId,
                seasonNumber,
                epNum,
                $"{epNum} серия",
                "AniMedia",
                null,
                [audio],
                locator));
        }

        var ordered = episodes.OrderBy(ep => ep.Number).ToArray();
        return new EpisodesResult(ordered, ordered.Length == 0 ? 0 : seasonNumber);
    }

    public async Task<ResolvedPlayback> ResolveAsync(PlaybackSelection selection, CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(selection.Locator))
            throw new ProviderException("AniMedia playback locator is missing.");
        var locator = LocatorCodec.Decode<AniMediaLocator>(selection.Locator);

        var hls = await CachedAsync(
            $"animedia:vod:{locator.VodUrl}",
            TimeSpan.FromHours(2),
            async () =>
            {
                var embed = await GetStringAsync(Get(locator.VodUrl, Host + "/"), cancellationToken);
                // Aser passes its original HLS URL through vodSource before creating Playerjs.
                var source = VodSourceRegex().Match(embed);
                if (source.Success)
                    return source.Groups[1].Value.Replace(@"\/", "/");
                var match = FileRegex().Match(embed);
                return match.Success ? match.Groups[1].Value.Trim() : null;
            });

        if (string.IsNullOrWhiteSpace(hls))
            throw new ProviderException("AniMedia did not return a playable stream.");

        return new ResolvedPlayback(hls, "1080p", "AniMedia");
    }

    [GeneratedRegex(@"<a\s+href=""https?://[^/]+/([^""]+)""\s+class=""poster__link""><h3\s+class=""poster__title[^""]*"">([^<]+)</h3></a>", RegexOptions.IgnoreCase | RegexOptions.Compiled)]
    private static partial Regex PosterLinkRegex();

    [GeneratedRegex(@"<img\s+src=""([^""]+)""", RegexOptions.IgnoreCase | RegexOptions.Compiled)]
    private static partial Regex PosterImgRegex();

    [GeneratedRegex(@"data-vid=""([0-9]+)""[\t ]+data-vlnk=""([^""]+)""", RegexOptions.Compiled)]
    private static partial Regex EpisodeRegex();

    [GeneratedRegex(@"class=""pmovie__main-info[^""]*"">[^<]*Season[\t ]+([0-9]+)", RegexOptions.IgnoreCase | RegexOptions.Compiled)]
    private static partial Regex SeasonRegex();

    [GeneratedRegex(@"file:[\t ]*""([^""]+)""", RegexOptions.Compiled)]
    private static partial Regex FileRegex();

    [GeneratedRegex("""\bvar\s+vodSource\s*=\s*\(function\b.*?\}\)\("(https:(?:\\?/){2}[^"]+\.m3u8(?:\?[^"]*)?)"\)""", RegexOptions.Singleline)]
    private static partial Regex VodSourceRegex();

    private sealed record AniMediaLocator(string VodUrl);
}
