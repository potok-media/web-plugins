using Microsoft.Extensions.Caching.Memory;
using System.Net;
using System.Text.Json;

namespace OnlineBalancers.Providers;

public sealed class CvhPlayerResolver(HttpClient http, IMemoryCache? cache = null) : ProviderBase(http, cache)
{
    private const string AnimeGoHost = "https://animego.me";
    private const string ApiBase = "https://plapi.cdnvideohub.com/api/v1/player/sv";

    private static readonly IReadOnlyDictionary<string, int> QualityBySource =
        new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase)
        {
            ["mpegMobileUrl"] = 144,
            ["mpegTinyUrl"] = 144,
            ["mpegLowestUrl"] = 240,
            ["mpegLowUrl"] = 360,
            ["mpegMediumUrl"] = 480,
            ["mpegHighUrl"] = 720,
            ["mpegFullHdUrl"] = 1080,
            ["mpegQhdUrl"] = 1440,
            ["mpeg2kUrl"] = 2048,
            ["mpeg4kUrl"] = 2160,
        };

    public async Task<IReadOnlyList<CvhPlayerStream>> ResolveAsync(
        string playerLink,
        string? voice,
        CancellationToken cancellationToken)
    {
        var locator = ParseLocator(playerLink);
        var playlist = await CachedAsync(
            $"cvh:playlist:{locator.TitleId}",
            TimeSpan.FromMinutes(10),
            () => GetPlaylistAsync(locator.TitleId, cancellationToken));
        var item = SelectPlaylistItem(playlist, locator.Season, locator.Episode, voice);
        return await GetStreamsAsync(item.VideoId, cancellationToken);
    }

    private async Task<IReadOnlyList<CvhPlaylistItem>> GetPlaylistAsync(
        string titleId,
        CancellationToken cancellationToken)
    {
        var url = $"{ApiBase}/playlist?pub=747&aggr=mali&id={Uri.EscapeDataString(titleId)}";
        var json = await GetStringAsync(GetApiRequest(url), cancellationToken);
        using var document = JsonDocument.Parse(json);
        if (!document.RootElement.TryGetProperty("items", out var items) || items.ValueKind != JsonValueKind.Array)
            throw new ProviderException("AnimeGo/CVH did not return a playlist.");

        var result = new List<CvhPlaylistItem>();
        foreach (var item in items.EnumerateArray())
        {
            var videoId = StringProperty(item, "vkId");
            if (string.IsNullOrWhiteSpace(videoId))
                continue;
            result.Add(new CvhPlaylistItem(
                videoId,
                StringProperty(item, "voiceStudio"),
                StringProperty(item, "voiceType"),
                IntProperty(item, "season", 1),
                IntProperty(item, "episode", 1)));
        }

        return result.Count > 0
            ? result
            : throw new ProviderException("AnimeGo/CVH returned an empty playlist.");
    }

    private async Task<IReadOnlyList<CvhPlayerStream>> GetStreamsAsync(
        string videoId,
        CancellationToken cancellationToken)
    {
        var json = await GetStringAsync(
            GetApiRequest($"{ApiBase}/video/{Uri.EscapeDataString(videoId)}"),
            cancellationToken);
        using var document = JsonDocument.Parse(json);
        if (!document.RootElement.TryGetProperty("sources", out var sources)
            || sources.ValueKind != JsonValueKind.Object)
            throw new ProviderException("AnimeGo/CVH did not return video sources.");

        var streams = new List<CvhPlayerStream>();
        foreach (var source in sources.EnumerateObject())
        {
            if (!QualityBySource.TryGetValue(source.Name, out var height)
                || source.Value.ValueKind != JsonValueKind.String)
                continue;
            var value = source.Value.GetString();
            if (string.IsNullOrWhiteSpace(value))
                continue;
            streams.Add(new CvhPlayerStream(height, ProviderParsing.AbsoluteHttps(value)));
        }

        return streams.Count > 0
            ? streams
            : throw new ProviderException("AnimeGo/CVH did not return a playable stream.");
    }

    private static CvhPlaylistItem SelectPlaylistItem(
        IReadOnlyList<CvhPlaylistItem> playlist,
        int season,
        int episode,
        string? voice)
    {
        var episodeItems = playlist
            .Where(item => item.Season == season && item.Episode == episode)
            .ToArray();
        if (episodeItems.Length == 0)
            throw new ProviderException($"AnimeGo/CVH episode {season}:{episode} was not found.");

        if (string.IsNullOrWhiteSpace(voice))
            return episodeItems[0];

        var wanted = NormalizeVoice(voice);
        return episodeItems.FirstOrDefault(item =>
                   NormalizeVoice(item.Studio) == wanted
                   || NormalizeVoice(item.VoiceType) == wanted)
               ?? episodeItems.FirstOrDefault(item =>
               {
                   var studio = NormalizeVoice(item.Studio);
                   return studio.Length > 0 && (studio.Contains(wanted, StringComparison.Ordinal)
                       || wanted.Contains(studio, StringComparison.Ordinal));
               })
               ?? throw new ProviderException($"AnimeGo/CVH voice '{voice}' was not found.");
    }

    private static CvhLocator ParseLocator(string playerLink)
    {
        var decoded = WebUtility.HtmlDecode(playerLink).Trim();
        if (!Uri.TryCreate(new Uri($"{AnimeGoHost}/"), decoded, out var uri)
            || !uri.Host.Equals("animego.me", StringComparison.OrdinalIgnoreCase))
            throw new ProviderException("AnimeGo returned an unexpected CVH player URL.");

        var segments = uri.AbsolutePath
            .Split('/', StringSplitOptions.RemoveEmptyEntries)
            .Select(Uri.UnescapeDataString)
            .ToArray();
        var iframeIndex = Array.FindIndex(
            segments,
            segment => segment.Equals("cdn-iframe", StringComparison.OrdinalIgnoreCase));
        if (iframeIndex < 0 || iframeIndex + 1 >= segments.Length)
            throw new ProviderException("AnimeGo returned an invalid CVH player URL.");

        var titleId = segments[iframeIndex + 1];
        if (titleId.Length == 0 || titleId.Any(character => !char.IsDigit(character)))
            throw new ProviderException("AnimeGo returned an invalid CVH title id.");

        var remaining = segments.Skip(iframeIndex + 2).ToList();
        if (remaining.Count > 0 && !int.TryParse(remaining[0], out _))
            remaining.RemoveAt(0);
        var season = remaining.Count > 0 && int.TryParse(remaining[0], out var parsedSeason)
            ? parsedSeason
            : 1;
        var episode = remaining.Count > 1 && int.TryParse(remaining[1], out var parsedEpisode)
            ? parsedEpisode
            : 1;
        return new CvhLocator(titleId, season, episode);
    }

    private static string StringProperty(JsonElement element, string name) =>
        element.TryGetProperty(name, out var property) && property.ValueKind == JsonValueKind.String
            ? property.GetString() ?? string.Empty
            : string.Empty;

    private static int IntProperty(JsonElement element, string name, int fallback) =>
        element.TryGetProperty(name, out var property) && property.TryGetInt32(out var value)
            ? value
            : fallback;

    private static string NormalizeVoice(string? value) =>
        string.Concat((value ?? string.Empty).Where(char.IsLetterOrDigit)).ToUpperInvariant();

    private static HttpRequestMessage GetApiRequest(string url)
    {
        var request = Get(url, $"{AnimeGoHost}/");
        // The player runs inside an AnimeGo iframe. CVH accepts its playlist without Origin, but
        // rejects /video/{id} with 403 unless this browser-origin header is present. Keep it scoped
        // to the CVH API: forwarding Origin to the returned media URL makes the CDN reject MP4.
        request.Headers.TryAddWithoutValidation("Origin", AnimeGoHost);
        return request;
    }

    private sealed record CvhLocator(string TitleId, int Season, int Episode);
    private sealed record CvhPlaylistItem(string VideoId, string Studio, string VoiceType, int Season, int Episode);
}

public sealed record CvhPlayerStream(int Height, string Url);
