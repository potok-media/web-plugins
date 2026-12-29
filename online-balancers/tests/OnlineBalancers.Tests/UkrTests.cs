using Microsoft.Extensions.Caching.Memory;
using OnlineBalancers;
using OnlineBalancers.Providers;

public static class UkrTests
{
    public static async Task RunAsync()
    {
        using var http = new HttpClient(new Fixtures());
        var query = new MediaQuery("tv", "Тест", "Test Show", null, 2024, null, null);
        (IOnlineProvider Provider, string Id, string Voice)[] cases =
        [
            (new BamBooProvider(http), "bamboo", "B"),
            (new UaKinoProvider(http), "uakino", "Dub"),
            (new KinoUkrProvider(http), "kinoukr", "Studio"),
            (new UAFilmProvider(http), "uafilm", "UA")
        ];
        foreach (var (provider, name, voice) in cases)
        {
            var item = (await provider.SearchAsync(query, default)).Single();
            if (item.Provider != name || item.Title != "Тест") throw new Exception(name);
            var result = await provider.GetEpisodesAsync(new(item.SourceId, query), default);
            var episode = result.Episodes.Single(e => e.Season == 2 && e.Number == 3);
            var audio = episode.Audios.Single(a => a.Name == voice);
            var playback = await provider.ResolveAsync(new(item.SourceId, query, 2, 3, voice, audio.Locator), default);
            if (playback.Url != "https://cdn.example/3/index.m3u8?x=1&y=2" || playback.Voice != voice)
                throw new Exception($"{name}: wrong stream");
            try
            {
                await provider.GetEpisodesAsync(new("https://outside.example/1.html", query), default);
                throw new Exception($"{name}: accepted external source");
            }
            catch (ProviderException) { }
            if (name == "uafilm")
            {
                var movie = await provider.ResolveAsync(new("18", query with { Type = "movie" }, null, null, null, null), default);
                if (movie.Url != "https://cdn.example/movie.m3u8") throw new Exception("UAFilm movie");
            }
        }
        var movieResult = await new BamBooProvider(http).GetEpisodesAsync(new("/movie.html", query with { Type = "movie" }), default);
        if (movieResult.Episodes.Single().Number != 1) throw new Exception("BamBoo parsed a film title as an episode");
        await EneyidaSelectionAsync(http, query);
        var stream = await new BamBooProvider(http).ResolveAsync(
            new("/movie.html", query with { Type = "movie" }, null, null, null, null), default);
        if (stream.Quality != "HLS") throw new Exception("BamBoo inferred format from the query string");
    }

    private static async Task EneyidaSelectionAsync(HttpClient http, MediaQuery query)
    {
        using var cache = new MemoryCache(new MemoryCacheOptions());
        var provider = new EneyidaProvider(http, cache);
        var selection = new PlaybackSelection("show.html", query, 2, 3, "Dub", null);
        var playback = await provider.ResolveAsync(selection, default);
        if (playback.Url != "https://cdn.example/dub.m3u8" || playback.Voice != "Dub")
            throw new Exception("Eneyida ignored the requested episode or voice without a locator");
        try
        {
            await provider.ResolveAsync(selection with { Episode = 4 }, default);
            throw new Exception("Eneyida substituted another episode");
        }
        catch (ProviderException) { }
        foreach (var type in new[] { "tv", "movie" })
        {
            var source = (await provider.SearchAsync(query with { Type = type }, default)).Single();
            if (source.MediaType != type) throw new Exception("Eneyida reused another media type from cache");
        }
    }

