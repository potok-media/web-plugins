using System.Globalization;
using System.Net;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.Extensions.Caching.Memory;

namespace OnlineBalancers.Providers;

/// <summary>
/// RedHeadSound (RHS) — RU dubbed movies and series via redheadsound3.top and the ladoni HTTP player.
/// Note: ladoni serves player data to Russian IPs (configure a RU proxy under <c>redheadsound</c> in cfg.yaml if needed).
/// </summary>
public sealed partial class RedheadsoundProvider(HttpClient http, IMemoryCache? cache = null)
    : ProviderBase(http, cache), IOnlineProvider
{
    private const string Host = "https://redheadsound3.top";

    public string Id => "redheadsound";
    public string Name => "RedHeadSound";
    public ProviderDescriptor Descriptor => new(Id, Name, "general");

    public Task<IReadOnlyList<SourceItem>> SearchAsync(MediaQuery query, CancellationToken cancellationToken)
    {
        var story = query.Title ?? query.OriginalTitle;
        if (string.IsNullOrWhiteSpace(story))
            return Task.FromResult<IReadOnlyList<SourceItem>>([]);

        return CachedAsync<IReadOnlyList<SourceItem>>(
            $"redheadsound:search:{story}:{query.Year}",
            TimeSpan.FromHours(4),
            async () =>
            {
                var url = $"{Host}/index.php?do=search&subaction=search&story={Uri.EscapeDataString(story)}";
                var html = await GetStringAsync(Get(url, Host + "/"), cancellationToken);
                var fallbackType = string.Equals(query.Type, "movie", StringComparison.OrdinalIgnoreCase) ? "movie" : "tv";
                var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                var items = new List<SourceItem>();

                foreach (Match match in CardLinkRegex().Matches(html))
                {
                    var href = WebUtility.HtmlDecode(match.Groups[1].Value).Trim();
                    var cardId = match.Groups[2].Value;
                    if (string.IsNullOrWhiteSpace(cardId) || !seen.Add(cardId))
                        continue;

                    var fullUrl = href.StartsWith("http", StringComparison.OrdinalIgnoreCase)
                        ? href
                        : $"{Host}/{href.TrimStart('/')}";
                    var rawTitle = StripTags(match.Groups[3].Value);
                    var title = string.IsNullOrWhiteSpace(rawTitle) ? story : rawTitle;
                    var yearMatch = YearRegex().Match(title);
                    int? year = yearMatch.Success && int.TryParse(yearMatch.Groups[1].Value, out var parsedYear)
                        ? parsedYear
                        : null;
                    var mediaType = SeasonHintRegex().IsMatch(title) ? "tv" : fallbackType;

                    items.Add(new SourceItem(
                        Id,
                        Name,
                        LocatorCodec.Encode(new RedheadsoundCardRef(cardId, fullUrl)),
                        title,
                        null,
                        year,
                        null,
                        "1080p",
                        "RedHeadSound",
                        mediaType));
                    if (items.Count >= 10)
                        break;
                }

                return items.ToArray();
            });
    }

    public async Task<EpisodesResult> GetEpisodesAsync(SourceSelection selection, CancellationToken cancellationToken)
    {
        var cardRef = DecodeCardRef(selection.SourceId);
        var latRef = await LoadCardLatAsync(cardRef, cancellationToken)
            ?? throw new ProviderException("RedHeadSound did not return a player embed.");
        var page = await LoadLatPageAsync(latRef.Host, latRef.Id, 0, 0, 0, latRef.Adult, cancellationToken)
            ?? throw new ProviderException("RedHeadSound player data is unavailable (a Russian proxy may be required).");

        if (page.Seasons.Count == 0)
        {
            if (string.IsNullOrWhiteSpace(page.Video))
                return new EpisodesResult([], 0);
            var voice = page.Voices.Values.FirstOrDefault(name => !string.IsNullOrWhiteSpace(name)) ?? "RedHeadSound";
            var locator = LocatorCodec.Encode(new RedheadsoundLocator(latRef.Host, latRef.Id, 0, 0, 0, latRef.Adult, voice, page.Video));
            var audio = new AudioItem($"{Id}:{cardRef.Id}:movie:0", voice, locator);
            return new EpisodesResult(
                [new EpisodeItem($"{Id}:{cardRef.Id}:movie", 1, 1, "Фильм", voice, null, [audio], locator)],
                1);
        }

        var episodes = new List<EpisodeItem>();
        for (var seasonIndex = 0; seasonIndex < page.Seasons.Count; seasonIndex++)
        {
            var seasonNumber = seasonIndex + 1;
            foreach (var ep in page.Seasons[seasonIndex])
            {
                if (ep.Num <= 0)
                    continue;
                var episodeId = $"{Id}:{cardRef.Id}:{seasonNumber}:{ep.Num}";
                var audios = ep.Voices
                    .Select((voiceRef, index) =>
                    {
                        var voiceName = page.Voices.TryGetValue(voiceRef.VoiceId, out var label) && !string.IsNullOrWhiteSpace(label)
                            ? label.Trim()
                            : "RedHeadSound";
                        var locator = LocatorCodec.Encode(new RedheadsoundLocator(
                            latRef.Host, latRef.Id, seasonNumber, ep.Num, voiceRef.VoiceId, latRef.Adult, voiceName, null));
                        return new AudioItem($"{episodeId}:{index}", voiceName, locator);
                    })
                    .ToArray();
                if (audios.Length == 0)
                {
                    var fallbackLocator = LocatorCodec.Encode(new RedheadsoundLocator(
                        latRef.Host, latRef.Id, seasonNumber, ep.Num, 0, latRef.Adult, "RedHeadSound", null));
                    audios = [new AudioItem($"{episodeId}:0", "RedHeadSound", fallbackLocator)];
                }

                episodes.Add(new EpisodeItem(
                    episodeId,
                    seasonNumber,
                    ep.Num,
                    $"{ep.Num} серия",
                    audios[0].Name,
                    null,
                    audios,
                    audios[0].Locator));
            }
        }

        return new EpisodesResult(episodes, page.Seasons.Count);
    }

    public async Task<ResolvedPlayback> ResolveAsync(PlaybackSelection selection, CancellationToken cancellationToken)
    {
        RedheadsoundLocator locator;
        if (!string.IsNullOrWhiteSpace(selection.Locator))
        {
            locator = LocatorCodec.Decode<RedheadsoundLocator>(selection.Locator);
        }
        else
        {
            var cardRef = DecodeCardRef(selection.SourceId);
            var latRef = await LoadCardLatAsync(cardRef, cancellationToken)
                ?? throw new ProviderException("RedHeadSound did not return a player embed.");
            var s = selection.Season ?? 0;
            var e = (int)(selection.Episode ?? 0);
            locator = new RedheadsoundLocator(latRef.Host, latRef.Id, s, e, 0, latRef.Adult, "RedHeadSound", null);
        }

        var videoUrl = locator.VideoUrl;
        if (string.IsNullOrWhiteSpace(videoUrl))
        {
            var page = await LoadLatPageAsync(
                locator.LatHost,
                locator.LatId,
                locator.Season,
                locator.Episode,
                locator.VoiceId,
                locator.Adult,
                cancellationToken)
                ?? throw new ProviderException("RedHeadSound player data is unavailable.");
            videoUrl = page.Video;
        }

        if (string.IsNullOrWhiteSpace(videoUrl))
            throw new ProviderException("RedHeadSound did not return a playable stream.");

        var headers = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
            ["Origin"] = locator.LatHost,
            ["Referer"] = locator.LatHost + "/",
        };
        return new ResolvedPlayback(videoUrl, "1080p", locator.VoiceName, Headers: headers);
    }

    private Task<RedheadsoundLatRef?> LoadCardLatAsync(RedheadsoundCardRef cardRef, CancellationToken cancellationToken) =>
        CachedAsync(
            $"redheadsound:card:{cardRef.Id}",
            TimeSpan.FromHours(4),
            async () =>
            {
                var html = await GetStringAsync(Get(cardRef.Url, Host + "/"), cancellationToken);
                var match = LatRefRegex().Match(html);
                if (!match.Success)
                    return null;
                var rawHost = match.Groups[1].Value;
                var latHost = rawHost.StartsWith("//", StringComparison.Ordinal) ? "https:" + rawHost : rawHost;
                if (!int.TryParse(match.Groups[2].Value, out var latId) || latId <= 0)
                    return null;
                return new RedheadsoundLatRef(latHost, latId, match.Value.Contains("adult_mode=1", StringComparison.OrdinalIgnoreCase));
            });

    private Task<RedheadsoundLatPage?> LoadLatPageAsync(
        string latHost,
        int latId,
        int season,
        int episode,
        int voiceId,
        bool adult,
        CancellationToken cancellationToken)
    {
        var query = new List<string>();
        if (season > 0) query.Add($"season={season}");
        if (episode > 0) query.Add($"episode={episode}");
        if (voiceId > 0) query.Add($"voice={voiceId}");
        if (adult) query.Add("adult_mode=1");
        var url = $"{latHost}/lat/{latId}" + (query.Count > 0 ? "?" + string.Join('&', query) : string.Empty);

        return CachedAsync(
            $"redheadsound:lat:{url}",
            TimeSpan.FromMinutes(3),
            async () =>
            {
                var html = await GetStringAsync(Get(url, Host + "/"), cancellationToken);
                return ParseLatPage(html);
            });
    }

    internal static RedheadsoundLatPage? ParseLatPage(string html)
    {
        if (string.IsNullOrWhiteSpace(html))
            return null;
        var match = PlayerDataRegex().Match(html);
        if (!match.Success)
            return null;

        try
        {
            using var doc = JsonDocument.Parse(match.Groups[1].Value);
            var root = doc.RootElement;
            string? video = null;
            if (root.TryGetProperty("config", out var config) &&
                config.TryGetProperty("video", out var videoProp) &&
                videoProp.ValueKind == JsonValueKind.String)
            {
                video = videoProp.GetString();
            }

            var voices = new Dictionary<int, string>();
            if (root.TryGetProperty("voices", out var voicesProp) && voicesProp.ValueKind == JsonValueKind.Object)
            {
                foreach (var prop in voicesProp.EnumerateObject())
                {
                    if (int.TryParse(prop.Name, out var vid) && prop.Value.ValueKind == JsonValueKind.String)
                        voices[vid] = prop.Value.GetString() ?? string.Empty;
                }
            }

            var seasons = new List<List<RedheadsoundLatEpisode>>();
            if (root.TryGetProperty("playlist", out var playlist) &&
                playlist.TryGetProperty("serial", out var serial) &&
                serial.TryGetProperty("list", out var list) &&
                list.ValueKind == JsonValueKind.Array)
            {
                foreach (var seasonElem in list.EnumerateArray())
                {
                    if (seasonElem.ValueKind != JsonValueKind.Array)
                        continue;
                    var eps = new List<RedheadsoundLatEpisode>();
                    foreach (var epElem in seasonElem.EnumerateArray())
                    {
                        var num = epElem.TryGetProperty("num", out var numProp) && numProp.TryGetInt32(out var parsedNum)
                            ? parsedNum
                            : 0;
                        if (num <= 0)
                            continue;
                        var epVoices = new List<RedheadsoundLatVoice>();
                        if (epElem.TryGetProperty("voices", out var evProp) && evProp.ValueKind == JsonValueKind.Array)
                        {
                            foreach (var vElem in evProp.EnumerateArray())
                            {
                                var vid = vElem.TryGetProperty("voice_id", out var vidProp) && vidProp.TryGetInt32(out var parsedVid)
                                    ? parsedVid
                                    : 0;
                                if (vid > 0)
                                    epVoices.Add(new RedheadsoundLatVoice(vid));
                            }
                        }
                        eps.Add(new RedheadsoundLatEpisode(num, epVoices));
                    }
                    seasons.Add(eps);
                }
            }

            return string.IsNullOrWhiteSpace(video) && seasons.Count == 0
                ? null
                : new RedheadsoundLatPage(video, voices, seasons);
        }
        catch (JsonException)
        {
            return null;
        }
    }

    private static RedheadsoundCardRef DecodeCardRef(string sourceId)
    {
        if (sourceId.StartsWith("http", StringComparison.OrdinalIgnoreCase))
            return new RedheadsoundCardRef(sourceId, sourceId);
        return LocatorCodec.Decode<RedheadsoundCardRef>(sourceId);
    }

    private static string StripTags(string html) =>
        WebUtility.HtmlDecode(HtmlTagRegex().Replace(html, " ")).Trim();

    [GeneratedRegex(@"<a[^>]+href=""([^""]*/(\d+)-[^""]+\.html)""[^>]*>(.*?)</a>", RegexOptions.IgnoreCase | RegexOptions.Singleline | RegexOptions.Compiled)]
    private static partial Regex CardLinkRegex();

    [GeneratedRegex(@"((?:https?:)?//[^/""'\s]+)/lat/(\d+)(?:[^""'\s]*)", RegexOptions.IgnoreCase | RegexOptions.Compiled)]
    private static partial Regex LatRefRegex();

    [GeneratedRegex(@"window\.playerData\s*=\s*(\{.*?\});\s*</script>", RegexOptions.Singleline | RegexOptions.Compiled)]
    private static partial Regex PlayerDataRegex();

    [GeneratedRegex(@"\b((?:19|20)\d{2})\b", RegexOptions.Compiled)]
    private static partial Regex YearRegex();

    [GeneratedRegex(@"сезон|сериал", RegexOptions.IgnoreCase | RegexOptions.Compiled)]
    private static partial Regex SeasonHintRegex();

    [GeneratedRegex(@"<[^>]+>", RegexOptions.Compiled)]
    private static partial Regex HtmlTagRegex();

    private sealed record RedheadsoundCardRef(string Id, string Url);
    private sealed record RedheadsoundLatRef(string Host, int Id, bool Adult);
    internal sealed record RedheadsoundLatVoice(int VoiceId);
    internal sealed record RedheadsoundLatEpisode(int Num, List<RedheadsoundLatVoice> Voices);
    internal sealed record RedheadsoundLatPage(string? Video, Dictionary<int, string> Voices, List<List<RedheadsoundLatEpisode>> Seasons);
    private sealed record RedheadsoundLocator(string LatHost, int LatId, int Season, int Episode, int VoiceId, bool Adult, string? VoiceName, string? VideoUrl);
}
