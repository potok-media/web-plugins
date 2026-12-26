using System.Globalization;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using Microsoft.Extensions.Caching.Memory;

namespace OnlineBalancers.Providers;

/// <summary>
/// Aladin — RU movies, series and anime via the Alloha-backed catalog API and Borth/BNSI player resolver.
/// </summary>
public sealed partial class AladinProvider(HttpClient http, IMemoryCache? cache = null)
    : ProviderBase(http, cache), IOnlineProvider
{
    private const string ApiHost = "https://apbugall.org/v2";
    private const string LinkHost = "https://scalp-as.stloadi.live";
    private const string DefaultToken = "22c8122334d050de1bfc97bd08aa5e";
    private const string ChromeUa =
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36";

    private readonly AladinGuard _guard = new(LinkHost);

    public string Id => "aladin";
    public string Name => "Aladin";
    public ProviderDescriptor Descriptor => new(Id, Name, "general");

    public async Task<IReadOnlyList<SourceItem>> SearchAsync(MediaQuery query, CancellationToken cancellationToken)
    {
        try
        {
            foreach (var (type, parameter) in new[]
            {
                (MediaIdentifierTypes.Tmdb, "tmdb"),
                (MediaIdentifierTypes.Imdb, "imdb"),
                (MediaIdentifierTypes.Kinopoisk, "kp"),
            })
            {
                var value = query.GetIdentifier(type);
                if (string.IsNullOrWhiteSpace(value))
                    continue;
                var root = await CachedAsync(
                    $"aladin:search:{parameter}:{value}",
                    TimeSpan.FromHours(4),
                    () => GetJsonAsync<ContentRoot>(
                        AuthorizedGet($"{ApiHost}/movies/search?{parameter}={Uri.EscapeDataString(value)}"),
                        cancellationToken));
                if (root.Data is not null)
                    return [MapSource(root.Data)];
            }

            var title = query.Title ?? query.OriginalTitle;
            if (string.IsNullOrWhiteSpace(title))
                return [];

            var list = await CachedAsync(
                $"aladin:search:title:{title}",
                TimeSpan.FromHours(4),
                () => GetJsonAsync<SearchRoot>(
                    AuthorizedGet($"{ApiHost}/movies/name/list?name={Uri.EscapeDataString(title)}"),
                    cancellationToken));
            return (list.Data ?? []).Select(MapSource).ToArray();
        }
        catch (ProviderException)
        {
            throw;
        }
        catch (Exception exception) when (exception is HttpRequestException or TaskCanceledException)
        {
            cancellationToken.ThrowIfCancellationRequested();
            throw new ProviderException("Aladin search request failed.");
        }
    }

    public async Task<EpisodesResult> GetEpisodesAsync(SourceSelection selection, CancellationToken cancellationToken)
    {
        var media = await GetMediaAsync(selection.SourceId, cancellationToken);
        var movieToken = media.Token ?? selection.SourceId;

        if (IsMovie(media))
        {
            var audios = new List<AudioItem>();
            var directorsCut = media.Flags?.DirectorsCut == true;
            foreach (var translation in media.Translations ?? [])
            {
                var quality = translation.Uhd ? "2160p" : translation.Quality;
                if (directorsCut && translation.Id == 66)
                {
                    var dcLocator = LocatorCodec.Encode(new AladinLocator(
                        movieToken,
                        translation.Id,
                        null,
                        null,
                        quality,
                        "Режиссерская версия",
                        true));
                    audios.Add(new AudioItem($"{Id}:{movieToken}:movie:{translation.Id}:dc", "Режиссерская версия", dcLocator));
                }

                var voice = string.IsNullOrWhiteSpace(translation.Name)
                    ? $"Перевод {translation.Id}"
                    : translation.Name.Trim();
                var locator = LocatorCodec.Encode(new AladinLocator(
                    movieToken,
                    translation.Id,
                    null,
                    null,
                    quality,
                    voice,
                    false));
                audios.Add(new AudioItem($"{Id}:{movieToken}:movie:{translation.Id}", voice, locator));
            }

            if (audios.Count == 0)
                return new EpisodesResult([], 0);

            return new EpisodesResult(
                [new EpisodeItem(
                    $"{Id}:{movieToken}:movie",
                    1,
                    1,
                    "Фильм",
                    audios[0].Name,
                    null,
                    audios,
                    audios[0].Locator)],
                1);
        }

        var episodes = (media.Seasons ?? [])
            .OrderBy(season => season.Season)
            .SelectMany(season => (season.Episodes ?? [])
                .OrderBy(episode => episode.Episode)
                .Select(episode =>
                {
                    var audios = (episode.Translations ?? []).Select(translation =>
                    {
                        var quality = translation.Uhd ? "2160p" : translation.Quality;
                        var voice = string.IsNullOrWhiteSpace(translation.Name)
                            ? $"Перевод {translation.Id}"
                            : translation.Name.Trim();
                        var locator = LocatorCodec.Encode(new AladinLocator(
                            movieToken,
                            translation.Id,
                            season.Season,
                            episode.Episode,
                            quality,
                            voice,
                            false));
                        return new AudioItem(
                            $"{Id}:{season.Season}:{episode.Episode}:{translation.Id}",
                            voice,
                            locator);
                    }).ToArray();

                    if (audios.Length == 0)
                        return null;

                    return new EpisodeItem(
                        Id: $"{Id}:{movieToken}:{season.Season}:{episode.Episode}",
                        Season: season.Season,
                        Number: episode.Episode,
                        Title: $"{episode.Episode} серия",
                        Voice: audios[0].Name,
                        Url: null,
                        Audios: audios,
                        Locator: audios[0].Locator);
                }))
            .Where(item => item is not null)
            .Cast<EpisodeItem>()
            .ToArray();

        return new EpisodesResult(episodes, episodes.Length == 0 ? 0 : episodes.Max(item => item.Season));
    }

    public async Task<ResolvedPlayback> ResolveAsync(PlaybackSelection selection, CancellationToken cancellationToken)
    {
        AladinLocator locator;
        if (!string.IsNullOrWhiteSpace(selection.Locator))
        {
            locator = LocatorCodec.Decode<AladinLocator>(selection.Locator);
        }
        else
        {
            var media = await GetMediaAsync(selection.SourceId, cancellationToken);
            var movieToken = media.Token ?? selection.SourceId;
            if (IsMovie(media))
            {
                var translation = media.Translations?.FirstOrDefault()
                    ?? throw new ProviderException("Aladin did not return translations.");
                locator = new AladinLocator(
                    movieToken,
                    translation.Id,
                    null,
                    null,
                    translation.Uhd ? "2160p" : translation.Quality,
                    translation.Name,
                    false);
            }
            else
            {
                var season = (media.Seasons ?? []).FirstOrDefault(s => s.Season == (selection.Season ?? 1))
                    ?? media.Seasons?.FirstOrDefault()
                    ?? throw new ProviderException("Aladin did not return seasons.");
                var targetEpisode = selection.Episode is null ? 1 : (int)selection.Episode.Value;
                var episode = (season.Episodes ?? []).FirstOrDefault(e => e.Episode == targetEpisode)
                    ?? season.Episodes?.FirstOrDefault()
                    ?? throw new ProviderException("Aladin did not return episodes.");
                var translation = episode.Translations?.FirstOrDefault()
                    ?? throw new ProviderException("Aladin did not return translations.");
                locator = new AladinLocator(
                    movieToken,
                    translation.Id,
                    season.Season,
                    episode.Episode,
                    translation.Uhd ? "2160p" : translation.Quality,
                    translation.Name,
                    false);
            }
        }

        try
        {
            var bnsi = await ResolveBnsiStreamAsync(locator, cancellationToken);
            var primarySource = bnsi.HlsSource?
                .OrderByDescending(source => source.Default)
                .FirstOrDefault(source => source.Quality is { Count: > 0 });

            var qualities = (primarySource?.Quality ?? [])
                .Where(item => !string.IsNullOrWhiteSpace(item.Value))
                .Select(item => new PlaybackVariant(
                    ProviderParsing.AbsoluteHttps(item.Value),
                    NormalizeQuality(item.Key)))
                .OrderByDescending(item => QualityNumber(item.Quality))
                .ToArray();

            if (qualities.Length == 0)
                throw new ProviderException("Aladin did not return a playable stream.");

            var edgeHash = await _guard.GetTokenAsync(Http, cancellationToken)
                ?? await AladinWsSession.TryGetEdgeHashAsync(bnsi.Pnr, bnsi.Pnk, LinkHost, cancellationToken);

            var headers = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
            {
                ["Origin"] = LinkHost,
                ["Referer"] = $"{LinkHost}/",
                ["User-Agent"] = ChromeUa,
            };
            if (!string.IsNullOrEmpty(edgeHash))
                headers["Accepts-Controls"] = edgeHash;

            return new ResolvedPlayback(
                qualities[0].Url,
                qualities[0].Quality,
                locator.Voice,
                Headers: headers,
                Variants: qualities);
        }
        catch (ProviderException)
        {
            throw;
        }
        catch (Exception exception) when (exception is HttpRequestException or TaskCanceledException)
        {
            cancellationToken.ThrowIfCancellationRequested();
            throw new ProviderException("Aladin playback request failed.");
        }
    }

    private async Task<BnsiResponse> ResolveBnsiStreamAsync(AladinLocator locator, CancellationToken cancellationToken)
    {
        var playerUrl = BuildPlayerUrl(locator);
        var playerReq = new HttpRequestMessage(HttpMethod.Get, playerUrl);
        playerReq.Headers.TryAddWithoutValidation("User-Agent", ChromeUa);
        playerReq.Headers.TryAddWithoutValidation("Referer", $"{LinkHost}/");

        var html = await GetStringAsync(playerReq, cancellationToken);
        var viewportiMatch = ViewportiRegex().Match(html);
        if (!viewportiMatch.Success)
            throw new ProviderException("Aladin player did not expose viewporti.");

        var fileListJson = ExtractFileListJson(html)
            ?? throw new ProviderException("Aladin player did not expose fileList.");

        var actId = ExtractActiveId(fileListJson, locator)
            ?? throw new ProviderException("Aladin player did not contain an active stream id.");

        var borth = AladinBorth.Compute(viewportiMatch.Groups[1].Value);
        var audioParam = locator.TranslationId > 0
            ? locator.TranslationId.ToString(CultureInfo.InvariantCulture)
            : "66";
        var formBody = $"token={Uri.EscapeDataString(DefaultToken)}&av1=true&autoplay=0&audio={Uri.EscapeDataString(audioParam)}";

        var bnsiReq = new HttpRequestMessage(HttpMethod.Post, $"{LinkHost}/bnsi/movies/{Uri.EscapeDataString(actId)}")
        {
            Content = new StringContent(formBody, Encoding.UTF8, "application/x-www-form-urlencoded"),
        };
        bnsiReq.Headers.TryAddWithoutValidation("User-Agent", ChromeUa);
        bnsiReq.Headers.TryAddWithoutValidation("Origin", LinkHost);
        bnsiReq.Headers.TryAddWithoutValidation("Referer", playerUrl);
        bnsiReq.Headers.TryAddWithoutValidation("Borth", borth);
        bnsiReq.Headers.TryAddWithoutValidation("Accept", "application/json, text/plain, */*");
        bnsiReq.Headers.TryAddWithoutValidation("X-Requested-With", "XMLHttpRequest");
        bnsiReq.Headers.TryAddWithoutValidation("Sec-Fetch-Dest", "empty");
        bnsiReq.Headers.TryAddWithoutValidation("Sec-Fetch-Mode", "cors");
        bnsiReq.Headers.TryAddWithoutValidation("Sec-Fetch-Site", "same-origin");

        var response = await GetJsonAsync<BnsiResponse>(bnsiReq, cancellationToken);
        if (response.HlsSource is not { Count: > 0 })
            throw new ProviderException("Aladin did not return a playable stream.");
        return response;
    }

    internal static string? ExtractActiveId(string rawJson, AladinLocator locator)
    {
        JsonDocument doc;
        try
        {
            doc = JsonDocument.Parse(rawJson);
        }
        catch (JsonException)
        {
            try
            {
                doc = JsonDocument.Parse(rawJson.Replace("\\'", "'", StringComparison.Ordinal));
            }
            catch (JsonException)
            {
                return null;
            }
        }

        using (doc)
        {
            var root = doc.RootElement;
            string? actId = null;

            if (root.TryGetProperty("active", out var active) &&
                active.ValueKind == JsonValueKind.Object &&
                active.TryGetProperty("id", out var activeIdProp))
            {
                actId = JsonElementToString(activeIdProp);
            }

            if (root.TryGetProperty("all", out var all) &&
                all.ValueKind == JsonValueKind.Object &&
                locator.TranslationId > 0)
            {
                var trKey = $"t{locator.TranslationId.ToString(CultureInfo.InvariantCulture)}";
                if (locator.Season is > 0 && locator.Episode is > 0)
                {
                    var seasonKey = locator.Season.Value.ToString(CultureInfo.InvariantCulture);
                    var episodeKey = locator.Episode.Value.ToString(CultureInfo.InvariantCulture);
                    if (all.TryGetProperty(seasonKey, out var seasonObj) &&
                        seasonObj.ValueKind == JsonValueKind.Object &&
                        seasonObj.TryGetProperty(episodeKey, out var epObj) &&
                        epObj.ValueKind == JsonValueKind.Object &&
                        epObj.TryGetProperty(trKey, out var trObj) &&
                        trObj.ValueKind == JsonValueKind.Object &&
                        trObj.TryGetProperty("id", out var epIdProp))
                    {
                        var matched = JsonElementToString(epIdProp);
                        if (!string.IsNullOrEmpty(matched))
                            actId = matched;
                    }
                }
                else
                {
                    var order = locator.DirectorsCut
                        ? new[] { "directors", "theatrical" }
                        : new[] { "theatrical", "directors" };

                    foreach (var bucket in order)
                    {
                        if (TryExtractMovieTranslationId(all, bucket, trKey, out var matched))
                        {
                            actId = matched;
                            break;
                        }
                    }
                }
            }

            return actId;
        }
    }

    private static bool TryExtractMovieTranslationId(JsonElement all, string bucket, string trKey, out string? id)
    {
        id = null;
        if (!all.TryGetProperty(bucket, out var bucketObj) || bucketObj.ValueKind != JsonValueKind.Object)
            return false;
        if (!bucketObj.TryGetProperty(trKey, out var trObj) || trObj.ValueKind != JsonValueKind.Object)
            return false;

        foreach (var prop in trObj.EnumerateObject())
        {
            if (prop.Value.ValueKind == JsonValueKind.Object &&
                prop.Value.TryGetProperty("id", out var idProp))
            {
                var candidate = JsonElementToString(idProp);
                if (!string.IsNullOrEmpty(candidate))
                {
                    id = candidate;
                    return true;
                }
            }
        }
        return false;
    }

    private static string? JsonElementToString(JsonElement element) => element.ValueKind switch
    {
        JsonValueKind.String => element.GetString(),
        JsonValueKind.Number => element.GetRawText(),
        _ => null,
    };

    private static string? ExtractFileListJson(string html)
    {
        var single = FileListSingleQuoteRegex().Match(html);
        if (single.Success)
            return single.Groups[1].Value;
        var dbl = FileListDoubleQuoteRegex().Match(html);
        return dbl.Success ? dbl.Groups[1].Value : null;
    }

    private static string BuildPlayerUrl(AladinLocator locator)
    {
        var sb = new StringBuilder();
        sb.Append(LinkHost)
            .Append("/?token=").Append(Uri.EscapeDataString(DefaultToken))
            .Append("&token_movie=").Append(Uri.EscapeDataString(locator.MovieToken));
        if (locator.Season is > 0)
            sb.Append("&season=").Append(locator.Season.Value.ToString(CultureInfo.InvariantCulture));
        if (locator.Episode is > 0)
            sb.Append("&episode=").Append(locator.Episode.Value.ToString(CultureInfo.InvariantCulture));
        if (locator.TranslationId > 0)
            sb.Append("&translation=").Append(locator.TranslationId.ToString(CultureInfo.InvariantCulture));
        return sb.ToString();
    }

    private Task<MediaItem> GetMediaAsync(string sourceId, CancellationToken cancellationToken) =>
        CachedAsync(
            $"aladin:media:{sourceId}",
            TimeSpan.FromMinutes(20),
            async () =>
            {
                var root = await GetJsonAsync<ContentRoot>(
                    AuthorizedGet($"{ApiHost}/movies/token/{Uri.EscapeDataString(sourceId)}"),
                    cancellationToken);
                return root.Data ?? throw new ProviderException("Aladin source was not found.");
            });

    private static HttpRequestMessage AuthorizedGet(string url)
    {
        var request = Get(url);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", DefaultToken);
        request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
        return request;
    }

    private static bool IsMovie(MediaItem item) =>
        item.Seasons is not { Count: > 0 } && item.Category?.Slug is "movie" or "anime";

    private static SourceItem MapSource(MediaItem item) => new(
        "aladin",
        "Aladin",
        item.Token ?? throw new ProviderException("Aladin result has no token."),
        item.Name ?? item.OriginalName ?? "Aladin",
        item.OriginalName,
        item.Year,
        item.Poster,
        item.Flags?.Uhd == true ? "2160p" : NormalizeQuality(item.Translations?.FirstOrDefault()?.Quality ?? "1080p"),
        null,
        IsMovie(item) ? "movie" : "tv");

    private static string NormalizeQuality(string? value)
    {
        if (string.IsNullOrWhiteSpace(value))
            return "1080p";
        var trimmed = value.Trim();
        return int.TryParse(trimmed, NumberStyles.Integer, CultureInfo.InvariantCulture, out _)
            ? $"{trimmed}p"
            : trimmed;
    }

    private static int QualityNumber(string? value)
    {
        var digits = new string((value ?? string.Empty).Where(char.IsDigit).ToArray());
        return int.TryParse(digits, NumberStyles.Integer, CultureInfo.InvariantCulture, out var result) ? result : 0;
    }

    [GeneratedRegex(@"name=[""']viewporti[""']\s+content=[""']([^""']+)[""']", RegexOptions.Compiled)]
    private static partial Regex ViewportiRegex();

    [GeneratedRegex(@"fileList\s*=\s*JSON\.parse\('([^']+)'\);", RegexOptions.Compiled)]
    private static partial Regex FileListSingleQuoteRegex();

    [GeneratedRegex(@"fileList\s*=\s*JSON\.parse\(""([^""]+)""\);", RegexOptions.Compiled)]
    private static partial Regex FileListDoubleQuoteRegex();

    internal sealed record AladinLocator(
        string MovieToken,
        int TranslationId,
        int? Season,
        int? Episode,
        string? Quality,
        string? Voice,
        bool DirectorsCut = false);

    private sealed class ContentRoot { public MediaItem? Data { get; init; } }
    private sealed class SearchRoot { public List<MediaItem>? Data { get; init; } }
    private sealed class MediaItem
    {
        public string? Name { get; init; }
        [JsonPropertyName("original_name")]
        public string? OriginalName { get; init; }
        public int? Year { get; init; }
        public string? Token { get; init; }
        public string? Poster { get; init; }
        public Category? Category { get; init; }
        public List<Translation>? Translations { get; init; }
        public List<SeasonModel>? Seasons { get; init; }
        public Flags? Flags { get; init; }
    }
    private sealed class Category { public string? Slug { get; init; } }
    private sealed class Flags
    {
        public bool Uhd { get; init; }
        [JsonPropertyName("directors_cut")]
        public bool DirectorsCut { get; init; }
    }
    private sealed class SeasonModel
    {
        public int Season { get; init; }
        public List<EpisodeModel>? Episodes { get; init; }
    }
    private sealed class EpisodeModel
    {
        public int Episode { get; init; }
        public List<Translation>? Translations { get; init; }
    }
    private sealed class Translation
    {
        public int Id { get; init; }
        public string? Name { get; init; }
        public string? Quality { get; init; }
        public bool Uhd { get; init; }
    }
    private sealed class BnsiResponse
    {
        public string? Pnr { get; init; }
        public string? Pnk { get; init; }
        public List<HlsSource>? HlsSource { get; init; }
    }
    private sealed class HlsSource
    {
        public bool Default { get; init; }
        public Dictionary<string, string>? Quality { get; init; }
        public Dictionary<string, string>? Reserve { get; init; }
    }
}
