using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.Extensions.Caching.Memory;

namespace OnlineBalancers.Providers;

/// <summary>
/// VK Видео — full-length RU movies via VK Video anonymous search API (up to 2160p MP4).
/// </summary>
public sealed class VkMovieProvider(HttpClient http, IMemoryCache? cache = null)
    : ProviderBase(http, cache), IOnlineProvider
{
    private const string ApiHost = "https://api.vkvideo.ru";
    private const string TokenUrl = "https://login.vk.com/?act=get_anonym_token";
    private const int ClientId = 52461373;
    private const string TokenBody =
        "client_secret=o557NLIkAErNhakXrQ7A&client_id=52461373&scopes=audio_anonymous%2Cvideo_anonymous%2Cphotos_anonymous%2Cprofile_anonymous&isApiOauthAnonymEnabled=false&version=1&app_id=6287487";

    private static readonly IReadOnlyDictionary<string, string> StreamHeaders =
        new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase)
        {
            ["Origin"] = "https://vkvideo.ru",
            ["Referer"] = "https://vkvideo.ru/",
        };

    private static readonly string[] BlockedFragments =
        ["трейлер", "trailer", "премьера", "обзор", "сезон", "сериал", "серия", "серий"];

    private static readonly JsonSerializerOptions SerializerOptions = new(JsonSerializerDefaults.Web);

    private readonly SemaphoreSlim _tokenLock = new(1, 1);
    private string? _accessToken;
    private DateTimeOffset _tokenExpires;

    public string Id => "vkmovie";
    public string Name => "VK Video";
    public ProviderDescriptor Descriptor => new(Id, Name, "movies");

    public async Task<IReadOnlyList<SourceItem>> SearchAsync(MediaQuery query, CancellationToken cancellationToken)
    {
        if (!string.Equals(query.Type, "movie", StringComparison.OrdinalIgnoreCase))
            return [];

        var title = query.Title ?? query.OriginalTitle;
        if (string.IsNullOrWhiteSpace(title))
            return [];

        var normalizedSearch = NormalizeName(title);
        if (string.IsNullOrEmpty(normalizedSearch))
            return [];

        var videos = await SearchVideosAsync(title, query.Year, cancellationToken);
        var items = new List<SourceItem>();
        foreach (var video in videos)
        {
            var variants = ExtractVariants(video.Files);
            if (variants.Count == 0)
                continue;
            if (!IsMatchingFullMovie(video, normalizedSearch, query.Year))
                continue;

            var best = variants[0];
            var sourceId = video.OwnerId is not null && video.Id is not null
                ? $"{video.OwnerId}_{video.Id}"
                : Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(Encoding.UTF8.GetBytes(best.Url)))[..12];
            var poster = video.Image?.LastOrDefault(img => !string.IsNullOrWhiteSpace(img.Url))?.Url;

            items.Add(new SourceItem(
                Id,
                Name,
                sourceId,
                video.Title ?? title,
                query.OriginalTitle,
                query.Year,
                poster,
                best.Quality ?? "1080p",
                null,
                "movie"));
        }

        return items;
    }

    public async Task<EpisodesResult> GetEpisodesAsync(SourceSelection selection, CancellationToken cancellationToken)
    {
        var video = await FindVideoAsync(selection.SourceId, selection.Query, cancellationToken);
        if (video is null)
            return new EpisodesResult([], 0);
        var variants = ExtractVariants(video.Files);
        if (variants.Count == 0)
            return new EpisodesResult([], 0);

        var label = string.IsNullOrWhiteSpace(video.Title) ? "Фильм" : video.Title.Trim();
        var locator = LocatorCodec.Encode(new VkMovieLocator(label, variants));
        var audio = new AudioItem($"{Id}:{selection.SourceId}:0", label, locator);
        return new EpisodesResult(
            [new EpisodeItem(
                $"{Id}:{selection.SourceId}:movie",
                1,
                1,
                label,
                label,
                null,
                [audio],
                locator)],
            1);
    }

    public async Task<ResolvedPlayback> ResolveAsync(PlaybackSelection selection, CancellationToken cancellationToken)
    {
        VkMovieLocator locator;
        if (!string.IsNullOrWhiteSpace(selection.Locator))
        {
            locator = LocatorCodec.Decode<VkMovieLocator>(selection.Locator);
        }
        else
        {
            var video = await FindVideoAsync(selection.SourceId, selection.Query, cancellationToken)
                ?? throw new ProviderException("VK Видео did not return a playable movie.");
            var variants = ExtractVariants(video.Files);
            if (variants.Count == 0)
                throw new ProviderException("VK Видео did not return a playable stream.");
            locator = new VkMovieLocator(video.Title, variants);
        }

        if (locator.Variants is not { Count: > 0 })
            throw new ProviderException("VK Видео did not return a playable stream.");

        var best = locator.Variants[0];
        return new ResolvedPlayback(
            best.Url,
            best.Quality,
            locator.Title,
            Headers: StreamHeaders,
            Variants: locator.Variants);
    }

    private async Task<VkVideo?> FindVideoAsync(string sourceId, MediaQuery query, CancellationToken cancellationToken)
    {
        var title = query.Title ?? query.OriginalTitle;
        if (string.IsNullOrWhiteSpace(title))
            return null;
        var videos = await SearchVideosAsync(title, query.Year, cancellationToken);
        return videos.FirstOrDefault(video =>
            video.OwnerId is not null && video.Id is not null &&
            string.Equals($"{video.OwnerId}_{video.Id}", sourceId, StringComparison.Ordinal))
            ?? videos.FirstOrDefault(video => ExtractVariants(video.Files).Count > 0);
    }

    private async Task<IReadOnlyList<VkVideo>> SearchVideosAsync(
        string title,
        int? year,
        CancellationToken cancellationToken)
    {
        var token = await EnsureTokenAsync(cancellationToken);
        if (string.IsNullOrWhiteSpace(token))
            return [];

        var searchPhrase = year is > 0 ? $"{title} {year}" : title;
        return await CachedAsync<IReadOnlyList<VkVideo>>(
            $"vkmovie:search:{searchPhrase}",
            TimeSpan.FromMinutes(20),
            async () =>
            {
                var url = $"{ApiHost}/method/catalog.getVideoSearchWeb2?v=5.264&client_id={ClientId}";
                var body = $"screen_ref=search_video_service&input_method=keyboard_search_button&q={Uri.EscapeDataString(searchPhrase)}&access_token={Uri.EscapeDataString(token)}";
                using var request = new HttpRequestMessage(HttpMethod.Post, url)
                {
                    Content = new StringContent(body, Encoding.UTF8, "application/x-www-form-urlencoded"),
                };
                request.Headers.TryAddWithoutValidation("Origin", "https://vkvideo.ru");
                request.Headers.Referrer = new Uri("https://vkvideo.ru/");

                var json = await GetStringAsync(request, cancellationToken);
                var root = JsonSerializer.Deserialize<VkSearchRoot>(json, SerializerOptions);
                return (root?.Response?.CatalogVideos ?? [])
                    .Select(entry => entry.Video)
                    .Where(video => video is not null)
                    .Cast<VkVideo>()
                    .OrderByDescending(video => !string.IsNullOrWhiteSpace(video.Files?.Mp42160))
                    .ThenByDescending(video => !string.IsNullOrWhiteSpace(video.Files?.Mp41440))
                    .ThenByDescending(video => !string.IsNullOrWhiteSpace(video.Files?.Mp41080))
                    .ToArray();
            });
    }

    private async Task<string?> EnsureTokenAsync(CancellationToken cancellationToken)
    {
        if (!string.IsNullOrWhiteSpace(_accessToken) && _tokenExpires > DateTimeOffset.UtcNow)
            return _accessToken;

        await _tokenLock.WaitAsync(cancellationToken);
        try
        {
            if (!string.IsNullOrWhiteSpace(_accessToken) && _tokenExpires > DateTimeOffset.UtcNow)
                return _accessToken;

            using var request = new HttpRequestMessage(HttpMethod.Post, TokenUrl)
            {
                Content = new StringContent(TokenBody, Encoding.UTF8, "application/x-www-form-urlencoded"),
            };
            using var doc = await GetJsonAsync<JsonDocument>(request, cancellationToken);
            if (!doc.RootElement.TryGetProperty("data", out var data))
                return null;
            if (!data.TryGetProperty("access_token", out var tokenProp) || tokenProp.ValueKind != JsonValueKind.String)
                return null;

            var token = tokenProp.GetString();
            if (string.IsNullOrWhiteSpace(token))
                return null;

            long? expires = null;
            if (data.TryGetProperty("expires", out var expProp) && expProp.TryGetInt64(out var expVal))
                expires = expVal;
            else if (data.TryGetProperty("expired_at", out var expAtProp) && expAtProp.TryGetInt64(out var expAtVal))
                expires = expAtVal;

            _accessToken = token;
            _tokenExpires = expires is > 0
                ? DateTimeOffset.FromUnixTimeSeconds(expires.Value).AddHours(-4)
                : DateTimeOffset.UtcNow.AddHours(10);
            return _accessToken;
        }
        finally
        {
            _tokenLock.Release();
        }
    }

    private static bool IsMatchingFullMovie(VkVideo video, string normalizedSearch, int? year)
    {
        if (video.Duration < 3000)
            return false;

        var normalizedTitle = NormalizeName(video.Title);
        if (string.IsNullOrEmpty(normalizedTitle) || !normalizedTitle.Contains(normalizedSearch, StringComparison.Ordinal))
            return false;

        if (BlockedFragments.Any(fragment => normalizedTitle.Contains(fragment, StringComparison.Ordinal)))
            return false;

        if (year is > 0)
        {
            var y = year.Value;
            if (!normalizedTitle.Contains(y.ToString(CultureInfo.InvariantCulture), StringComparison.Ordinal) &&
                !normalizedTitle.Contains((y + 1).ToString(CultureInfo.InvariantCulture), StringComparison.Ordinal) &&
                !normalizedTitle.Contains((y - 1).ToString(CultureInfo.InvariantCulture), StringComparison.Ordinal))
            {
                return false;
            }
        }

        return true;
    }

    private static IReadOnlyList<PlaybackVariant> ExtractVariants(VkVideoFiles? files)
    {
        if (files is null)
            return [];
        var list = new List<PlaybackVariant>();
        void Add(string? url, string quality)
        {
            if (!string.IsNullOrWhiteSpace(url))
                list.Add(new PlaybackVariant(url, quality));
        }

        Add(files.Mp42160, "2160p");
        Add(files.Mp41440, "1440p");
        Add(files.Mp41080, "1080p");
        Add(files.Mp4720, "720p");
        Add(files.Mp4480, "480p");
        Add(files.Mp4360, "360p");
        return list;
    }

    private static string NormalizeName(string? value)
    {
        if (string.IsNullOrWhiteSpace(value))
            return string.Empty;
        var builder = new StringBuilder(value.Length);
        foreach (var c in value.ToLowerInvariant().Replace('ё', 'е'))
        {
            if (char.IsLetterOrDigit(c))
                builder.Append(c);
        }
        return builder.ToString();
    }

    private sealed record VkSearchRoot([property: JsonPropertyName("response")] VkSearchResponse? Response);
    private sealed record VkSearchResponse([property: JsonPropertyName("catalog_videos")] VkCatalogVideo[]? CatalogVideos);
    private sealed record VkCatalogVideo([property: JsonPropertyName("video")] VkVideo? Video);

    private sealed record VkVideo(
        [property: JsonPropertyName("id")] long? Id,
        [property: JsonPropertyName("owner_id")] long? OwnerId,
        [property: JsonPropertyName("title")] string? Title,
        [property: JsonPropertyName("duration")] int Duration,
        [property: JsonPropertyName("files")] VkVideoFiles? Files,
        [property: JsonPropertyName("image")] VkVideoImage[]? Image);

    private sealed record VkVideoFiles(
        [property: JsonPropertyName("mp4_2160")] string? Mp42160,
        [property: JsonPropertyName("mp4_1440")] string? Mp41440,
        [property: JsonPropertyName("mp4_1080")] string? Mp41080,
        [property: JsonPropertyName("mp4_720")] string? Mp4720,
        [property: JsonPropertyName("mp4_480")] string? Mp4480,
        [property: JsonPropertyName("mp4_360")] string? Mp4360);

    private sealed record VkVideoImage([property: JsonPropertyName("url")] string? Url);
    private sealed record VkMovieLocator(string? Title, IReadOnlyList<PlaybackVariant> Variants);
}
