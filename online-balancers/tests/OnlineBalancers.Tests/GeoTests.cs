using OnlineBalancers;
using OnlineBalancers.Providers;

public static class GeoTests
{
    public static async Task RunAsync()
    {
        using var http = new HttpClient(new Fixtures());
        var tv = new MediaQuery("tv", "Тест", "Test Show", null, 2024, null, null);
        var movie = tv with { Type = "movie" };
        IOnlineProvider asia = new AsiaGeProvider(http);
        IOnlineProvider geo = new GeosaitebiProvider(http);
        IOnlineProvider kino = new KinoflixProvider(http);
        Check((await asia.SearchAsync(movie, default)).Count == 0, "AsiaGe is series only");
        Check((await geo.SearchAsync(tv, default)).Count == 0, "Geosaitebi is movies only");

        foreach (var provider in new[] { asia, kino })
        {
            var source = (await provider.SearchAsync(tv, default)).Single();
            Check(source.Provider == (provider == asia ? "asiage" : "kinoflix") &&
                source.Year == 2024 && source.Title == "A & B", "Series card");
            var episodes = await provider.GetEpisodesAsync(new(source.SourceId, tv), default);
            Check(episodes.Episodes is [{ Season: 2, Number: 1 }, { Season: 2, Number: 3 }], "Episode numbering");
            var selection = new PlaybackSelection(source.SourceId, tv, 2, 3, null, episodes.Episodes[1].Locator);
            var result = await provider.ResolveAsync(selection, default);
            Check(result.Url == "https://cdn.test/3.m3u8", "Select exact episode");
            if (provider == kino)
                Check(result.Headers?["Referer"] == "https://player.test/embed", "Kinoflix embed referer");
            else
                Check((await provider.ResolveAsync(selection with { Episode = 1, Locator = null }, default)).Url
                    == "https://cdn.test/1.mp4", "Prefer download");
            await Reject(provider, selection with { Episode = 2 });
            await Reject(provider, selection with { SourceId = "//other.test/page" });
        }

        var film = (await geo.SearchAsync(movie, default)).Single();
        Check(film.Provider == "geosaitebi" && film.Year == 2024 && film.Title == "Test Show", "Movie card");
        var play = new PlaybackSelection(film.SourceId, movie, null, null, null, null);
        var stream = await geo.ResolveAsync(play, default);
        Check(stream.Url == "https://cdn.test/movie.m3u8" && stream.Headers?["Origin"] == "https://geosaitebi.tv"
            && stream.Headers["Referer"] == "https://geosaitebi.tv/", "Movie headers");
        await Reject(geo, play with { SourceId = "https://other.test/x" });
        await Reject(geo, play with { SourceId = "/redirect.html" });
        var kfilm = (await kino.SearchAsync(movie with { OriginalTitle = "Film" }, default)).Single();
        Check((await kino.ResolveAsync(play with { SourceId = kfilm.SourceId }, default)).Url
            == "https://cdn.test/film.m3u8", "Kinoflix flat playlist");
    }

    private static async Task Reject(IOnlineProvider provider, PlaybackSelection selection)
    {
        try { await provider.ResolveAsync(selection, default); }
        catch (ProviderException) { return; }
        throw new Exception($"Unexpected playback from {provider.Id}");
    }

    private static void Check(bool condition, string message)
    {
        if (!condition) throw new Exception(message);
    }

    // Synthetic fragments from the public Modules/OnlineGEO controller and model contracts.
    private sealed class Fixtures : HttpMessageHandler
    {
        private const string Search = "/index.php?do=search&subaction=search&search_start=0&full_search=0&story=Test%20Show";

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken token)
        {
            if (request.RequestUri!.AbsoluteUri == "https://geosaitebi.tv/redirect.html")
            {
                // Simulate HttpClient following a redirect to a different authority.
                request.RequestUri = new Uri("https://geosaitebi.ai/redirect.html");
                return Task.FromResult(new HttpResponseMessage
                {
                    RequestMessage = request,
                    Content = new StringContent("""{file: "https://cdn.test/movie.m3u8"}""")
                });
            }
            var body = request.RequestUri!.AbsoluteUri switch
            {
                "https://asia.com.ge" + Search => """
                    <div class="movie-item"><a href="https://asia.com.ge/show.html"><div class="mob-titl-3">A &amp; B</div></a><a href="/year/2024/"></a></div>
                    """,
                "https://asia.com.ge/show.html" => """
                    <b>სეზონების რაოდენობა:</b> 2 <script>setup({file: [
                    {"title":"Episode 1","download":"https://cdn.test/1.mp4","file":"{ka}https://cdn.test/other.mp4"},
                    {"title":"Episode 3","file":"{ka}https://cdn.test/3.m3u8;{en}https://cdn.test/other.m3u8"},], "vast":""})</script>
                    """,
                "https://geosaitebi.tv" + Search => """
                    <div class="tu-cat-6"><div class="tu-cat-16"><a href="https://geosaitebi.tv/film.html">Test Show</a></div><span class="w-v-d-2">2024</span></div>
                    """,
                "https://geosaitebi.tv/film.html" => """{file: "https://cdn.test/movie.m3u8"}""",
                "https://kinoflix.tv/filter-movies?type=search&search=Test%20Show" => Card("series"),
                "https://kinoflix.tv/filter-movies?type=search&search=Film" => Card("film"),
                "https://kinoflix.tv/series" => """<iframe src="https://player.test/start"></iframe>""",
                "https://kinoflix.tv/film" => """<iframe src="https://player.test/movie"></iframe>""",
                "https://player.test/start" => """<iframe id="ka_embed" src="https://player.test/embed"></iframe>""",
                "https://player.test/movie" => """<iframe id="ka_embed" src="https://player.test/flat"></iframe>""",
                "https://player.test/embed" => """file:"https://player.test/show.json" """,
                "https://player.test/flat" => """file:"https://player.test/film.json" """,
                "https://player.test/show.json" => """
                    [{"title":"Season 2","folder":[{"title":"Episode 1","file":"https://cdn.test/1.m3u8"},
                    {"title":"Episode 3","file":"https://cdn.test/3.m3u8"}]}]
                    """,
                "https://player.test/film.json" => """[{"title":"Film","file":"https://cdn.test/film.m3u8"}]""",
                _ => throw new Exception($"Unexpected request: {request.RequestUri}")
            };
            return Task.FromResult(new HttpResponseMessage { Content = new StringContent(body), RequestMessage = request });
        }

        private static string Card(string path) => $"""
            <div class="filter_cols"><div class="popular-card__title"><a href="https://kinoflix.tv/{path}"><p>A &amp; B</p><span>Test Show</span></a></div><div class="year">2024</div></div>
            """;
    }
}
