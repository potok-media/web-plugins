using System.Net;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using Microsoft.Extensions.Caching.Memory;

namespace OnlineBalancers.Providers;

public sealed class RgShowsProvider(HttpClient http, IMemoryCache? cache = null)
    : ProviderBase(http, cache), IOnlineProvider
{
    private const string Voice = "English";
    private const string TmdbApiKey = "4ef0d7355d9ffb5151e987764708ce96";
    public string Id => "rgshows";
    public string Name => "RgShows";

    public async Task<IReadOnlyList<SourceItem>> SearchAsync(MediaQuery query, CancellationToken cancellationToken)
    {
        if (query.GetNumericIdentifier(MediaIdentifierTypes.Tmdb) is not long id ||
            query.Type?.ToLowerInvariant() is not ("movie" or "tv")) return [];

        var type = query.Type.ToLowerInvariant();
        var source = $"{type}:{id}";
        var first = await StreamAsync(source, 1, 1, cancellationToken);
        if (first is null) return [];
        return [new SourceItem(Id, Name, source, query.Title ?? query.OriginalTitle ?? Name, query.OriginalTitle,
            query.Year, null, first.Quality!, Voice, type)];
    }

    public async Task<EpisodesResult> GetEpisodesAsync(SourceSelection selection, CancellationToken cancellationToken)
    {
        var source = selection.SourceId;
        var (movie, id) = ParseSource(source);
        if (!movie)
        {
            var seasons = await SeasonsAsync(id, cancellationToken);
            if (seasons.Length > 0)
            {
                var episodes = seasons.SelectMany(s => Enumerable.Range(1, s.Count)
                    .Select(n => Episode(source, false, s.Number, n))).ToArray();
                return new EpisodesResult(episodes, seasons.Length);
            }
        }

        // RgShows exposes individual streams only. Don't guess how many episodes exist.
        return await StreamAsync(source, 1, 1, cancellationToken) is null
            ? new EpisodesResult([], 0)
            : new EpisodesResult([Episode(source, movie, 1, 1)], 1);
    }

    private EpisodeItem Episode(string source, bool movie, int season, int number)
    {
        var key = $"{Id}:{source}:{season}:{number}";
        var locator = LocatorCodec.Encode(new Position(source, season, number));
        return new EpisodeItem(key, season, number, movie ? "Фильм" : $"{number} серия", Voice, null,
            [new AudioItem($"{key}:en", Voice, locator)], locator);
    }

    public async Task<ResolvedPlayback> ResolveAsync(PlaybackSelection selection, CancellationToken cancellationToken)
    {
        var (movie, _) = ParseSource(selection.SourceId);
        var position = string.IsNullOrWhiteSpace(selection.Locator) ? null : LocatorCodec.Decode<Position>(selection.Locator);
        var season = selection.Season ?? position?.Season ?? (movie ? 1 : 0);
        var number = selection.Episode ?? position?.Number ?? (movie ? 1 : 0);
        if (season < 1 || number is < 1 or > int.MaxValue || !double.IsInteger(number) ||
            (movie && (season != 1 || number != 1)) ||
            (position != null && position != new Position(selection.SourceId, season, (int)number)))
            throw new ProviderException("Invalid RgShows episode.");

        return await StreamAsync(selection.SourceId, season, (int)number, cancellationToken)
            ?? throw new ProviderException("RgShows stream unavailable.");
    }

    private static (bool Movie, long Id) ParseSource(string source)
    {
        if (source.Split(':') is [var type, var value] && type is "movie" or "tv" &&
            long.TryParse(value, out var id) && id > 0 && value == id.ToString())
            return (type == "movie", id);
        throw new ProviderException("Invalid RgShows source.");
    }

    private Task<ResolvedPlayback?> StreamAsync(string source, int season, int number, CancellationToken token)
    {
        var (movie, id) = ParseSource(source);
        var path = movie ? $"movie/{id}" : $"tv/{id}/{season}/{number}";
        return CachedAsync<ResolvedPlayback?>($"{Id}:stream:{path}", TimeSpan.FromMinutes(5), async () =>
        {
            StreamResponse response;
            try
            {
                response = await GetJsonAsync<StreamResponse>(Get($"https://api.rgshows.me/main/{path}"), token);
            }
            catch (HttpRequestException ex) when (ex.StatusCode == HttpStatusCode.NotFound) { return null; }
            catch (JsonException) { return null; }

            var url = response.Stream?.Url;
            if (!Uri.TryCreate(url, UriKind.Absolute, out var uri) || uri.Scheme is not ("http" or "https") ||
                uri.IsLoopback || uri.UserInfo.Length != 0) return null;
            var quality = Regex.Match(uri.AbsolutePath, @"(?<!\d)(?:2160|1440|1080|720|480|360)p\b", RegexOptions.IgnoreCase);
            var label = quality.Success ? quality.Value.ToLowerInvariant() :
                uri.AbsolutePath.EndsWith(".m3u8", StringComparison.OrdinalIgnoreCase) ? "HLS" :
                uri.AbsolutePath.EndsWith(".mp4", StringComparison.OrdinalIgnoreCase) ? "MP4" : "";
            return new ResolvedPlayback(url, label, Voice);
        });
    }

    private async Task<Season[]> SeasonsAsync(long id, CancellationToken token)
    {
        try
        {
            return await CachedAsync($"{Id}:seasons:{id}", TimeSpan.FromHours(6), async () =>
            {
                using var request = Get($"https://api.themoviedb.org/3/tv/{id}?api_key={TmdbApiKey}");
                var series = await GetJsonAsync<Series>(request, token);
                return (series.Seasons ?? []).Where(s => s is { Number: > 0, Count: > 0 and <= 10000 })
                    .DistinctBy(s => s.Number).OrderBy(s => s.Number).ToArray();
            });
        }
        catch (Exception ex) when (!token.IsCancellationRequested &&
            ex is HttpRequestException or JsonException or ProviderException or TaskCanceledException)
        {
            return [];
        }
    }

    private sealed record Position(string Source, int Season, int Number);
    private sealed record StreamResponse(StreamInfo? Stream);
    private sealed record StreamInfo(string? Url);
    private sealed record Series(Season[]? Seasons);
    private sealed record Season([property: JsonPropertyName("season_number")] int Number,
        [property: JsonPropertyName("episode_count")] int Count);
}
