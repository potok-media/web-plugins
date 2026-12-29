using OnlineBalancers;
using OnlineBalancers.Providers;

public static class StudioTests
{
    private const string Flower = "https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4";

    public static async Task RunAsync()
    {
        using var http = new HttpClient(new Pages());
        var movie = new MediaQuery("movie", "Цветок", "Flower", null, 2010, null, 42);
        var series = movie with { Type = "tv" };

        foreach (var (name, id, query, season, number, referer) in new[]
        {
            ("LeProduction", "leproduction", series, 2, 5, "https://player.example/playlist_iframe/42/"),
            ("LeProduction", "leproduction", movie with { OriginalTitle = "Bloom" }, 1, 1, "https://player.example/playlist_iframe/1/"),
            ("Kinotochka", "kinotochka", series, 3, 7, "https://kinovibe.vip/flower-3-sezon.html"),
            ("Kinotochka", "kinotochka", series with { KinopoiskId = null }, 3, 7, "https://kinovibe.vip/flower-3-sezon.html"),
            ("Kinotochka", "kinotochka", movie with { KinopoiskId = 43 }, 1, 1, "https://kinovibe.vip/flower.html"),
            ("Kinoteatrkg", "kinoteatrkg", movie, 1, 1, "https://kinoteatr.kg/site/view?id=42"),
            ("Kinoteatrkg", "kinoteatrkg", movie with { Title = "Bloom" }, 1, 1, "https://kinoteatr.kg/site/mult?id=9")
        })
        {
            IOnlineProvider provider = name switch
            {
                "LeProduction" => new LeProductionProvider(http),
                "Kinotochka" => new KinotochkaProvider(http),
                "Kinoteatrkg" => new KinoteatrkgProvider(http),
                _ => throw new Exception(name)
            };
            var source = (await provider.SearchAsync(query, default)).Single();
            if (source.Provider != id || source.MediaType != query.Type)
                throw new Exception($"Wrong studio source: {source}");
            var episodes = await provider.GetEpisodesAsync(new(source.SourceId, query), default);
            var episode = episodes.Episodes.Single(e => e.Season == season && e.Number == number);
            var playback = await provider.ResolveAsync(new(source.SourceId, query, season, number, null,
                episode.Audios.Single().Locator), default);
            var expectedUrl = referer.EndsWith("mult?id=9") ? "https://kinoteatr.kg/media/flower.mp4" : Flower;
            if (playback.Url != expectedUrl || playback.Headers?["Referer"] != referer)
                throw new Exception($"Wrong playback: {id} {playback}");
            if (id == "leproduction" && (playback.Quality != "1080p" || playback.Variants?.Count != 2))
                throw new Exception("LeProduction lost a quality");
            if (id == "kinotochka" && query.Type == "tv")
            {
                var first = await provider.ResolveAsync(new(source.SourceId, query, 3, 1, null, null), default);
                if (first.Url != "https://cdn.example/x720.mp4" || first.Variants?.Count != 2)
                    throw new Exception("Kinotochka failed to expand MP4 qualities");
            }
            try
            {
                await provider.GetEpisodesAsync(new("//localhost/evil.html", query), default);
                throw new Exception($"Invalid page accepted by {id}");
            }
            catch (ProviderException) { }
        }
    }

    private sealed class Pages : HttpMessageHandler
    {
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken token)
        {
            var uri = request.RequestUri!;
            var variants = $"[480p]https://cdn.example/low.mp4,[1080p]{Flower}";
            var body = uri.AbsoluteUri switch
            {
                var url when url.StartsWith("https://www.le-production.tv/index.php?do=search&") =>
                    $"""<div class="short-item"><h3><a href="/{(url.EndsWith("Bloom") ? "1" : "42")}.html">Цветок</a></h3></div>""",
                "https://www.le-production.tv/42.html" => """<iframe id="omfg" src="https://player.example/playlist_iframe/42/">""",
                "https://www.le-production.tv/1.html" => """<iframe src="https://player.example/playlist_iframe/1/">""",
                "https://player.example/playlist_iframe/42/" when request.Headers.Referrer?.AbsolutePath == "/42.html" =>
                    $$"""file: [{"comment":"Цветок 2 сезон 5 серия","file":"{{variants}}"},], embed:1""",
                "https://player.example/playlist_iframe/1/" => $"""file:"{variants}",embed:1""",
                "https://kinovibe.vip/api/find-by-kinopoisk.php?kinopoisk=42" => """[{"url":"https://kinovibe.vip/flower-3-sezon.html"}]""",
                "https://kinovibe.vip/api/find-by-kinopoisk.php?kinopoisk=43" => """[{"url":"https://kinovibe.vip/flower.html"}]""",
                "https://kinovibe.vip/index.php?do=search" when request.Method == HttpMethod.Post &&
                    (await request.Content!.ReadAsStringAsync(token)).Contains("story=") =>
                    """<div class="sres-wrap clearfix"><a href="/flower-3-sezon.html"><h2>Цветок 3 Сезон (2010)</h2></a></div>""",
                "https://kinovibe.vip/flower-3-sezon.html" => """file:"https://cdn.example/list.txt" """,
                "https://cdn.example/list.txt" =>
                    $$"""{"playlist":[{"comment":"1 серия","file":"https://cdn.example/x[480,720].mp4"},{"comment":"7 серия<br>","file":"{{Flower}}"}]}""",
                "https://kinovibe.vip/flower.html" => $"""id:"playerjshd", file:"https://cdn.example/low.mp4,{Flower}" """,
                "https://kinoteatr.kg/site/suggest?term=Bloom" => "{}",
                "https://kinoteatr.kg/search?query=Bloom" => """<a href="/site/mult?id=9"><img alt="Bloom"></a>""",
                "https://kinoteatr.kg/site/mult?id=9" => """<h2 class="text-danger">Bloom</h2><video src="media/flower.mp4">""",
                var url when url.StartsWith("https://kinoteatr.kg/site/suggest?term=") =>
                    """{"films":[{"id":41,"title":"Цветок"},{"id":"42","title":"Цветок"}]}""",
                "https://kinoteatr.kg/site/view?id=41" => $"""<h1>Цветок</h1><span>Год</span><strong>1998</strong><video src="{Flower}">""",
                "https://kinoteatr.kg/site/view?id=42" => $"""<h1>Цветок<span>Flower</span></h1><video src="/trailer.mp4"><div class="kt-view-player-box"><source src="{Flower}"></div>""",
                Flower or "https://kinoteatr.kg/media/flower.mp4" when request.Headers.Referrer?.Host == "kinoteatr.kg" &&
                    request.Headers.Range?.ToString() == "bytes=0-0" => "",
                _ => throw new Exception($"Unexpected request: {uri}")
            };
            return new HttpResponseMessage(System.Net.HttpStatusCode.OK) { Content = new StringContent(body) };
        }
    }
}
