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
    private const string CurrentHost = "https://play27.ru-dub.xyz";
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
                "",
                "RuDub",
                "tv"),
        ];
    }

    public async Task<EpisodesResult> GetEpisodesAsync(SourceSelection selection, CancellationToken cancellationToken)
    {
        var slug = selection.SourceId.Trim('/');
        if (string.IsNullOrWhiteSpace(slug))
            throw new ProviderException("RuDub slug is invalid.");

        var (host, html) = await CachedAsync(
            $"rudub:show:{slug}",
            TimeSpan.FromMinutes(60),
            () => ReadSiteAsync($"/{slug}/", "/", cancellationToken));

        var cards = new List<(int Season, int Number, string Path)>();
        foreach (Match match in EpisodeCardRegex().Matches(html))
        {
            if (int.TryParse(match.Groups[2].Value, out var season) && season > 0 &&
                int.TryParse(match.Groups[3].Value, out var number) && number > 0)
                cards.Add((season, number, match.Groups[1].Value));
        }

        var episodes = new List<EpisodeItem>();
        foreach (var group in cards.GroupBy(c => c.Season))
        {
            var seasonNum = group.Key;
            var path = group.First().Path;
            var iframeUri = await FrameAsync(host, slug, path, cancellationToken);
            if (iframeUri is null) continue;
            var iframeUrl = iframeUri.AbsoluteUri;
            var playerOrigin = iframeUri.GetLeftPart(UriPartial.Authority);

            var playerHtml = await CachedAsync(
                $"rudub:player:{iframeUrl}",
                TimeSpan.FromMinutes(60),
                () => GetStringAsync(Get(iframeUrl, host + path), cancellationToken));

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
            // Standalone players expose only their own episode. Resolve the other
            // cards on demand instead of downloading every player in a season.
            if (seen.Count == 0 && CurrentLinkRegex().IsMatch(playerHtml))
                foreach (var card in group.DistinctBy(c => c.Number))
                    AddEpisode(episodes, slug, seasonNum, card.Number, host, "", card.Path);
        }

        var ordered = episodes
            .OrderBy(ep => ep.Season)
            .ThenBy(ep => ep.Number)
            .ToArray();
        return new EpisodesResult(ordered, ordered.Length == 0 ? 0 : ordered.Max(ep => ep.Season));
    }

    private async Task<(string Host, string Html)> ReadSiteAsync(string path, string referer, CancellationToken token)
    {
        try { return (Host, await GetStringAsync(Get(Host + path, Host + referer), token)); }
        catch (HttpRequestException ex) when (ex.HttpRequestError is HttpRequestError.SecureConnectionError or HttpRequestError.NameResolutionError)
        {
            return (CurrentHost, await GetStringAsync(Get(CurrentHost + path, CurrentHost + referer), token));
        }
    }

    private async Task<Uri?> FrameAsync(string host, string slug, string path, CancellationToken token)
    {
        var html = await CachedAsync($"rudub:video:{host}{path}", TimeSpan.FromMinutes(60),
            () => GetStringAsync(Get(host + path, $"{host}/{slug}/"), token));
        var src = WebUtility.HtmlDecode(IframeRegex().Match(html).Groups[1].Value).Trim();
        if (src.StartsWith("//", StringComparison.Ordinal)) src = "https:" + src;
        return Uri.TryCreate(src, UriKind.Absolute, out var uri) && uri.Scheme == "https" ? uri : null;
    }

    public async Task<ResolvedPlayback> ResolveAsync(PlaybackSelection selection, CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(selection.Locator))
            throw new ProviderException("RuDub playback locator is missing.");
        var locator = LocatorCodec.Decode<RuDubLocator>(selection.Locator);
        var player = string.IsNullOrWhiteSpace(locator.Player) ? DefaultPlayer : locator.Player.TrimEnd('/');

        var hash = locator.Hash;
        if (locator.Path is { } path)
        {
            if (player is not (Host or CurrentHost) || !Regex.IsMatch(path, @"^/(?:[a-z0-9-]+/)?video/\d+\z"))
                throw new ProviderException("Invalid RuDub episode.");
            var iframe = await FrameAsync(player, selection.SourceId, path, cancellationToken)
                ?? throw new ProviderException("RuDub player unavailable.");
            var html = await GetStringAsync(Get(iframe.AbsoluteUri, player + path), cancellationToken);
            hash = CurrentLinkRegex().Match(html).Groups[1].Value;
            if (hash.Length == 0) throw new ProviderException("RuDub episode unavailable.");
            player = iframe.GetLeftPart(UriPartial.Authority);
        }
        var body = await GetStringAsync(Get($"{player}/vid.php?v={Uri.EscapeDataString("/" + hash)}", player + "/"), cancellationToken);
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
        var height = Regex.Match(body, @"RESOLUTION=\d+x(\d+)").Groups[1].Value;
        return new ResolvedPlayback(urls[0], height.Length > 0 ? height + "p" : "", "RuDub", Headers: headers);
    }

    private static void AddEpisode(
        List<EpisodeItem> target,
        string slug,
        int seasonNum,
        int epNum,
        string playerOrigin,
        string hash,
        string? path = null)
    {
        var locator = LocatorCodec.Encode(new RuDubLocator(playerOrigin, hash, path));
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
                var (_, html) = await ReadSiteAsync("/catalogue.html", "/", cancellationToken);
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

    [GeneratedRegex(@"href=""https?://[^/""\s]+(/(?:[a-z0-9-]+/)?video/\d+)""[\s\S]{0,400}?poster__meta[^>]*>\s*(\d+)\s*сезон,\s*(\d+)\s*сери", RegexOptions.IgnoreCase | RegexOptions.Compiled)]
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
    [GeneratedRegex(@"""currentLink""\s*:\s*""/([a-z0-9_-]+/[a-z0-9_-]+)""", RegexOptions.IgnoreCase)]
    private static partial Regex CurrentLinkRegex();

    private sealed record RuDubLocator(string Player, string Hash, string? Path = null);
}
