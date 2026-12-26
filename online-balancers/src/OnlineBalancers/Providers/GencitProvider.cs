using System.Globalization;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using Microsoft.Extensions.Caching.Memory;

namespace OnlineBalancers.Providers;

/// <summary>
/// Gencit — RU series via malsed.site catalog API and ylitron.pro player (/lat/{playlist} + /videos.php).
/// </summary>
public sealed partial class GencitProvider(HttpClient http, IMemoryCache? cache = null)
    : ProviderBase(http, cache), IOnlineProvider
{
    private const string ApiHost = "https://malsed.site";
    private const string PlayerHost = "https://ylitron.pro";

    private static readonly IReadOnlyDictionary<string, string> StreamHeaders =
        new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
            ["Origin"] = PlayerHost,
            ["Referer"] = PlayerHost + "/",
        };

    private static readonly JsonSerializerOptions SerializerOptions = new(JsonSerializerDefaults.Web)
    {
        PropertyNameCaseInsensitive = true,
    };

    public string Id => "gencit";
    public string Name => "Gencit";
    public ProviderDescriptor Descriptor => new(Id, Name, "general");

    public async Task<IReadOnlyList<SourceItem>> SearchAsync(MediaQuery query, CancellationToken cancellationToken)
    {
        if (string.Equals(query.Type, "movie", StringComparison.OrdinalIgnoreCase))
            return [];

        var apiData = await ResolvePlaylistAsync(query, cancellationToken);
        if (apiData is not { PlaylistId: > 0 })
            return [];

        var quality = apiData.MaxQuality is > 0 ? $"{apiData.MaxQuality}p" : "1080p";
        return
        [
            new SourceItem(
                Id,
                Name,
                apiData.PlaylistId.ToString(CultureInfo.InvariantCulture),
                JoinTitles(apiData.Title ?? query.Title, apiData.TitleOriginal ?? apiData.TitleEn ?? query.OriginalTitle),
                apiData.TitleOriginal ?? apiData.TitleEn ?? query.OriginalTitle,
                apiData.Year is > 0 ? apiData.Year : query.Year,
                null,
                quality,
                null,
                "tv"),
        ];
    }

    public async Task<EpisodesResult> GetEpisodesAsync(SourceSelection selection, CancellationToken cancellationToken)
    {
        if (!int.TryParse(selection.SourceId, out var playlistId) || playlistId <= 0)
            throw new ProviderException("Gencit playlist id is invalid.");

        var page = await LoadPageAsync(playlistId, 0, 0, 0, cancellationToken)
            ?? throw new ProviderException("Gencit did not return player data.");

        var episodes = new List<EpisodeItem>();
        for (var i = 0; i < page.Seasons.Count; i++)
        {
            var seasonNumber = page.StartSeason + i;
            foreach (var ep in page.Seasons[i])
            {
                if (ep.Num <= 0)
                    continue;
                var episodeId = $"{Id}:{playlistId}:{seasonNumber}:{ep.Num}";
                var audios = ep.Voices
                    .Where(v => v.VoiceId > 0)
                    .Select((v, index) =>
                    {
                        var voiceName = page.Voices.TryGetValue(v.VoiceId, out var name) && !string.IsNullOrWhiteSpace(name)
                            ? name.Trim()
                            : $"Озвучка {v.VoiceId}";
                        var locator = LocatorCodec.Encode(new GencitLocator(
                            playlistId, v.VideoId, seasonNumber, ep.Num, v.VoiceId, voiceName));
                        return new AudioItem($"{episodeId}:{index}", voiceName, locator);
                    })
                    .ToArray();
                if (audios.Length == 0)
                    continue;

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

        return new EpisodesResult(
            episodes,
            episodes.Count == 0 ? 0 : episodes.Max(episode => episode.Season));
    }

    public async Task<ResolvedPlayback> ResolveAsync(PlaybackSelection selection, CancellationToken cancellationToken)
    {
        GencitLocator locator;
        if (!string.IsNullOrWhiteSpace(selection.Locator))
        {
            locator = LocatorCodec.Decode<GencitLocator>(selection.Locator);
        }
        else
        {
            if (!int.TryParse(selection.SourceId, out var playlistId) || playlistId <= 0)
                throw new ProviderException("Gencit playlist id is invalid.");
            locator = new GencitLocator(playlistId, 0, selection.Season ?? 1, (int)(selection.Episode ?? 1), 0, null);
        }

        string? hls = null;
        if (locator.VideoId > 0)
            hls = await TryLoadVideoHlsAsync(locator.PlaylistId, locator.VideoId, cancellationToken);

        if (string.IsNullOrWhiteSpace(hls))
        {
            var page = await LoadPageAsync(locator.PlaylistId, locator.Season, locator.Episode, locator.VoiceId, cancellationToken);
            hls = page?.Video;
        }

        if (string.IsNullOrWhiteSpace(hls))
            throw new ProviderException("Gencit did not return a playable stream.");

        return new ResolvedPlayback(hls, "1080p", locator.VoiceName, Headers: StreamHeaders);
    }

    private async Task<GencitApiData?> ResolvePlaylistAsync(MediaQuery query, CancellationToken cancellationToken)
    {
        var kp = query.GetIdentifier(MediaIdentifierTypes.Kinopoisk);
        if (!string.IsNullOrWhiteSpace(kp) && long.TryParse(kp, out var kpId) && kpId > 0)
        {
            var data = await TryFetchApiAsync(kpId.ToString(CultureInfo.InvariantCulture), cancellationToken);
            if (data is { PlaylistId: > 0 })
                return data;
        }

        var imdb = query.GetIdentifier(MediaIdentifierTypes.Imdb)?.Trim().ToLowerInvariant();
        if (!string.IsNullOrWhiteSpace(imdb))
        {
            var normalized = imdb.StartsWith("tt", StringComparison.Ordinal) ? imdb : $"tt{imdb}";
            var data = await TryFetchApiAsync(normalized, cancellationToken);
            if (data is { PlaylistId: > 0 })
                return data;

            // malsed.site sometimes strips leading zeros from IMDb ids (e.g. tt0944947 -> tt944947).
            var unpadded = "tt" + normalized[2..].TrimStart('0');
            if (!string.Equals(unpadded, normalized, StringComparison.Ordinal) && unpadded.Length > 2)
            {
                data = await TryFetchApiAsync(unpadded, cancellationToken);
                if (data is { PlaylistId: > 0 })
                    return data;
            }
        }

        return null;
    }

    private Task<GencitApiData?> TryFetchApiAsync(string externalId, CancellationToken cancellationToken) =>
        CachedAsync<GencitApiData?>(
            $"gencit:api:{externalId}",
            TimeSpan.FromHours(4),
            async () =>
            {
                try
                {
                    var url = $"{ApiHost}/api/{Uri.EscapeDataString(externalId)}";
                    var json = await GetStringAsync(Get(url), cancellationToken);
                    if (string.IsNullOrWhiteSpace(json) || !json.TrimStart().StartsWith('{'))
                        return null;
                    return JsonSerializer.Deserialize<GencitApiData>(json, SerializerOptions);
                }
                catch (HttpRequestException)
                {
                    cancellationToken.ThrowIfCancellationRequested();
                    return null;
                }
            });

    private async Task<string?> TryLoadVideoHlsAsync(int playlistId, long videoId, CancellationToken cancellationToken)
    {
        try
        {
            var url = $"{PlayerHost}/videos.php?id={videoId}";
            var json = await GetStringAsync(Get(url, $"{PlayerHost}/lat/{playlistId}"), cancellationToken);
            if (string.IsNullOrWhiteSpace(json))
                return null;
            using var doc = JsonDocument.Parse(json);
            var root = doc.RootElement;
            if (root.TryGetProperty("video", out var v) && v.ValueKind == JsonValueKind.String)
                return v.GetString();
            if (root.TryGetProperty("file", out var f) && f.ValueKind == JsonValueKind.String)
                return f.GetString();
            if (root.TryGetProperty("hls", out var h) && h.ValueKind == JsonValueKind.String)
                return h.GetString();
            return null;
        }
        catch (Exception)
        {
            cancellationToken.ThrowIfCancellationRequested();
            return null;
        }
    }

    private Task<GencitPage?> LoadPageAsync(
        int playlistId,
        int season,
        int episode,
        int voiceId,
        CancellationToken cancellationToken)
    {
        var query = new List<string>();
        if (season > 0) query.Add($"season={season}");
        if (episode > 0) query.Add($"episode={episode}");
        if (voiceId > 0) query.Add($"voice={voiceId}");
        var url = $"{PlayerHost}/lat/{playlistId}" + (query.Count > 0 ? "?" + string.Join('&', query) : string.Empty);

        return CachedAsync<GencitPage?>(
            $"gencit:page:{url}",
            TimeSpan.FromMinutes(3),
            async () =>
            {
                var html = await GetStringAsync(Get(url, PlayerHost + "/"), cancellationToken);
                return ParsePage(html);
            });
    }

    internal static GencitPage? ParsePage(string html)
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

            var startSeason = 1;
            var seasons = new List<List<GencitEpisode>>();
            if (root.TryGetProperty("playlist", out var playlist))
            {
                if (playlist.TryGetProperty("current", out var cur) &&
                    cur.TryGetProperty("startSeason", out var ss) &&
                    ss.TryGetInt32(out var parsedStart) && parsedStart > 0)
                {
                    startSeason = parsedStart;
                }

                if (playlist.TryGetProperty("serial", out var serial) &&
                    serial.TryGetProperty("list", out var list) &&
                    list.ValueKind == JsonValueKind.Array)
                {
                    foreach (var seasonElem in list.EnumerateArray())
                    {
                        if (seasonElem.ValueKind != JsonValueKind.Array)
                            continue;
                        var eps = new List<GencitEpisode>();
                        foreach (var epElem in seasonElem.EnumerateArray())
                        {
                            var num = epElem.TryGetProperty("num", out var numProp) && numProp.TryGetInt32(out var n) ? n : 0;
                            if (num <= 0)
                                continue;
                            var epVoices = new List<GencitVoice>();
                            if (epElem.TryGetProperty("voices", out var evProp) && evProp.ValueKind == JsonValueKind.Array)
                            {
                                foreach (var vElem in evProp.EnumerateArray())
                                {
                                    var vid = vElem.TryGetProperty("voice_id", out var vp) && vp.TryGetInt32(out var v) ? v : 0;
                                    var videoId = vElem.TryGetProperty("video_id", out var idp) && idp.TryGetInt64(out var id) ? id : 0;
                                    if (vid > 0)
                                        epVoices.Add(new GencitVoice(vid, videoId));
                                }
                            }
                            eps.Add(new GencitEpisode(num, epVoices));
                        }
                        seasons.Add(eps);
                    }
                }
            }

            return string.IsNullOrWhiteSpace(video) && seasons.Count == 0
                ? null
                : new GencitPage(video, startSeason, voices, seasons);
        }
        catch (JsonException)
        {
            return null;
        }
    }

    private static string JoinTitles(string? title, string? original) =>
        !string.IsNullOrWhiteSpace(title) && !string.IsNullOrWhiteSpace(original) && original != title
            ? $"{title} / {original}"
            : title ?? original ?? "Gencit";

    [GeneratedRegex(@"window\.playerData\s*=\s*(\{.*?\});\s*</script>", RegexOptions.Singleline | RegexOptions.Compiled)]
    private static partial Regex PlayerDataRegex();

    private sealed record GencitApiData(
        [property: JsonPropertyName("playlist_id")] int PlaylistId,
        [property: JsonPropertyName("max_quality")] int? MaxQuality,
        [property: JsonPropertyName("title")] string? Title,
        [property: JsonPropertyName("title_en")] string? TitleEn,
        [property: JsonPropertyName("title_original")] string? TitleOriginal,
        [property: JsonPropertyName("year")] int? Year);

    internal sealed record GencitVoice(int VoiceId, long VideoId);
    internal sealed record GencitEpisode(int Num, List<GencitVoice> Voices);
    internal sealed record GencitPage(string? Video, int StartSeason, Dictionary<int, string> Voices, List<List<GencitEpisode>> Seasons);
    private sealed record GencitLocator(int PlaylistId, long VideoId, int Season, int Episode, int VoiceId, string? VoiceName);
}
