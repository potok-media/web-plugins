using System.Globalization;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using Microsoft.Extensions.Caching.Memory;

namespace OnlineBalancers.Providers;

/// <summary>
/// HDVB — RU movies and series via apivb.com and the HDVB iframe playlist API.
/// </summary>
public sealed partial class HdvbProvider(HttpClient http, IMemoryCache? cache = null)
    : ProviderBase(http, cache), IOnlineProvider
{
    private const string ApiHost = "https://apivb.com";
    private const string IframeHost = "https://vid1733431681.entouaedon.com";
    private const string ApiToken = "5e2fe4c70bafd9a7414c4f170ee1b192";
    private const string IframeReferer = "https://movielab.one/";

    private static readonly IReadOnlyDictionary<string, string> StreamHeaders =
        new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
            ["Origin"] = IframeHost,
            ["Referer"] = IframeHost + "/",
        };

    private static readonly JsonSerializerOptions SerializerOptions = new(JsonSerializerDefaults.Web)
    {
        PropertyNameCaseInsensitive = true,
    };

    public string Id => "hdvb";
    public string Name => "HDVB";
    public ProviderDescriptor Descriptor => new(Id, Name, "general");

    public async Task<IReadOnlyList<SourceItem>> SearchAsync(MediaQuery query, CancellationToken cancellationToken)
    {
        var kp = query.GetIdentifier(MediaIdentifierTypes.Kinopoisk);
        if (!string.IsNullOrWhiteSpace(kp) && long.TryParse(kp, out var kpId) && kpId > 0)
        {
            var videos = await LoadByKinopoiskAsync(kpId, cancellationToken);
            if (videos.Count > 0)
            {
                var first = videos[0];
                return
                [
                    new SourceItem(
                        Id,
                        Name,
                        kpId.ToString(CultureInfo.InvariantCulture),
                        JoinTitles(first.TitleRu ?? query.Title, first.TitleEn ?? query.OriginalTitle),
                        first.TitleEn ?? query.OriginalTitle,
                        first.Year is > 0 ? first.Year : query.Year,
                        first.Poster,
                        "",
                        first.Translator,
                        string.Equals(first.Type, "movie", StringComparison.OrdinalIgnoreCase) ? "movie" : "tv"),
                ];
            }
        }

        var title = query.Title ?? query.OriginalTitle;
        if (string.IsNullOrWhiteSpace(title))
            return [];

        return await CachedAsync<IReadOnlyList<SourceItem>>(
            $"hdvb:search:{title}:{query.Year}",
            TimeSpan.FromHours(4),
            async () =>
            {
                var url = $"{ApiHost}/api/videos.json?token={ApiToken}&title={Uri.EscapeDataString(title)}";
                var videos = await FetchVideosAsync(url, cancellationToken);
                var seen = new HashSet<long>();
                var items = new List<SourceItem>();
                foreach (var video in videos)
                {
                    if (video.KinopoiskId is not > 0 || !seen.Add(video.KinopoiskId.Value))
                        continue;
                    items.Add(new SourceItem(
                        Id,
                        Name,
                        video.KinopoiskId.Value.ToString(CultureInfo.InvariantCulture),
                        JoinTitles(video.TitleRu, video.TitleEn),
                        video.TitleEn,
                        video.Year is > 0 ? video.Year : null,
                        video.Poster,
                        "",
                        video.Translator,
                        string.Equals(video.Type, "movie", StringComparison.OrdinalIgnoreCase) ? "movie" : "tv"));
                }
                return items.ToArray();
            });
    }

    public async Task<EpisodesResult> GetEpisodesAsync(SourceSelection selection, CancellationToken cancellationToken)
    {
        if (!long.TryParse(selection.SourceId, out var kpId) || kpId <= 0)
            throw new ProviderException("HDVB source id is invalid.");

        var videos = await LoadByKinopoiskAsync(kpId, cancellationToken);
        if (videos.Count == 0)
            return new EpisodesResult([], 0);

        if (string.Equals(videos[0].Type, "movie", StringComparison.OrdinalIgnoreCase))
        {
            var audios = videos
                .Where(video => !string.IsNullOrWhiteSpace(video.IframeUrl))
                .Select((video, index) =>
                {
                    var voice = string.IsNullOrWhiteSpace(video.Translator) ? "Основной поток" : video.Translator.Trim();
                    var locator = LocatorCodec.Encode(new HdvbLocator(FixIframe(video.IframeUrl!), voice, null, null));
                    return new AudioItem($"{Id}:{kpId}:movie:{index}", voice, locator);
                })
                .ToArray();
            if (audios.Length == 0)
                return new EpisodesResult([], 0);
            return new EpisodesResult(
                [new EpisodeItem(
                    $"{Id}:{kpId}:movie",
                    1,
                    1,
                    "Фильм",
                    audios[0].Name,
                    null,
                    audios,
                    audios[0].Locator)],
                1);
        }

        var episodes = new Dictionary<(int Season, int Episode), (EpisodeItem Template, List<AudioItem> Audios)>();
        foreach (var video in videos)
        {
            if (string.IsNullOrWhiteSpace(video.IframeUrl))
                continue;
            var fixedIframe = FixIframe(video.IframeUrl);
            var voice = string.IsNullOrWhiteSpace(video.Translator) ? "Основной поток" : video.Translator.Trim();
            foreach (var season in video.SerialEpisodes ?? [])
            {
                if (season.SeasonNumber is not > 0)
                    continue;
                var seasonNumber = season.SeasonNumber.Value;
                foreach (var episodeNumber in season.Episodes ?? [])
                {
                    if (episodeNumber <= 0)
                        continue;
                    var locator = LocatorCodec.Encode(new HdvbLocator(
                        fixedIframe,
                        voice,
                        seasonNumber.ToString(CultureInfo.InvariantCulture),
                        episodeNumber.ToString(CultureInfo.InvariantCulture)));
                    if (!episodes.TryGetValue((seasonNumber, episodeNumber), out var entry))
                    {
                        var episodeId = $"{Id}:{kpId}:{seasonNumber}:{episodeNumber}";
                        entry = (
                            new EpisodeItem(
                                episodeId,
                                seasonNumber,
                                episodeNumber,
                                $"{episodeNumber} серия",
                                voice,
                                null,
                                [],
                                locator),
                            []);
                        episodes.Add((seasonNumber, episodeNumber), entry);
                    }
                    entry.Audios.Add(new AudioItem($"{entry.Template.Id}:{entry.Audios.Count}", voice, locator));
                }
            }
        }

        var ordered = episodes.Values
            .Select(entry => entry.Template with { Audios = entry.Audios })
            .OrderBy(episode => episode.Season)
            .ThenBy(episode => episode.Number)
            .ToArray();
        return new EpisodesResult(ordered, ordered.Length == 0 ? 0 : ordered.Max(episode => episode.Season));
    }

    public async Task<ResolvedPlayback> ResolveAsync(PlaybackSelection selection, CancellationToken cancellationToken)
    {
        HdvbLocator locator;
        if (!string.IsNullOrWhiteSpace(selection.Locator))
        {
            locator = LocatorCodec.Decode<HdvbLocator>(selection.Locator);
        }
        else
        {
            if (!long.TryParse(selection.SourceId, out var kpId) || kpId <= 0)
                throw new ProviderException("HDVB source id is invalid.");
            var videos = await LoadByKinopoiskAsync(kpId, cancellationToken);
            var first = videos.FirstOrDefault(video => !string.IsNullOrWhiteSpace(video.IframeUrl))
                ?? throw new ProviderException("HDVB did not return a playable stream.");
            var voice = string.IsNullOrWhiteSpace(first.Translator) ? "Основной поток" : first.Translator.Trim();
            locator = string.Equals(first.Type, "movie", StringComparison.OrdinalIgnoreCase)
                ? new HdvbLocator(FixIframe(first.IframeUrl!), voice, null, null)
                : new HdvbLocator(
                    FixIframe(first.IframeUrl!),
                    voice,
                    (selection.Season ?? 1).ToString(CultureInfo.InvariantCulture),
                    ((int)(selection.Episode ?? 1)).ToString(CultureInfo.InvariantCulture));
        }

        var m3u8 = string.IsNullOrWhiteSpace(locator.Season)
            ? await ResolveMovieAsync(locator.IframeUrl, cancellationToken)
            : await ResolveEpisodeAsync(locator, cancellationToken);

        var variants = await ReadVariantsAsync(m3u8, cancellationToken);
        return new ResolvedPlayback(m3u8, variants.FirstOrDefault()?.Quality ?? "HLS",
            locator.Translator, Headers: StreamHeaders, Variants: variants);
    }

    private async Task<PlaybackVariant[]> ReadVariantsAsync(string url, CancellationToken token)
    {
        var master = StreamTicketService.ValidateTarget(url);
        using var request = Get(url);
        foreach (var header in StreamHeaders)
            request.Headers.TryAddWithoutValidation(header.Key, header.Value);
        using var response = await Http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, token);
        response.EnsureSuccessStatusCode();
        await response.Content.LoadIntoBufferAsync(1024 * 1024, token);
        var text = await response.Content.ReadAsStringAsync(token);
        if (!text.TrimStart().StartsWith("#EXTM3U", StringComparison.Ordinal))
            throw new ProviderException("HDVB returned an invalid HLS playlist.");
        // A standalone video rendition loses audio when the master declares a separate group.
        if (text.Contains("AUDIO=", StringComparison.Ordinal)) return [];
        var origin = response.RequestMessage?.RequestUri ?? master;
        var variants = new Dictionary<int, PlaybackVariant>();
        foreach (Match match in RenditionRegex().Matches(text))
        {
            if (int.TryParse(match.Groups[1].Value, out var height) && height > 0 &&
                Uri.TryCreate(origin, match.Groups[2].Value, out var uri) &&
                uri.Scheme is "http" or "https" && uri.UserInfo.Length == 0 && !uri.IsLoopback)
                variants.TryAdd(height, new PlaybackVariant(uri.AbsoluteUri, $"{height}p"));
        }
        return variants.OrderByDescending(x => x.Key).Select(x => x.Value).ToArray();
    }

    [GeneratedRegex(@"(?m)^#EXT-X-STREAM-INF:[^\r\n]*\bRESOLUTION=\d+x(\d+)\b[^\r\n]*\r?\n[ \t]*([^#\s]\S*)")]
    private static partial Regex RenditionRegex();

    private async Task<string> ResolveMovieAsync(string iframeUrl, CancellationToken cancellationToken)
    {
        var init = await FetchIframeInitAsync(iframeUrl, cancellationToken);
        var url = await PostPlaylistAsync(init.Href, init.File, init.Origin, init.CsrfToken, cancellationToken);
        if (!url.Contains(".m3u8", StringComparison.OrdinalIgnoreCase))
        {
            var nestedFile = ExtractNestedFile(url);
            if (!string.IsNullOrWhiteSpace(nestedFile))
                url = await PostPlaylistAsync(init.Href, nestedFile, init.Origin, init.CsrfToken, cancellationToken);
        }
        if (string.IsNullOrWhiteSpace(url) || !url.StartsWith("http", StringComparison.OrdinalIgnoreCase))
            throw new ProviderException("HDVB did not return a playable movie stream.");
        return url.Trim();
    }

    private async Task<string> ResolveEpisodeAsync(HdvbLocator locator, CancellationToken cancellationToken)
    {
        var playlist = await CachedAsync(
            $"hdvb:playlist:{locator.IframeUrl}",
            TimeSpan.FromMinutes(20),
            async () =>
            {
                var init = await FetchIframeInitAsync(locator.IframeUrl, cancellationToken);
                var json = await PostPlaylistAsync(init.Href, init.File, init.Origin, init.CsrfToken, cancellationToken);
                var folders = ParsePlaylistFolders(json);
                return new HdvbPlaylistCache(folders, init.Href, init.Origin, init.CsrfToken);
            });

        var seasonFolder = playlist.Folders.FirstOrDefault(folder =>
            string.Equals(folder.Id, locator.Season, StringComparison.OrdinalIgnoreCase));
        var episodeFolder = seasonFolder?.Folder?.FirstOrDefault(folder =>
            string.Equals(folder.Episode, locator.Episode, StringComparison.OrdinalIgnoreCase));
        var voiceEntry = episodeFolder?.Folder?.FirstOrDefault(folder =>
                string.Equals(folder.Title?.Trim(), locator.Translator?.Trim(), StringComparison.OrdinalIgnoreCase))
            ?? episodeFolder?.Folder?.FirstOrDefault(folder => !string.IsNullOrWhiteSpace(folder.File));

        var file = NormalizePlaylistFile(voiceEntry?.File);
        if (string.IsNullOrWhiteSpace(file))
            throw new ProviderException("HDVB did not return a playable episode stream.");

        var m3u8 = await PostPlaylistAsync(playlist.Href, file, playlist.Origin, playlist.CsrfToken, cancellationToken);
        if (string.IsNullOrWhiteSpace(m3u8) || !m3u8.StartsWith("http", StringComparison.OrdinalIgnoreCase))
            throw new ProviderException("HDVB did not return a playable episode stream.");
        return m3u8.Trim();
    }

    private async Task<HdvbIframeInit> FetchIframeInitAsync(string iframeUrl, CancellationToken cancellationToken)
    {
        var request = Get(iframeUrl, IframeReferer);
        var html = await GetStringAsync(request, cancellationToken);
        var href = HrefRegex().Match(html).Groups[1].Value;
        var csrfToken = KeyRegex().Match(html).Groups[1].Value.Replace("\\", string.Empty, StringComparison.Ordinal);
        var file = NormalizePlaylistFile(FileRegex().Match(html).Groups[1].Value);
        if (string.IsNullOrWhiteSpace(href) || string.IsNullOrWhiteSpace(csrfToken) || string.IsNullOrWhiteSpace(file))
            throw new ProviderException("HDVB iframe payload is incomplete.");
        var origin = new Uri(iframeUrl).GetLeftPart(UriPartial.Authority);
        return new HdvbIframeInit(href, csrfToken, file, origin);
    }

    private async Task<string> PostPlaylistAsync(
        string href,
        string file,
        string origin,
        string csrfToken,
        CancellationToken cancellationToken)
    {
        var request = new HttpRequestMessage(HttpMethod.Post, $"https://vid11.{href}/playlist/{file}.txt")
        {
            Content = new StringContent(string.Empty),
        };
        request.Headers.TryAddWithoutValidation("Accept", "*/*");
        request.Headers.TryAddWithoutValidation("Origin", origin);
        request.Headers.Referrer = new Uri(origin + "/");
        request.Headers.TryAddWithoutValidation("x-csrf-token", csrfToken);
        return await GetStringAsync(request, cancellationToken);
    }

    private Task<List<HdvbVideo>> LoadByKinopoiskAsync(long kpId, CancellationToken cancellationToken) =>
        CachedAsync(
            $"hdvb:kp:{kpId}",
            TimeSpan.FromHours(2),
            () => FetchVideosAsync($"{ApiHost}/api/videos.json?token={ApiToken}&id_kp={kpId}", cancellationToken));

    private async Task<List<HdvbVideo>> FetchVideosAsync(string url, CancellationToken cancellationToken)
    {
        var json = await GetStringAsync(Get(url), cancellationToken);
        if (string.IsNullOrWhiteSpace(json) || !json.TrimStart().StartsWith('['))
            return [];
        return JsonSerializer.Deserialize<List<HdvbVideo>>(json, SerializerOptions) ?? [];
    }

    private static string FixIframe(string iframeUrl) =>
        OriginPrefixRegex().Replace(iframeUrl.Replace("\\/", "/", StringComparison.Ordinal), IframeHost);

    private static string NormalizePlaylistFile(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw))
            return string.Empty;
        var cleaned = raw.Replace("\\", string.Empty, StringComparison.Ordinal).Trim();
        cleaned = PlaylistPrefixRegex().Replace(cleaned, string.Empty);
        cleaned = TxtSuffixRegex().Replace(cleaned, string.Empty);
        return cleaned.TrimStart('/');
    }

    private static string ExtractNestedFile(string payload) =>
        NormalizePlaylistFile(FileRegex().Match(payload).Groups[1].Value);

    private static string JoinTitles(string? title, string? original) =>
        !string.IsNullOrWhiteSpace(title) && !string.IsNullOrWhiteSpace(original) && original != title
            ? $"{title} / {original}"
            : title ?? original ?? "HDVB";

    [GeneratedRegex(@"^https?://[^/]+", RegexOptions.Compiled)]
    private static partial Regex OriginPrefixRegex();

    [GeneratedRegex(@"""href""\s*:\s*""([^""]+)""", RegexOptions.Compiled)]
    private static partial Regex HrefRegex();

    [GeneratedRegex(@"""key""\s*:\s*""([^""]+)""", RegexOptions.Compiled)]
    private static partial Regex KeyRegex();

    [GeneratedRegex(@"""file""\s*:\s*""([^""]+)""", RegexOptions.Compiled)]
    private static partial Regex FileRegex();

    [GeneratedRegex(@"^/playlist/", RegexOptions.Compiled)]
    private static partial Regex PlaylistPrefixRegex();

    [GeneratedRegex(@"\.txt$", RegexOptions.Compiled)]
    private static partial Regex TxtSuffixRegex();

    private sealed record HdvbIframeInit(string Href, string CsrfToken, string File, string Origin);
    private sealed record HdvbPlaylistCache(List<HdvbFolder> Folders, string Href, string Origin, string CsrfToken);
    private sealed record HdvbLocator(string IframeUrl, string? Translator, string? Season, string? Episode);

    private sealed record HdvbVideo(
        [property: JsonPropertyName("title_ru")] string? TitleRu,
        [property: JsonPropertyName("title_en")] string? TitleEn,
        [property: JsonPropertyName("year")] int? Year,
        [property: JsonPropertyName("kinopoisk_id")] long? KinopoiskId,
        [property: JsonPropertyName("translator")] string? Translator,
        [property: JsonPropertyName("type")] string? Type,
        [property: JsonPropertyName("iframe_url")] string? IframeUrl,
        [property: JsonPropertyName("poster")] string? Poster,
        [property: JsonPropertyName("serial_episodes")] List<HdvbSeason>? SerialEpisodes);

    private sealed record HdvbSeason(
        [property: JsonPropertyName("season_number")] int? SeasonNumber,
        [property: JsonPropertyName("episodes")] List<int>? Episodes);

    internal static List<HdvbFolder> ParsePlaylistFolders(string json)
    {
        if (string.IsNullOrWhiteSpace(json))
            return [];
        try
        {
            using var doc = JsonDocument.Parse(json);
            return ParseFolderArray(doc.RootElement);
        }
        catch (JsonException)
        {
            return [];
        }
    }

    private static List<HdvbFolder> ParseFolderArray(JsonElement element)
    {
        if (element.ValueKind != JsonValueKind.Array)
            return [];

        var list = new List<HdvbFolder>();
        foreach (var item in element.EnumerateArray())
        {
            if (item.ValueKind != JsonValueKind.Object)
                continue;
            list.Add(new HdvbFolder(
                ReadScalarString(item, "id"),
                ReadScalarString(item, "episode"),
                ReadScalarString(item, "title"),
                ReadScalarString(item, "file"),
                item.TryGetProperty("folder", out var nested) && nested.ValueKind == JsonValueKind.Array
                    ? ParseFolderArray(nested)
                    : null));
        }
        return list;
    }

    private static string? ReadScalarString(JsonElement obj, string propertyName)
    {
        if (!obj.TryGetProperty(propertyName, out var prop))
            return null;
        return prop.ValueKind switch
        {
            JsonValueKind.String => prop.GetString(),
            JsonValueKind.Number => prop.GetRawText(),
            _ => null,
        };
    }

    internal sealed record HdvbFolder(
        [property: JsonPropertyName("id")] string? Id,
        [property: JsonPropertyName("episode")] string? Episode,
        [property: JsonPropertyName("title")] string? Title,
        [property: JsonPropertyName("file")] string? File,
        [property: JsonPropertyName("folder")] List<HdvbFolder>? Folder);
}