    private sealed class Fixtures : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken token)
        {
            var url = request.RequestUri!.AbsoluteUri;
            var body = url switch
            {
                "https://bambooua.com/index.php?do=search&subaction=search&story=Test%20Show" =>
                    """<li class="col-sm-6 col-md-4 col-lg-3 col-xl-3 slide-item mt-5"><h6><a href="https://bambooua.com/1.html">Тест</a></h6><a href="/year/2024/"></a></li>""",
                "https://bambooua.com/1.html" =>
                    """<title>Тест 2 сезон</title><h3>A</h3><span class="play_me" data-title="Серія 3" data-file="https://cdn.example/a.m3u8"></span><h3>B</h3><span class="play_me" data-file="https://cdn.example/3/index.m3u8?x=1&amp;y=2"><p>Серія 3</p></span>""",
                "https://bambooua.com/movie.html" =>
                    """<span class="play_me" data-title="Тест 2024" data-file="https://cdn.example/movie.m3u8?source=movie.mp4"></span>""",
                "https://eneyida.tv/index.php?do=search" =>
                    """<article class="short"><a href="https://eneyida.tv/show.html" id="short_title">Тест</a></article>""",
                "https://eneyida.tv/show.html" => """<iframe src="https://ashdi.vip/serial/456"></iframe>""",
                "https://ashdi.vip/serial/456" =>
                    """
                    new Playerjs({file:'[{"title":"Studio","folder":[{"title":"Season 1","folder":[{"title":"1","file":"https://cdn.example/first.m3u8"}]},{"title":"Season 2","folder":[{"title":"3","file":"https://cdn.example/studio.m3u8"}]}]},{"title":"Dub","folder":[{"title":"Season 2","folder":[{"title":"3","file":"https://cdn.example/dub.m3u8"}]}]}]',});
                    """,
                "https://uakino.cx/index.php?do=search&subaction=search&search_start=0&full_search=0&story=Test%20Show" =>
                    """<div class="item expand-link grid-items__item"><a class="item__title truncate" href="/1.html">Тест</a></div>""",
                "https://uakino.cx/1.html" => """<iframe src="https://outside.example/embed/a"></iframe><iframe src="https://hdvbua.example/embed/a"></iframe>""",
                "https://hdvbua.example/embed/a" =>
                    """file: '[{"title":"2 сезон","folder":[{"title":"Dub","folder":[{"title":"3 серія","file":"https://cdn.example/3/index.m3u8?x=1&y=2"}]}]}]',""",
                "https://kinoukr.com/home/" => """<a class="mask flex-col ps-link" href="https://kinoukr.com/1.html"></a>""",
                "https://kinoukr.com/home/1.html" =>
                    """<h1 itemprop="name">Тест</h1><div class="foriginal">Test Show</div><span>Рік:</span> <a href="/">2024</a><iframe src="https://ashdi.vip/serial/123"></iframe>""",
                "https://ashdi.vip/serial/123" =>
                    """file: '[{"title":"Studio","folder":[{"title":"Сезон 2","folder":[{"title":"3","file":"https://cdn.example/3/index.m3u8?x=1&y=2"}]}]}]',""",
                "https://uafilm.me/api/v1/search/Test%20Show?loader=searchPage" =>
                    """{"results":[{"id":17,"name":"Тест","original_title":"Test Show","year":2024}]}""",
                "https://uafilm.me/api/v1/titles/17?loader=titlePage" => """{"title":{"is_series":true,"seasons_count":2}}""",
                "https://uafilm.me/api/v1/titles/17/seasons/1?loader=seasonPage" => """{"episodes":{"data":[]}}""",
                "https://uafilm.me/api/v1/titles/17/seasons/2?loader=seasonPage" =>
                    """{"episodes":{"data":[{"season_number":2,"episode_number":3,"primary_video":{"id":32,"name":"UA"}}]}}""",
                "https://uafilm.me/api/v1/watch/32" => """{"video":{"src":"https://cdn.example/3/index.m3u8?x=1&y=2"}}""",
                "https://uafilm.me/api/v1/titles/18?loader=titlePage" =>
                    """{"title":{"is_series":false,"videos":[{"origin":"ashdi","src":"https://cdn.example/movie.m3u8"}]}}""",
                _ => throw new Exception($"Unexpected request: {url}")
            };
            return Task.FromResult(new HttpResponseMessage(System.Net.HttpStatusCode.OK) { Content = new StringContent(body) });
        }
    }
}
