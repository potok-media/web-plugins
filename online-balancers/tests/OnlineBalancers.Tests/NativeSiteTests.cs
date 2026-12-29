using System.Net;
using OnlineBalancers;
using OnlineBalancers.Providers;

public static class NativeSiteTests
{
    public static async Task LordFilmAsync()
    {
        using var http = new HttpClient(new Handler(request =>
        {
            var uri = request.RequestUri!;
            if (uri.Host == "gv.lordfilm5.pro")
                return new(HttpStatusCode.Found) { Headers = { Location = new("https://rh.lordfilm5.pro/search-result/") } };
            if (uri.AbsolutePath == "/search-result/" && request.Method == HttpMethod.Post)
                return Html("""<div class="th-item"><a class="th-in" href="https://rh.lordfilm5.pro/serialy/123.html"><div class="th-title">Дюна</div>""");
            if (uri.AbsolutePath == "/serialy/123.html")
            {
                if (!request.Headers.Contains("Cookie"))
                    return new(HttpStatusCode.Found) { Headers = { { "Location", uri.AbsoluteUri }, { "Set-Cookie", "session=example; Path=/; Secure" } } };
                return Html("""<iframe src="//api.datavex.ws/embed/movie/74701"></iframe>""");
            }
            if (uri.Host == "api.datavex.ws" && !request.Headers.Contains("Cookie"))
                return Html("""playlist: { seasons: [{"season":1,"blocked":false,"episodes":[{"episode":"1","hls":"https://cdn.test/master.m3u8","dasha":"https://cdn.test/master.mpd"},{"episode":"2","dasha":"https://cdn.test/master.mpd"}]}] }""");
            throw new Exception(uri.AbsolutePath);
        }));
        var provider = new LordFilmProvider(http);
        var query = new MediaQuery("tv", "Дюна", null, null, null, null, null);
        var source = (await provider.SearchAsync(query, default)).Single();
        var episodes = (await provider.GetEpisodesAsync(new(source.SourceId, query), default)).Episodes;
        var episode = episodes.Single(e => e.Number == 1);
        var playback = await provider.ResolveAsync(new(source.SourceId, query, 1, 1, null, episode.Locator), default);
        if (playback.Url != "https://cdn.test/master.m3u8" || playback.Headers?["Referer"] != "https://api.datavex.ws/")
            throw new Exception("LordFilm lost the series stream or embed origin.");
        var dash = episodes.Single(e => e.Number == 2);
        try
        {
            await provider.ResolveAsync(new(source.SourceId, query, 1, 2, null, dash.Locator), default);
            throw new Exception("LordFilm exposed a DASH manifest as MP4.");
        }
        catch (ProviderException e) when (e.Message.Contains("DASH")) { }
    }

    public static async Task RuDubAsync()
    {
        using var http = new HttpClient(new Handler(request =>
        {
            var uri = request.RequestUri!;
            if (uri.Host == "play26.ru-dub.xyz") throw TlsFailure();
            return Html(uri.AbsolutePath switch
            {
                "/catalogue.html" => """<a href="https://play27.ru-dub.xyz/show/" >Сериал <span>2</span></a>""",
                "/show/" => """
                    <a href="https://play27.ru-dub.xyz/show/video/22"><div class="poster__meta ws-nowrap">1 сезон, 2 серия</div></a>
                    <a href="https://play27.ru-dub.xyz/show/video/21"><div class="poster__meta ws-nowrap">1 сезон, 1 серия</div></a>
                    """,
                "/show/video/22" => """<iframe src="https://player.test/index.php?v=/s1/aaa222"></iframe>""",
                "/show/video/21" => """<iframe src="https://player.test/index.php?v=/s1/aaa111"></iframe>""",
                "/index.php" => $$"""window.PLAYER_CONTEXT = {"currentLink":"{{uri.Query[3..]}}","episodes":[]};""",
                "/vid.php" => $"#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=3139300,RESOLUTION=1280x720\nhttps://cdn.test{Uri.UnescapeDataString(uri.Query[3..])}.m3u8\n",
                _ => throw new Exception(uri.AbsolutePath)
            });
        }));
        var provider = new RuDubProvider(http);
        var query = new MediaQuery("tv", "Сериал", null, null, null, null, null);
        var source = (await provider.SearchAsync(query, default)).Single();
        var episodes = (await provider.GetEpisodesAsync(new(source.SourceId, query), default)).Episodes;
        if (!episodes.Select(e => e.Number).SequenceEqual([1d, 2d])) throw new Exception("Missing RuDub episode.");
        var playback = await provider.ResolveAsync(new(source.SourceId, query, 1, 1, null, episodes[0].Locator), default);
        if (playback.Url != "https://cdn.test/s1/aaa111.m3u8" || playback.Quality != "720p")
            throw new Exception("Wrong RuDub episode or quality.");
    }

