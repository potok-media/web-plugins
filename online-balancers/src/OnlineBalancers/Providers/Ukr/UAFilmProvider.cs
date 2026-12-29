using System.Globalization;
using System.Text.Json.Serialization;
using Microsoft.Extensions.Caching.Memory;

namespace OnlineBalancers.Providers;

public sealed class UAFilmProvider(HttpClient http, IMemoryCache? cache = null)
    : UkrProvider(http, cache, "UAFilm", "https://uafilm.me")
{
    private sealed record SearchResult(Entry[]? Results);
    private sealed record Entry(int Id, string? Name, [property: JsonPropertyName("original_title")] string? Original,
        int? Year, string? Poster);
    private sealed record Details(Title? Title, Episodes? Episodes, Video? Video);
    private sealed record Title([property: JsonPropertyName("is_series")] bool Series,
        [property: JsonPropertyName("seasons_count")] int Count, Video[]? Videos);
    private sealed record Episodes(Episode[]? Data);
    private sealed record Episode([property: JsonPropertyName("season_number")] int Season,
        [property: JsonPropertyName("episode_number")] int Number,
        [property: JsonPropertyName("primary_video")] Video? Primary);
    private sealed record Video(int Id, string? Name, string? Origin, string? Src);

    protected override async Task<IReadOnlyList<SourceItem>> SearchCatalogAsync(string term, string type, CancellationToken token)
    {
        var response = await GetJsonAsync<SearchResult>(Get($"{Root}api/v1/search/{Uri.EscapeDataString(term)}?loader=searchPage"), token);
        return (response.Results ?? []).Where(e => e.Id > 0 && !string.IsNullOrWhiteSpace(e.Name))
            .Select(e => new SourceItem(Id, Name, e.Id.ToString(CultureInfo.InvariantCulture), e.Name!, e.Original,
                e.Year, e.Poster, "HLS", "UA", type)).ToArray();
    }

    protected override async Task<Track[]> LoadAsync(string source, CancellationToken token)
    {
        if (!int.TryParse(source, NumberStyles.None, CultureInfo.InvariantCulture, out var id) || id <= 0)
            throw new ProviderException("UAFilm: invalid title.");
        var url = $"{Root}api/v1/titles/{id}";
        var title = (await GetJsonAsync<Details>(Get($"{url}?loader=titlePage"), token)).Title;
        if (title == null) return [];
        if (!title.Series)
            return (title.Videos ?? []).Where(v => v.Origin is "ashdi" or "hdvbua" or "tortuga" && IsStream(v.Src))
                .Select(v => new Track(1, 1, v.Name ?? v.Origin!, v.Src)).ToArray();

        var tracks = new List<Track>();
        for (var season = 1; season <= Math.Min(title.Count, 100); season++)
        {
            var page = await GetJsonAsync<Details>(Get($"{url}/seasons/{season}?loader=seasonPage"), token);
            foreach (var episode in page.Episodes?.Data ?? [])
                if (episode.Season == season && episode.Number > 0 && episode.Primary is { Id: > 0 } video)
                    tracks.Add(new(season, episode.Number, video.Name ?? "UA", null, video.Id));
        }
        return tracks.ToArray();
    }

    protected override async Task<string?> StreamAsync(Track track, CancellationToken token) =>
        track.WatchId == 0 ? track.Url :
            (await GetJsonAsync<Details>(Get($"{Root}api/v1/watch/{track.WatchId}"), token)).Video?.Src;
}
