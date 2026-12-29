using OnlineBalancers;
using OnlineBalancers.Providers;

public static class RgShowsTests
{
    public static async Task RunAsync()
    {
        var handler = new Handler();
        using var http = new HttpClient(handler);
        IOnlineProvider provider = new RgShowsProvider(http);
        var movie = new MediaQuery("movie", "Movie", null, null, null, 550, null);
        Check((await provider.SearchAsync(movie with { TmdbId = null }, default)).Count == 0, "TMDB required");
        foreach (var id in new[] { 1, 2, 3 })
            Check((await provider.SearchAsync(movie with { TmdbId = id }, default)).Count == 0, "Invalid stream");

        var source = (await provider.SearchAsync(movie, default)).Single();
        Check(source is { Provider: "rgshows", MediaType: "movie", Voice: "English", Quality: "1080p" }, "Movie");
        var film = (await provider.GetEpisodesAsync(new(source.SourceId, movie), default)).Episodes.Single();
        var play = await provider.ResolveAsync(new(source.SourceId, movie, null, null, null, film.Locator), default);
        Check(play.Url == "https://cdn.test/1080p.mp4?q=1" && play.Headers is null, "Movie playback");

        var tv = movie with { Type = "tv", Identifiers = [new("tmdb_id", "1396")] };
        var series = (await provider.SearchAsync(tv, default)).Single();
        var episodes = await provider.GetEpisodesAsync(new(series.SourceId, tv), default);
        Check(episodes.SeasonsCount == 2 && episodes.Episodes is
            [{ Season: 1, Number: 1 }, { Season: 2, Number: 1 }, { Season: 2, Number: 2 }], "TV seasons");
        var last = episodes.Episodes.Last().Audios.Single();
        var selection = new PlaybackSelection(series.SourceId, tv, 2, 2, last.Name, last.Locator);
        var episode = await provider.ResolveAsync(selection, default);
        Check(episode is { Url: "https://cdn.test/2/2.m3u8", Quality: "HLS" }, "Selected episode");
        foreach (var invalid in new[] { selection with { Episode = 2.5 }, selection with { SourceId = "../movie/550" } })
        {
            try
            {
                await provider.ResolveAsync(invalid, default);
                throw new Exception("Invalid selection accepted");
            }
            catch (ProviderException) { }
        }
        var limited = new RgShowsProvider(http);
        handler.MissingMetadata = true;
        var first = await limited.GetEpisodesAsync(new(series.SourceId, tv), default);
        Check(first.Episodes is [{ Season: 1, Number: 1 }], "Only confirmed episode without metadata");
    }

    private static void Check(bool success, string message)
    {
        if (!success) throw new Exception("RgShows: " + message);
    }

    private sealed class Handler : HttpMessageHandler
    {
        public bool MissingMetadata { get; set; }
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken token)
        {
            Check(request.Method == HttpMethod.Get && request.Headers.Referrer is null &&
                !request.Headers.Contains("Origin"), "Plain GET");
            var url = request.RequestUri!;
            Check(request.Headers.Authorization is null, "Unexpected authorization header");
            Check(url.Host == "api.themoviedb.org"
                ? url.Query.StartsWith("?api_key=") && url.Query.Length > 9
                : url.Query.Length == 0, "API key scope");
            var json = url.GetLeftPart(UriPartial.Path) switch
            {
                "https://api.rgshows.me/main/movie/550" => """{"stream":{"url":"https://cdn.test/1080p.mp4?q=1"}}""",
                "https://api.rgshows.me/main/movie/1" => """{"stream":null}""",
                "https://api.rgshows.me/main/movie/2" => """{"stream":{"url":"file:///etc/hosts"}}""",
                "https://api.rgshows.me/main/movie/3" => "<html>",
                "https://api.rgshows.me/main/tv/1396/1/1" => """{"stream":{"url":"https://cdn.test/1/1.m3u8"}}""",
                "https://api.rgshows.me/main/tv/1396/2/2" => """{"stream":{"url":"https://cdn.test/2/2.m3u8"}}""",
                "https://api.themoviedb.org/3/tv/1396" when MissingMetadata => """{"seasons":[]}""",
                "https://api.themoviedb.org/3/tv/1396" => """
                    {"seasons":[{"season_number":0,"episode_count":2},{"season_number":2,"episode_count":2},
                                {"season_number":1,"episode_count":1}]}
                    """,
                _ => throw new Exception($"Unexpected request: {url.AbsolutePath}")
            };
            return Task.FromResult(new HttpResponseMessage { Content = new StringContent(json) });
        }
    }
}