    public static async Task LeProductionAsync()
    {
        using var http = new HttpClient(new Handler(request =>
        {
            var uri = request.RequestUri!;
            if (uri.Host == "www.le-production.tv") throw TlsFailure();
            return Html(uri.AbsoluteUri switch
            {
                var url when url.StartsWith("https://www.le-production.online/index.php?do=search&") =>
                    """<div class="short-item"><h3><a href="https://www.le-production.online/serial/367-kniga-boby-fetta.html">Книга Бобы Фетта</a></h3>""",
                "https://www.le-production.online/serial/367-kniga-boby-fetta.html" =>
                    """<iframe src="https://csst.online/playlist_iframe/18955/" id="omfg"></iframe>""",
                "https://csst.online/playlist_iframe/18955/" =>
                    """
                    file: [
                        {"comment":"Глава 02. Племена Татуина","file":"[1080p]https://cdn.test/chapter.mp4"},
                        {"comment":"The.Book.of.Boba.Fett.S01E07.1080p","file":"[1080p]https://cdn.test/finale.mp4"}
                    ], embed: 'example'
                    """,
                _ => throw new Exception(uri.AbsolutePath)
            });
        }));
        var provider = new LeProductionProvider(http);
        var query = new MediaQuery("tv", "Книга Бобы Фетта", null, null, null, null, null);
        var source = (await provider.SearchAsync(query, default)).Single();
        var episodes = (await provider.GetEpisodesAsync(new(source.SourceId, query), default)).Episodes;
        if (!episodes.Select(e => e.Number).SequenceEqual([2d, 7d]))
            throw new Exception("LeProduction lost a chapter or S01E07.");
    }

    public static async Task KinoteatrkgAsync()
    {
        using var http = new HttpClient(new Handler(request =>
        {
            var uri = request.RequestUri!;
            if (uri.Host == "kinoteatr.kg") throw TlsFailure();
            if (uri.Host != "www.kinoteatr.kg") throw new Exception(uri.Host);
            return uri.AbsolutePath switch
            {
                "/site/suggest" => Html("""{"films":[{"id":"3081","title":"Дюна"}]}"""),
                "/site/view" => Html("""<h1>Дюна<span>Dune: Part One</span></h1><div class="kt-view-player-box"><source src="/video3/Filmu/7Dune.2021.mp4">"""),
                "/video3/Filmu/7Dune.2021.mp4" => new(HttpStatusCode.PartialContent),
                _ => throw new Exception(uri.AbsolutePath)
            };
        }));
        var provider = new KinoteatrkgProvider(http);
        var query = new MediaQuery("movie", "Дюна", null, null, 2021, null, null);
        var source = (await provider.SearchAsync(query, default)).Single();
        var playback = await provider.ResolveAsync(new(source.SourceId, query, 1, 1, null, null), default);
        if (playback.Url != "https://www.kinoteatr.kg/video3/Filmu/7Dune.2021.mp4" ||
            playback.Headers?["Referer"] != "https://www.kinoteatr.kg/site/view?id=3081")
            throw new Exception("Lost Kinoteatr.kg canonical origin.");
    }

    private static HttpRequestException TlsFailure() => new(HttpRequestError.SecureConnectionError, "TLS");
    private static HttpResponseMessage Html(string body) => new(HttpStatusCode.OK) { Content = new StringContent(body) };
    private sealed class Handler(Func<HttpRequestMessage, HttpResponseMessage> respond) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken token) =>
            Task.FromResult(respond(request));
    }
}
