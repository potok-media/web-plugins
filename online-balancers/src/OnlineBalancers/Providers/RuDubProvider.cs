using System.Globalization;
using System.Net;
using System.Text;
using System.Text.RegularExpressions;
using Microsoft.Extensions.Caching.Memory;

namespace OnlineBalancers.Providers;

/// <summary>
/// RuDub — RU dubbed series via ru-dub catalog and ladonyvesna player.
/// </summary>
public sealed partial class RuDubProvider(HttpClient http, IMemoryCache? cache = null)
    : ProviderBase(http, cache), IOnlineProvider
{
    private const string Host = "https://play26.ru-dub.xyz";
    private const string DefaultPlayer = "https://player.ladonyvesna2005.info";

    public string Id => "rudub";
    public string Name => "RuDub";
    public ProviderDescriptor Descriptor => new(Id, Name, "general");

    public async Task<IReadOnlyList<SourceItem>> SearchAsync(MediaQuery query, CancellationToken cancellationToken)
    {
        if (string.Equals(query.Type, "movie", StringComparison.OrdinalIgnoreCase))
            return [];

        var catalog = await LoadCatalogAsync(cancellationToken);
        if (catalog.Count == 0)
            return [];

        var match = PickShow(catalog, query.Title, query.OriginalTitle);
        if (match is null)
            return [];

        return
        [
            new SourceItem(
                Id,
                Name,
                match.Slug,
                match.Name,
                query.OriginalTitle,
                query.Year,
                null,
                "1080p",
                "RuDub",
                "tv"),
        ];
    }

    public async Task<EpisodesResult> GetEpisodesAsync(SourceSelection selection, CancellationToken cancellationToken)
    {
        var slug = selection.SourceId.Trim('/');
        if (string.IsNullOrWhiteSpace(slug))
            throw new ProviderException("RuDub slug is invalid.");

        var html = await CachedAsync(
            $"rudub:show:{slug}",
            TimeSpan.FromMinutes(60),
            () => GetStringAsync(Get($"{Host}/{slug}/", Host + "/"), cancellationToken));

        var seasonCards = new Dictionary<int, string>();
        foreach (Match match in EpisodeCardRegex().Matches(html))
        {
            var videoId = match.Groups[1].Value;
            if (int.TryParse(match.Groups[2].Value, out var seasonNum) && seasonNum > 0 && !seasonCards.ContainsKey(seasonNum))
                seasonCards[seasonNum] = videoId;
        }

        var episodes = new List<EpisodeItem>();
        foreach (var (seasonNum, videoId) in seasonCards.OrderBy(pair => pair.Key))
        {
            var videoHtml = await CachedAsync(
                $"rudub:video:{videoId}",
                TimeSpan.FromMinutes(60),
                () => GetStringAsync(Get($"{Host}/video/{videoId}", $"{Host}/{slug}/"), cancellationToken));
            var iframeMatch = IframeRegex().Match(videoHtml);
            if (!iframeMatch.Success)
                continue;
            var iframeUrl = WebUtility.HtmlDecode(iframeMatch.Groups[1].Value).Trim();
            if (iframeUrl.StartsWith("//", StringComparison.Ordinal))
                iframeUrl = "https:" + iframeUrl;
            if (!Uri.TryCreate(iframeUrl, UriKind.Absolute, out var iframeUri))
                continue;
            var playerOrigin = iframeUri.GetLeftPart(UriPartial.Authority);

            var playerHtml = await CachedAsync(
                $"rudub:player:{iframeUrl}",
                TimeSpan.FromMinutes(60),
                () => GetStringAsync(Get(iframeUrl, $"{Host}/video/{videoId}"), cancellationToken));

            var seen = new HashSet<int>();
            foreach (Match epMatch in ContextEpisodeRegex().Matches(playerHtml))
            {
                var hash = epMatch.Groups[1].Value.Trim().TrimStart('/');
                if (!int.TryParse(epMatch.Groups[2].Value, out var epNum) || epNum <= 0 || !seen.Add(epNum))
                    continue;
                AddEpisode(episodes, slug, seasonNum, epNum, playerOrigin, hash);
            }
            if (seen.Count == 0)
            {
                foreach (Match epMatch in PlaylistSpanRegex().Matches(playerHtml))
                {
                    var hash = epMatch.Groups[1].Value.Trim().TrimStart('/');
                    if (!int.TryParse(epMatch.Groups[2].Value, out var epNum) || epNum <= 0 || !seen.Add(epNum))
                        continue;
                    AddEpisode(episodes, slug, seasonNum, epNum, playerOrigin, hash);
                }
            }
        }

        var ordered = episodes
            .OrderBy(ep => ep.Season)
            .ThenBy(ep => ep.Number)
            .ToArray();
        return new EpisodesResult(ordered, ordered.Length == 0 ? 0 : ordered.Max(ep => ep.Season));
    }

    public async Task<ResolvedPlayback> ResolveAsync(PlaybackSelection selection, CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(selection.Locator))
            throw new ProviderException("RuDub playback locator is missing.");
        var locator = LocatorCodec.Decode<RuDubLocator>(selection.Locator);
        var player = string.IsNullOrWhiteSpace(locator.Player) ? DefaultPlayer : locator.Player.TrimEnd('/');

        var body = await GetStringAsync(Get($"{player}/vid.php?v=/{locator.Hash}", player + "/"), cancellationToken);
        var urls = VariantUrlRegex().Matches(body)
            .Select(m => m.Groups[1].Value.Trim())
            .Where(u => u.StartsWith("http", StringComparison.OrdinalIgnoreCase))
            .Distinct(StringComparer.Ordinal)
            .ToArray();
        if (urls.Length == 0)
            throw new ProviderException("RuDub did not return a playable stream.");

        var headers = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
            ["Origin"] = player,
            ["Referer"] = player + "/",
        };
        return new ResolvedPlayback(urls[0], "1080p", "RuDub", Headers: headers);
    }

    private static void AddEpisode(
        List<EpisodeItem> target,
        string slug,
        int seasonNum,
        int epNum,
        string playerOrigin,
        string hash)
    {
        var locator = LocatorCodec.Encode(new RuDubLocator(playerOrigin, hash));
        var epId = $"rudub:{slug}:{seasonNum}:{epNum}";
        var audio = new AudioItem($"{epId}:0", "RuDub", locator);
        target.Add(new EpisodeItem(epId, seasonNum, epNum, $"{epNum} серия", "RuDub", null, [audio], locator));
    }

    private Task<IReadOnlyList<RuDubCatalogItem>> LoadCatalogAsync(CancellationToken cancellationToken) =>
        CachedAsync<IReadOnlyList<RuDubCatalogItem>>(
            "rudub:catalog",
            TimeSpan.FromHours(6),
            async () =>
            {
                var html = await GetStringAsync(Get($"{Host}/catalogue.html", Host + "/"), cancellationToken);
                var items = new List<RuDubCatalogItem>();
                foreach (Match match in CatalogRowRegex().Matches(html))
                {
                    var slug = match.Groups[1].Value.Trim();
                    var name = WebUtility.HtmlDecode(match.Groups[2].Value).Trim();
                    if (!string.IsNullOrWhiteSpace(slug) && !string.IsNullOrWhiteSpace(name))
                        items.Add(new RuDubCatalogItem(slug, name));
                }
                return items.ToArray();
            });

    private static RuDubCatalogItem? PickShow(
        IReadOnlyList<RuDubCatalogItem> items,
        string? title,
        string? originalTitle)
    {
        var wantName = NormalizeTitle(title);
        var wantSlug = NormalizeTitle(originalTitle);
        RuDubCatalogItem? byName = null;
        RuDubCatalogItem? bySlug = null;

        foreach (var item in items)
        {
            var itemName = NormalizeTitle(item.Name);
            var itemSlug = NormalizeTitle(item.Slug);
            var nameHit = wantName.Length > 0 && itemName == wantName;
            var slugHit = wantSlug.Length > 0 && itemSlug == wantSlug;
            if (nameHit && slugHit)
                return item;
            if (nameHit && byName is null)
                byName = item;
            if (slugHit && bySlug is null)
                bySlug = item;
        }

        return byName ?? bySlug;
    }

    private static string NormalizeTitle(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw))
            return string.Empty;
        var sb = new StringBuilder(raw.Length);
        foreach (var ch in raw.ToLowerInvariant().Replace('ё', 'е'))
        {
            if (char.IsLetterOrDigit(ch))
                sb.Append(ch);
        }
        return sb.ToString();
    }

    [GeneratedRegex(@"<a href=""https?://[^""]+?/([a-z0-9][a-z0-9\-]*)/""\s*>([^<]*)<span>(\d+)</span></a>", RegexOptions.IgnoreCase | RegexOptions.Compiled)]
    private static partial Regex CatalogRowRegex();

    [GeneratedRegex(@"href=""https?://[^""]+?/video/(\d+)""[\s\S]{0,400}?poster__meta[^>]*>\s*(\d+)\s*сезон,\s*(\d+)\s*сери", RegexOptions.IgnoreCase | RegexOptions.Compiled)]
    private static partial Regex EpisodeCardRegex();

    [GeneratedRegex(@"<iframe[^>]+src=""([^""]+)""", RegexOptions.IgnoreCase | RegexOptions.Compiled)]
    private static partial Regex IframeRegex();

    [GeneratedRegex(@"""link""\s*:\s*""([^""]+)""[\s\S]{0,400}?""label""\s*:\s*""(\d+)\s*сери", RegexOptions.IgnoreCase | RegexOptions.Compiled)]
    private static partial Regex ContextEpisodeRegex();

    [GeneratedRegex(@"<span[^>]+data=""([^""]+)""[^>]*>\s*(\d+)\s*сери", RegexOptions.IgnoreCase | RegexOptions.Compiled)]
    private static partial Regex PlaylistSpanRegex();

    [GeneratedRegex(@"^(https?://[^\r\n]+)$", RegexOptions.Multiline | RegexOptions.Compiled)]
    private static partial Regex VariantUrlRegex();

    private sealed record RuDubCatalogItem(string Slug, string Name);
    private sealed record RuDubLocator(string Player, string Hash);
}
