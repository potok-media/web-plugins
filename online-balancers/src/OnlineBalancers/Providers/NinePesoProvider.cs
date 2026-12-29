using System.Globalization;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.Extensions.Caching.Memory;

namespace OnlineBalancers.Providers;

/// <summary>
/// NinePeso — RU movies and series via tartugi ChangeCDN lookup and videobalanser.cc HLS API.
/// </summary>
public sealed partial class NinePesoProvider(HttpClient http, IMemoryCache? cache = null)
    : ProviderBase(http, cache), IOnlineProvider
{
    private const string SiteHost = "https://231126.tartugi.name";
    private const string ApiHost = "https://videobalanser.cc";

    private static readonly IReadOnlyDictionary<string, string> StreamHeaders =
        new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
            ["Origin"] = ApiHost,
            ["Referer"] = ApiHost + "/",
        };

    public string Id => "ninepeso";
    public string Name => "NinePeso";
    public ProviderDescriptor Descriptor => new(Id, Name, "general");

    public async Task<IReadOnlyList<SourceItem>> SearchAsync(MediaQuery query, CancellationToken cancellationToken)
    {
        var kp = query.GetIdentifier(MediaIdentifierTypes.Kinopoisk);
        var imdb = query.GetIdentifier(MediaIdentifierTypes.Imdb);
        if (string.IsNullOrWhiteSpace(kp) && string.IsNullOrWhiteSpace(imdb))
            return [];

        var identity = await ResolveIdentityAsync(kp, imdb, query.Type, cancellationToken);
        if (identity is null)
            return [];

        var data = await LoadMetadataAsync(identity.IsSerial, identity.Id, identity.EmbedUrl, cancellationToken);
        if (data is null)
            return [];

        var title = ReadString(data.RootElement, "ru_title") ?? query.Title ?? query.OriginalTitle ?? Name;
        var orig = ReadString(data.RootElement, "orig_title") ?? query.OriginalTitle;
        var released = ReadString(data.RootElement, "released");
        int? year = released is { Length: >= 4 } && int.TryParse(released[..4], out var parsedYear)
            ? parsedYear
            : query.Year;

        return
        [
            new SourceItem(
                Id,
                Name,
                $"{(identity.IsSerial ? "tv" : "movie")}:{identity.Id}",
                JoinTitles(title, orig),
                orig,
                year,
                null,
                "1080p",
                null,
                identity.IsSerial ? "tv" : "movie"),
        ];
    }

    public async Task<EpisodesResult> GetEpisodesAsync(SourceSelection selection, CancellationToken cancellationToken)
    {
        var (isSerial, contentId) = ParseSourceId(selection.SourceId);
        using var data = await LoadMetadataAsync(isSerial, contentId, ApiHost + "/", cancellationToken)
            ?? throw new ProviderException("NinePeso did not return catalog metadata.");

        if (!isSerial)
        {
            var audios = ReadMediaAudios(data.RootElement, $"{Id}:{contentId}:movie");
            if (audios.Count == 0)
                return new EpisodesResult([], 0);
            return new EpisodesResult(
                [new EpisodeItem($"{Id}:{contentId}:movie", 1, 1, "Фильм", audios[0].Name, null, audios, audios[0].Locator)],
                1);
        }

        if (!data.RootElement.TryGetProperty("seasons", out var seasons) || seasons.ValueKind != JsonValueKind.Array)
            return new EpisodesResult([], 0);

        var episodes = new List<EpisodeItem>();
        var seasonIndex = 0;
        foreach (var seasonElem in seasons.EnumerateArray())
        {
            seasonIndex++;
            var seasonNumber = ReadInt(seasonElem, "season_number")
                ?? ReadInt(seasonElem, "number")
                ?? ReadInt(seasonElem, "season")
                ?? seasonIndex;
            if (!seasonElem.TryGetProperty("episodes", out var epArray) || epArray.ValueKind != JsonValueKind.Array)
                continue;
            var epIndex = 0;
            foreach (var epElem in epArray.EnumerateArray())
            {
                epIndex++;
                var epNumber = ReadInt(epElem, "episode_number")
                    ?? ReadInt(epElem, "number")
                    ?? ReadInt(epElem, "episode")
                    ?? epIndex;
                var episodeId = $"{Id}:{contentId}:{seasonNumber}:{epNumber}";
                var audios = ReadMediaAudios(epElem, episodeId);
                if (audios.Count == 0)
                    continue;
                episodes.Add(new EpisodeItem(
                    episodeId,
                    seasonNumber,
                    epNumber,
                    $"{epNumber} серия",
                    audios[0].Name,
                    null,
                    audios,
                    audios[0].Locator));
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
        NinePesoLocator locator;
        if (!string.IsNullOrWhiteSpace(selection.Locator))
        {
            locator = LocatorCodec.Decode<NinePesoLocator>(selection.Locator);
        }
        else
        {
            var catalog = await GetEpisodesAsync(new(selection.SourceId, selection.Query), cancellationToken);
            var episode = catalog.Episodes.FirstOrDefault(item =>
                (selection.Season is null || item.Season == selection.Season) &&
                (selection.Episode is null || item.Number == selection.Episode));
            var audio = episode?.Audios.FirstOrDefault(item => string.IsNullOrWhiteSpace(selection.Voice) ||
                string.Equals(item.Name, selection.Voice, StringComparison.OrdinalIgnoreCase))
                ?? throw new ProviderException("NinePeso did not return a playable stream.");
            locator = LocatorCodec.Decode<NinePesoLocator>(audio.Locator);
        }

        var url = !string.IsNullOrWhiteSpace(locator.StreamUrl)
            ? locator.StreamUrl
            : $"{ApiHost}/api/stream/{locator.MediaId}/hls.m3u8";
        return new ResolvedPlayback(url, "1080p", locator.Voice, Headers: StreamHeaders);
    }

    private Task<NinePesoIdentity?> ResolveIdentityAsync(
        string? kp,
        string? imdb,
        string? queryType,
        CancellationToken cancellationToken)
    {
        var kpValue = long.TryParse(kp, out var parsedKp) && parsedKp > 0 ? parsedKp : 0;
        var imdbValue = !string.IsNullOrWhiteSpace(imdb) ? imdb.Trim() : string.Empty;
        return CachedAsync<NinePesoIdentity?>(
            $"ninepeso:id:{kpValue}:{imdbValue}:{queryType}",
            TimeSpan.FromHours(4),
            async () =>
            {
                var cdnUrl = $"{SiteHost}/CDN/ChangeCDN.php?kpid={kpValue}&imdbid={Uri.EscapeDataString(imdbValue)}" +
                    "&tmdbid=&all=yes&ok=&ok2=&youtube=&youtube-ost=&youtube-list=&youtube-fakti=";
                var request = Get(cdnUrl, SiteHost + "/");
                request.Headers.TryAddWithoutValidation("X-Requested-With", "XMLHttpRequest");
                var cdnResponse = await GetStringAsync(request, cancellationToken);
                var embedMatch = EmbedUrlRegex().Match(cdnResponse);
                if (!embedMatch.Success)
                    return null;

                var embedUrl = embedMatch.Value;
                var embedHtml = await GetStringAsync(Get(embedUrl, SiteHost + "/"), cancellationToken);
                var movieMatch = MovieIdRegex().Match(embedHtml);
                var seriesMatch = SeriesIdRegex().Match(embedHtml);
                var movieId = 0;
                var seriesId = 0;
                var hasMovie = movieMatch.Success && int.TryParse(movieMatch.Groups[1].Value, out movieId) && movieId > 0;
                var hasSeries = seriesMatch.Success && int.TryParse(seriesMatch.Groups[1].Value, out seriesId) && seriesId > 0;

                var wantSerial = !string.Equals(queryType, "movie", StringComparison.OrdinalIgnoreCase);
                if (wantSerial && hasSeries)
                    return new NinePesoIdentity(seriesId, true, embedUrl);
                if (!wantSerial && hasMovie)
                    return new NinePesoIdentity(movieId, false, embedUrl);
                if (hasSeries)
                    return new NinePesoIdentity(seriesId, true, embedUrl);
                if (hasMovie)
                    return new NinePesoIdentity(movieId, false, embedUrl);
                return null;
            });
    }

    private async Task<JsonDocument?> LoadMetadataAsync(
        bool isSerial,
        int id,
        string referer,
        CancellationToken cancellationToken)
    {
        var endpoint = isSerial ? "tv-series" : "movies";
        var json = await CachedAsync(
            $"ninepeso:meta:{endpoint}:{id}",
            TimeSpan.FromMinutes(20),
            () => GetStringAsync(Get($"{ApiHost}/api/{endpoint}/{id}/", referer), cancellationToken));
        return string.IsNullOrWhiteSpace(json) ? null : JsonDocument.Parse(json);
    }

    private static List<AudioItem> ReadMediaAudios(JsonElement container, string prefix)
    {
        var audios = new List<AudioItem>();
        if (!container.TryGetProperty("media", out var mediaArray) || mediaArray.ValueKind != JsonValueKind.Array)
            return audios;

        foreach (var item in mediaArray.EnumerateArray())
        {
            var mediaId = ReadLong(item, "id") ?? 0;
            if (mediaId <= 0)
                continue;
            var baseVoice = CleanVoice(ReadString(item, "translation") ?? ReadString(item, "name"));

            if (item.TryGetProperty("audio_tracks", out var tracks) &&
                tracks.ValueKind == JsonValueKind.Array &&
                tracks.GetArrayLength() > 0)
            {
                foreach (var track in tracks.EnumerateArray())
                {
                    var streamPath = ReadString(track, "stream_path");
                    var trackVoice = CleanVoice(ReadString(track, "name") ?? ReadString(track, "title") ?? baseVoice);
                    var locator = LocatorCodec.Encode(new NinePesoLocator(mediaId, streamPath, trackVoice));
                    audios.Add(new AudioItem($"{prefix}:{audios.Count}", trackVoice, locator));
                }
            }
            else
            {
                var locator = LocatorCodec.Encode(new NinePesoLocator(mediaId, null, baseVoice));
                audios.Add(new AudioItem($"{prefix}:{audios.Count}", baseVoice, locator));
            }
        }

        return audios;
    }

    private static (bool IsSerial, int Id) ParseSourceId(string sourceId)
    {
        var parts = sourceId.Split(':', 2);
        if (parts.Length == 2 && int.TryParse(parts[1], out var id) && id > 0)
            return (string.Equals(parts[0], "tv", StringComparison.OrdinalIgnoreCase), id);
        throw new ProviderException("NinePeso source id is invalid.");
    }

    private static string CleanVoice(string? name)
    {
        if (string.IsNullOrWhiteSpace(name))
            return "Основной поток";
        var cleaned = ResolutionTagRegex().Replace(name.Trim(), string.Empty).Trim(' ', '·', '|', '-', '/');
        return string.IsNullOrWhiteSpace(cleaned) ? "Основной поток" : cleaned;
    }

    private static string? ReadString(JsonElement element, string name) =>
        element.TryGetProperty(name, out var prop) && prop.ValueKind == JsonValueKind.String
            ? prop.GetString()
            : null;

    private static int? ReadInt(JsonElement element, string name) =>
        element.TryGetProperty(name, out var prop) && prop.TryGetInt32(out var val) ? val : null;

    private static long? ReadLong(JsonElement element, string name) =>
        element.TryGetProperty(name, out var prop) && prop.TryGetInt64(out var val) ? val : null;

    private static string JoinTitles(string? title, string? original) =>
        !string.IsNullOrWhiteSpace(title) && !string.IsNullOrWhiteSpace(original) && original != title
            ? $"{title} / {original}"
            : title ?? original ?? "NinePeso";

    [GeneratedRegex(@"https://videobalanser\.cc/embed/[A-Za-z0-9_-]+", RegexOptions.IgnoreCase | RegexOptions.Compiled)]
    private static partial Regex EmbedUrlRegex();

    [GeneratedRegex(@"\bmovieId=(\d+)", RegexOptions.Compiled)]
    private static partial Regex MovieIdRegex();

    [GeneratedRegex(@"\btvSeriesId=(\d+)", RegexOptions.Compiled)]
    private static partial Regex SeriesIdRegex();

    [GeneratedRegex(@"\b(?:2160|1440|1080|720|480|360)p\b", RegexOptions.IgnoreCase | RegexOptions.Compiled)]
    private static partial Regex ResolutionTagRegex();

    private sealed record NinePesoIdentity(int Id, bool IsSerial, string EmbedUrl);
    private sealed record NinePesoLocator(long MediaId, string? StreamUrl, string? Voice);
}
