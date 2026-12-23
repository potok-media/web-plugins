using System.Globalization;
using Microsoft.Extensions.Caching.Memory;

namespace OnlineBalancers.Providers;

/// <summary>
/// Lift — RU movies and series via api.zenithjs.ws embed player.
/// </summary>
public sealed class LiftProvider(HttpClient http, IMemoryCache? cache = null)
    : ProviderBase(http, cache), IOnlineProvider
{
    private const string EmbedHost = "https://api.zenithjs.ws";
    private const string ConsumerHost = "lift.com";
    private const string EmbedReferer = "https://lift3.ws";
    private const string MobileUserAgent =
        "Mozilla/5.0 (Linux; Android 14; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36";

    private static readonly IReadOnlyDictionary<string, string> StreamHeaders =
        new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
            ["Origin"] = EmbedReferer,
            ["Referer"] = EmbedReferer + "/",
        };

    public string Id => "lift";
    public string Name => "Lift";
    public ProviderDescriptor Descriptor => new(Id, Name, "general");

    public async Task<IReadOnlyList<SourceItem>> SearchAsync(MediaQuery query, CancellationToken cancellationToken)
    {
        var key = DirectEmbedKey(query);
        if (key is null)
            return [];

        var embed = await LoadEmbedAsync(key, cancellationToken);
        if (embed is null || (string.IsNullOrWhiteSpace(embed.Movie?.Hls) && embed.Serial is not { Length: > 0 }))
            return [];

        var mediaType = embed.Serial is { Length: > 0 } ? "tv" : "movie";
        return
        [
            new SourceItem(
                Id,
                Name,
                key,
                query.Title ?? query.OriginalTitle ?? Name,
                query.OriginalTitle,
                query.Year,
                null,
                "1080p",
                embed.Movie?.VoiceName,
                mediaType),
        ];
    }

    public async Task<EpisodesResult> GetEpisodesAsync(SourceSelection selection, CancellationToken cancellationToken)
    {
        var embed = await LoadEmbedAsync(selection.SourceId, cancellationToken)
            ?? throw new ProviderException("Lift did not return player data.");

        if (embed.Movie is { Hls: { Length: > 0 } hls })
        {
            var voice = string.IsNullOrWhiteSpace(embed.Movie.VoiceName) ? "Основной поток" : embed.Movie.VoiceName;
            var locator = LocatorCodec.Encode(new LiftLocator(NormalizeStreamUrl(hls), voice));
            var audio = new AudioItem($"{Id}:{selection.SourceId}:movie:0", voice, locator);
            return new EpisodesResult(
                [new EpisodeItem($"{Id}:{selection.SourceId}:movie", 1, 1, "Фильм", voice, null, [audio], locator)],
                1);
        }

        if (embed.Serial is not { Length: > 0 })
            return new EpisodesResult([], 0);

        var episodes = new List<EpisodeItem>();
        foreach (var season in embed.Serial.OrderBy(item => item.Season))
        {
            var seasonNumber = season.Season > 0 ? season.Season : 1;
            foreach (var episode in season.Episodes ?? [])
            {
                if (string.IsNullOrWhiteSpace(episode.Hls))
                    continue;
                if (!double.TryParse(episode.Episode?.Trim(), NumberStyles.Float, CultureInfo.InvariantCulture, out var number) || number <= 0)
                    continue;
                var voice = episode.Audio?.Names is { Length: > 0 } names
                    ? string.Join(", ", names.Where(name => !string.IsNullOrWhiteSpace(name)).Select(name => name.Trim()))
                    : "Основной поток";
                if (string.IsNullOrWhiteSpace(voice))
                    voice = "Основной поток";
                var locator = LocatorCodec.Encode(new LiftLocator(NormalizeStreamUrl(episode.Hls), voice));
                var episodeId = $"{Id}:{selection.SourceId}:{seasonNumber}:{number.ToString(CultureInfo.InvariantCulture)}";
                var audio = new AudioItem($"{episodeId}:0", voice, locator);
                episodes.Add(new EpisodeItem(
                    episodeId,
                    seasonNumber,
                    number,
                    $"{number.ToString(CultureInfo.InvariantCulture)} серия",
                    voice,
                    null,
                    [audio],
                    locator));
            }
        }

        var ordered = episodes
            .OrderBy(episode => episode.Season)
            .ThenBy(episode => episode.Number)
            .ToArray();
        return new EpisodesResult(ordered, ordered.Length == 0 ? 0 : ordered.Max(episode => episode.Season));
    }

    public async Task<ResolvedPlayback> ResolveAsync(PlaybackSelection selection, CancellationToken cancellationToken)
    {
        LiftLocator locator;
        if (!string.IsNullOrWhiteSpace(selection.Locator))
        {
            locator = LocatorCodec.Decode<LiftLocator>(selection.Locator);
        }
        else
        {
            var embed = await LoadEmbedAsync(selection.SourceId, cancellationToken)
                ?? throw new ProviderException("Lift did not return player data.");
            if (embed.Movie is { Hls: { Length: > 0 } hls })
            {
                locator = new LiftLocator(NormalizeStreamUrl(hls), embed.Movie.VoiceName);
            }
            else if (embed.Serial is { Length: > 0 })
            {
                var season = embed.Serial.FirstOrDefault(item => item.Season == (selection.Season ?? 1))
                    ?? embed.Serial[0];
                var target = selection.Episode ?? 1;
                var match = (season.Episodes ?? []).FirstOrDefault(ep =>
                    double.TryParse(ep.Episode?.Trim(), NumberStyles.Float, CultureInfo.InvariantCulture, out var num) &&
                    Math.Abs(num - target) < 0.001)
                    ?? (season.Episodes ?? []).FirstOrDefault(ep => !string.IsNullOrWhiteSpace(ep.Hls));
                if (match is null || string.IsNullOrWhiteSpace(match.Hls))
                    throw new ProviderException("Lift did not return a playable episode stream.");
                var voice = match.Audio?.Names is { Length: > 0 } names
                    ? string.Join(", ", names.Where(name => !string.IsNullOrWhiteSpace(name)).Select(name => name.Trim()))
                    : null;
                locator = new LiftLocator(NormalizeStreamUrl(match.Hls), voice);
            }
            else
            {
                throw new ProviderException("Lift did not return a playable stream.");
            }
        }

        if (string.IsNullOrWhiteSpace(locator.Url))
            throw new ProviderException("Lift did not return a playable stream.");

        return new ResolvedPlayback(locator.Url, "1080p", locator.Voice, Headers: StreamHeaders);
    }

    private Task<CollapsProvider.CollapsEmbed?> LoadEmbedAsync(string sourceId, CancellationToken cancellationToken)
    {
        var url = BuildEmbedUrl(sourceId);
        if (url is null)
            return Task.FromResult<CollapsProvider.CollapsEmbed?>(null);

        return CachedAsync(
            $"lift:embed:{sourceId}",
            TimeSpan.FromMinutes(20),
            async () =>
            {
                var request = Get(url, EmbedReferer);
                request.Headers.UserAgent.ParseAdd(MobileUserAgent);
                request.Headers.TryAddWithoutValidation("Origin", EmbedReferer);
                var html = await GetStringAsync(request, cancellationToken);
                return CollapsProvider.ParseEmbed(html);
            });
    }

    private static string? DirectEmbedKey(MediaQuery query)
    {
        var kp = query.GetIdentifier(MediaIdentifierTypes.Kinopoisk);
        if (!string.IsNullOrWhiteSpace(kp) && long.TryParse(kp, out var kpId) && kpId > 0)
            return $"kp:{kpId}";
        var imdb = query.GetIdentifier(MediaIdentifierTypes.Imdb);
        if (!string.IsNullOrWhiteSpace(imdb))
            return $"imdb:{imdb.Trim()}";
        return null;
    }

    private static string? BuildEmbedUrl(string sourceId)
    {
        if (string.IsNullOrWhiteSpace(sourceId))
            return null;
        string? path = sourceId.StartsWith("kp:", StringComparison.OrdinalIgnoreCase)
            ? $"/embed/kp/{Uri.EscapeDataString(sourceId[3..])}"
            : sourceId.StartsWith("imdb:", StringComparison.OrdinalIgnoreCase)
                ? $"/embed/imdb/{Uri.EscapeDataString(sourceId[5..])}"
                : null;
        return path is null ? null : $"{EmbedHost}{path}?host={ConsumerHost}";
    }

    private static string NormalizeStreamUrl(string url) =>
        url.Replace("\\u0026", "&", StringComparison.Ordinal).Replace("\\/", "/", StringComparison.Ordinal);

    private sealed record LiftLocator(string Url, string? Voice);
}
