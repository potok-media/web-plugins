using System.Globalization;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using Microsoft.Extensions.Caching.Memory;

namespace OnlineBalancers.Providers;

/// <summary>
/// Collaps — RU movies and series via the Collaps embed player and bhcesh catalog search.
/// </summary>
public sealed partial class CollapsProvider(HttpClient http, IMemoryCache? cache = null)
    : ProviderBase(http, cache), IOnlineProvider
{
    private const string EmbedHost = "https://api.luxembd.ws";
    private const string SearchHost = "https://api.bhcesh.me";
    private const string SearchToken = "eedefb541aeba871dcfc756e6b31c02e";
    private const string Origin = "https://kinokrad.my";

    private static readonly IReadOnlyDictionary<string, string> StreamHeaders =
        new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
            ["Origin"] = Origin,
        };

    private static readonly JsonSerializerOptions SerializerOptions = new(JsonSerializerDefaults.Web)
    {
        AllowTrailingCommas = true,
    };

    public string Id => "collaps";
    public string Name => "Collaps";
    public ProviderDescriptor Descriptor => new(Id, Name, "general");

    public async Task<IReadOnlyList<SourceItem>> SearchAsync(MediaQuery query, CancellationToken cancellationToken)
    {
        var directKey = DirectEmbedKey(query);
        if (directKey is not null)
        {
            var embed = await LoadEmbedAsync(directKey, cancellationToken);
            if (embed is not null && HasPlayableData(embed))
            {
                var mediaType = embed.Serial is { Length: > 0 } ? "tv" : "movie";
                return
                [
                    new SourceItem(
                        Id,
                        Name,
                        directKey,
                        query.Title ?? query.OriginalTitle ?? Name,
                        query.OriginalTitle,
                        query.Year,
                        null,
                        "1080p",
                        embed.Movie?.VoiceName,
                        mediaType),
                ];
            }
        }

        var title = query.Title ?? query.OriginalTitle;
        if (string.IsNullOrWhiteSpace(title))
            return [];

        return await CachedAsync<IReadOnlyList<SourceItem>>(
            $"collaps:search:{title}:{query.Year}",
            TimeSpan.FromHours(4),
            async () =>
            {
                var url = $"{SearchHost}/list?token={SearchToken}&name={Uri.EscapeDataString(title)}";
                var root = await GetJsonAsync<CollapsSearchRoot>(GetCollaps(url), cancellationToken);
                var fallbackType = string.Equals(query.Type, "movie", StringComparison.OrdinalIgnoreCase) ? "movie" : "tv";
                return (root.Results ?? [])
                    .Where(item => item.Id > 0)
                    .Select(item => new SourceItem(
                        Id,
                        Name,
                        $"movie:{item.Id}",
                        JoinTitles(item.Name, item.OriginName),
                        item.OriginName,
                        item.Year is > 0 ? item.Year : null,
                        item.Poster,
                        "1080p",
                        null,
                        fallbackType))
                    .ToArray();
            });
    }

    public async Task<EpisodesResult> GetEpisodesAsync(SourceSelection selection, CancellationToken cancellationToken)
    {
        var embed = await LoadEmbedAsync(selection.SourceId, cancellationToken)
            ?? throw new ProviderException("Collaps did not return player data.");

        if (embed.Movie is { Hls: { Length: > 0 } hls })
        {
            var voice = string.IsNullOrWhiteSpace(embed.Movie.VoiceName) ? "Основной поток" : embed.Movie.VoiceName;
            var locator = LocatorCodec.Encode(new CollapsLocator(NormalizeStreamUrl(hls), voice));
            var audio = new AudioItem($"{Id}:{selection.SourceId}:movie:0", voice, locator);
            return new EpisodesResult(
                [new EpisodeItem(
                    $"{Id}:{selection.SourceId}:movie",
                    1,
                    1,
                    "Фильм",
                    voice,
                    null,
                    [audio],
                    locator)],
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
                var stream = episode.Hls;
                if (string.IsNullOrWhiteSpace(stream))
                    continue;
                var number = ParseEpisodeNumber(episode.Episode);
                if (number <= 0)
                    continue;
                var voice = episode.Audio?.Names is { Length: > 0 } names
                    ? string.Join(", ", names.Where(name => !string.IsNullOrWhiteSpace(name)).Select(name => name.Trim()))
                    : "Основной поток";
                if (string.IsNullOrWhiteSpace(voice))
                    voice = "Основной поток";
                var locator = LocatorCodec.Encode(new CollapsLocator(NormalizeStreamUrl(stream), voice));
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
        CollapsLocator locator;
        if (!string.IsNullOrWhiteSpace(selection.Locator))
        {
            locator = LocatorCodec.Decode<CollapsLocator>(selection.Locator);
        }
        else
        {
            var embed = await LoadEmbedAsync(selection.SourceId, cancellationToken)
                ?? throw new ProviderException("Collaps did not return player data.");
            if (embed.Movie is { Hls: { Length: > 0 } hls })
            {
                locator = new CollapsLocator(NormalizeStreamUrl(hls), embed.Movie.VoiceName);
            }
            else if (embed.Serial is { Length: > 0 })
            {
                var season = embed.Serial.FirstOrDefault(item => item.Season == (selection.Season ?? 1))
                    ?? embed.Serial[0];
                var targetEpisode = selection.Episode ?? 1;
                var match = (season.Episodes ?? []).FirstOrDefault(ep =>
                    Math.Abs(ParseEpisodeNumber(ep.Episode) - targetEpisode) < 0.001)
                    ?? (season.Episodes ?? []).FirstOrDefault(ep => !string.IsNullOrWhiteSpace(ep.Hls));
                if (match is null || string.IsNullOrWhiteSpace(match.Hls))
                    throw new ProviderException("Collaps did not return a playable episode stream.");
                var voice = match.Audio?.Names is { Length: > 0 } names
                    ? string.Join(", ", names.Where(name => !string.IsNullOrWhiteSpace(name)).Select(name => name.Trim()))
                    : null;
                locator = new CollapsLocator(NormalizeStreamUrl(match.Hls), voice);
            }
            else
            {
                throw new ProviderException("Collaps did not return a playable stream.");
            }
        }

        if (string.IsNullOrWhiteSpace(locator.Url))
            throw new ProviderException("Collaps did not return a playable stream.");

        return new ResolvedPlayback(
            locator.Url,
            "1080p",
            locator.Voice,
            Headers: StreamHeaders);
    }

    private Task<CollapsEmbed?> LoadEmbedAsync(string sourceId, CancellationToken cancellationToken)
    {
        var embedUrl = BuildEmbedUrl(sourceId);
        if (embedUrl is null)
            return Task.FromResult<CollapsEmbed?>(null);

        return CachedAsync(
            $"collaps:embed:{sourceId}",
            TimeSpan.FromMinutes(20),
            async () =>
            {
                var html = await GetStringAsync(GetCollaps(embedUrl), cancellationToken);
                return ParseEmbed(html);
            });
    }

    internal static CollapsEmbed? ParseEmbed(string html)
    {
        if (string.IsNullOrWhiteSpace(html))
            return null;

        var seasonsIndex = html.IndexOf("seasons:", StringComparison.Ordinal);
        if (seasonsIndex >= 0)
        {
            var start = html.IndexOf('[', seasonsIndex);
            var end = start >= 0 ? FindMatchingBracket(html, start, '[', ']') : -1;
            if (start >= 0 && end > start)
            {
                var json = html[start..(end + 1)];
                try
                {
                    var seasons = JsonSerializer.Deserialize<CollapsSeason[]>(json, SerializerOptions);
                    if (seasons is { Length: > 0 })
                        return new CollapsEmbed(null, seasons);
                }
                catch (JsonException)
                {
                    return null;
                }
            }
        }

        var playerMatch = MakePlayerRegex().Match(html);
        if (!playerMatch.Success)
            return null;

        var slice = html[playerMatch.Index..];
        var hlsMatch = MovieHlsRegex().Match(slice);
        if (!hlsMatch.Success)
            return null;

        var audioMatch = MovieAudioRegex().Match(slice);
        var voice = audioMatch.Success
            ? CleanVoice(audioMatch.Groups[1].Value)
            : "Основной поток";
        return new CollapsEmbed(new CollapsMovie(hlsMatch.Groups[1].Value, voice), null);
    }

    private static int FindMatchingBracket(string text, int openIndex, char openChar, char closeChar)
    {
        var depth = 0;
        var inString = false;
        var escaped = false;
        for (var i = openIndex; i < text.Length; i++)
        {
            var c = text[i];
            if (escaped)
            {
                escaped = false;
                continue;
            }
            if (c == '\\' && inString)
            {
                escaped = true;
                continue;
            }
            if (c == '"')
            {
                inString = !inString;
                continue;
            }
            if (inString)
                continue;
            if (c == openChar)
                depth++;
            else if (c == closeChar)
            {
                depth--;
                if (depth == 0)
                    return i;
            }
        }
        return -1;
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
        if (sourceId.StartsWith("kp:", StringComparison.OrdinalIgnoreCase))
            return $"{EmbedHost}/embed/kp/{Uri.EscapeDataString(sourceId[3..])}";
        if (sourceId.StartsWith("imdb:", StringComparison.OrdinalIgnoreCase))
            return $"{EmbedHost}/embed/imdb/{Uri.EscapeDataString(sourceId[5..])}";
        if (sourceId.StartsWith("movie:", StringComparison.OrdinalIgnoreCase))
            return $"{EmbedHost}/embed/movie/{Uri.EscapeDataString(sourceId[6..])}";
        if (long.TryParse(sourceId, out var numericId) && numericId > 0)
            return $"{EmbedHost}/embed/movie/{numericId}";
        return null;
    }

    private static HttpRequestMessage GetCollaps(string url)
    {
        var request = Get(url);
        request.Headers.TryAddWithoutValidation("Origin", Origin);
        return request;
    }

    private static bool HasPlayableData(CollapsEmbed embed) =>
        !string.IsNullOrWhiteSpace(embed.Movie?.Hls) || embed.Serial is { Length: > 0 };

    private static string NormalizeStreamUrl(string url) =>
        url.Replace("\\u0026", "&", StringComparison.Ordinal).Replace("\\/", "/", StringComparison.Ordinal);

    private static string CleanVoice(string raw)
    {
        var cleaned = raw.Replace("\"", string.Empty, StringComparison.Ordinal)
            .Replace("delete", string.Empty, StringComparison.Ordinal)
            .Replace(",", ", ", StringComparison.Ordinal)
            .Trim(' ', ',');
        return string.IsNullOrWhiteSpace(cleaned) ? "Основной поток" : cleaned;
    }

    private static double ParseEpisodeNumber(string? value) =>
        double.TryParse(value?.Trim(), NumberStyles.Float, CultureInfo.InvariantCulture, out var parsed)
            ? parsed
            : 0;

    private static string JoinTitles(string? title, string? original) =>
        !string.IsNullOrWhiteSpace(title) && !string.IsNullOrWhiteSpace(original) && original != title
            ? $"{title} / {original}"
            : title ?? original ?? "Collaps";

    [GeneratedRegex(@"makePlayer\(\{", RegexOptions.Compiled)]
    private static partial Regex MakePlayerRegex();

    [GeneratedRegex(@"hls:\s*""(https?://[^""]+\.m3u[^""]*)""", RegexOptions.Compiled)]
    private static partial Regex MovieHlsRegex();

    [GeneratedRegex(@"audio:\s*\{\s*""names""\s*:\s*\[""([^""]+)""", RegexOptions.Compiled)]
    private static partial Regex MovieAudioRegex();

    internal sealed record CollapsEmbed(CollapsMovie? Movie, CollapsSeason[]? Serial);
    internal sealed record CollapsMovie(string Hls, string VoiceName);

    internal sealed record CollapsSeason(
        [property: JsonPropertyName("season")] int Season,
        [property: JsonPropertyName("episodes")] CollapsEpisode[]? Episodes);

    internal sealed record CollapsEpisode(
        [property: JsonPropertyName("episode")] string? Episode,
        [property: JsonPropertyName("hls")] string? Hls,
        [property: JsonPropertyName("audio")] CollapsAudio? Audio);

    internal sealed record CollapsAudio(
        [property: JsonPropertyName("names")] string[]? Names);

    private sealed record CollapsSearchRoot(
        [property: JsonPropertyName("results")] CollapsSearchItem[]? Results);

    private sealed record CollapsSearchItem(
        [property: JsonPropertyName("id")] int Id,
        [property: JsonPropertyName("name")] string? Name,
        [property: JsonPropertyName("origin_name")] string? OriginName,
        [property: JsonPropertyName("year")] int Year,
        [property: JsonPropertyName("poster")] string? Poster);

    private sealed record CollapsLocator(string Url, string? Voice);
}
