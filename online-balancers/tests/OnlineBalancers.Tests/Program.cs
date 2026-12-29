using System.Net;
using System.Text;
using System.Text.RegularExpressions;
using System.Text.Json;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Caching.Hybrid;
using Microsoft.Extensions.Logging;
using OnlineBalancers;
using OnlineBalancers.Providers;

var tests = new (string Name, Func<Task> Run)[]
{
    ("AniLiberty maps search, episodes and the best HLS quality", AniLibertyContract),
    ("AniLiberty resolves standalone movies", AniLibertyMovieTests.RunAsync),
    ("AniMedia validates release playlists", AniMediaTests.RunAsync),
    ("AnimeGo resolves movies", AnimeGoMovieTests.RunAsync),
    ("AnimeON resolves the selected episode", AnimeONEpisodeTests.RunAsync),
    ("Animebesst searches and resolves episodes", AnimebesstTests.RunAsync),
    ("Dreamerscast resolves release playlists", DreamerscastTests.RunAsync),
    ("Mikai resolves episode voices", MikaiTests.RunAsync),
    ("AiLiberty refreshes playlist links", AiLibertyTests.RunAsync),
    ("RgShows resolves TMDB sources", RgShowsTests.RunAsync),
    ("AsiaGe, Geosaitebi and Kinoflix resolve Georgian streams", GeoTests.RunAsync),
    ("Ukrainian catalogs resolve embedded players", UkrTests.RunAsync),
    ("Studio catalogs resolve movies and episodes", StudioTests.RunAsync),
    ("LordFilm follows site changes", NativeSiteTests.LordFilmAsync),
    ("LeProduction reads the current catalog", NativeSiteTests.LeProductionAsync),
    ("RuDub selects the requested release", NativeSiteTests.RuDubAsync),
    ("Kinoteatr.kg parses current catalog", NativeSiteTests.KinoteatrkgAsync),
    ("Kinogo and Zetflix parse catalogs and playlists", CatalogTests.RunAsync),
    ("RUTUBE filters games and VeoVeo/NinePeso honor episode and voice", MovieProviderRegressions.RunAsync),
    ("FanCDN uses a personal session", CdnTests.RunAsync),
    ("FanCDN client rejects redirects", FanCdnRedirect),
    ("AnimeGo exposes translations and resolves an HLS stream", AnimeGoContract),
    ("AnimeGo supports the current player/videos contract", AnimeGoCurrentContract),
    ("Kodik searches all aliases with isolated cache entries", KodikSearchTests.RunAsync),
    ("Kodik maps API seasons and decodes player streams", KodikContract),
    ("Kodik combines external identifiers and titles", KodikIdentifierPriorityContract),
    ("DASH playback routing", DashPlaybackTests.RunAsync),
    ("Lift and Collaps expose verified HLS variants", EmbedHlsTests.RunAsync),
    ("Kodik supports the current spaced bootstrap contract", KodikCurrentPlayerContract),
    ("KinoPub uses a request account for search, episodes and audio selection", KinoPubContract),
    ("KinoPub finds multi-season series like The Mentalist with Russian title and broadcast season year", KinoPubMentalistContract),
    ("Filmix maps app search, post playback and the device flow", FilmixContract),
    ("Filmix device flow uses the API host and supports host override", FilmixDeviceFlowContract),
    ("AnimeON maps search, translations and direct episode streams", AnimeONContract),
    ("AnimeLib maps adult search, episodes and video-server streams", AnimeLibContract),
    ("Animevost parses the DLE search, page playlist and frame streams", AnimevostContract),
    ("LordFilm parses DLE search and the nextembed player config", LordFilmContract),
    ("VideoHUB resolves a movie directly from its search source id", VideoHubMovieContract),
    ("VideoHUB accepts a Kinopoisk identifier from the identifier set", VideoHubIdentifierContract),
    ("VideoHUB falls back from an unresolved Alloha TMDB lookup to IMDb", VideoHubImdbFallbackContract),
    ("VideoHUB degrades to no result when Alloha is unavailable", VideoHubAllohaFailureContract),
    ("VeoVeo accepts an IMDb identifier from the identifier set", VeoVeoIdentifierContract),
    ("Collaps parses embed series/movies and resolves HLS streams", CollapsContract),
    ("Collaps uses its built-in key for title-only searches", CollapsTitleSearch),
    ("HDVB maps videos, serial episodes and iframe playlist streams", HdvbContract),
    ("VkMovie authenticates anonymously and resolves full-length 4K movies", VkMovieContract),
    ("Redheadsound parses DLE search and ladoni HTTP player data", RedheadsoundContract),
    ("Eneyida parses DLE search and Ashdi Playerjs embeds", EneyidaContract),
    ("Gencit resolves unpadded IMDb ids and ylitron player streams", GencitContract),
    ("Lift parses zenithjs embed series and HLS streams", LiftContract),
    ("AniMedia parses DLE search, vod links and HLS streams", AniMediaContract),
    ("RuDub parses catalog, player context and vid.php streams", RuDubContract),
    ("NinePeso resolves ChangeCDN embed and videobalanser HLS streams", NinePesoContract),
    ("RUTUBE finds full-length movies and resolves play options", RutubeMovieContract),
    ("RUTUBE accepts film queries without a release year", RutubeRelaxedMovieContract),
    ("RUTUBE falls back to the original movie title", RutubeOriginalTitleFallbackContract),
    ("RUTUBE rejects a movie mentioned inside a podcast roundup", RutubeRejectsIncidentalMentionContract),
    ("AniDUB rotates dead CDN nodes and force-proxies sibnet streams", AniDubContract),
    ("KinoWatch device flow exposes the current activation domain", KinoWatchDeviceFlowContract),
    ("KinoWatch persists renewable credentials and rotates them", KinoWatchTokenLifecycleContract),
    ("KinoWatch reports expired authorization instead of an empty search", KinoWatchExpiredTokenContract),
    ("Aladin resolves catalog search, movie translations, Borth BNSI streams and guard headers", AladinContract),
    ("Aladin chooses supported identifiers locally and falls back between them", AladinIdentifierFallbackContract),
    ("Aladin resolves series episodes and selects episode translation id from fileList", AladinSeriesContract),
    ("Media identifiers keep legacy fields backward compatible", MediaIdentifiersContract),
    ("Rezka uses the local account session for episodes and playback headers", RezkaContract),
    ("Provider search isolates failures and honors the requested source set", ProviderSearchContract),
    ("Provider search removes irrelevant title matches", ProviderSearchRelevanceContract),
    ("Provider search respects its concurrency bound", ProviderSearchConcurrencyContract),
    ("Provider search propagates request cancellation", ProviderSearchCancellationContract),
    ("Shared playback stops when the last caller disconnects", SharedPlaybackCancellation),
    ("Relay stops reading on disconnect", RelayCancellation),
    ("Provider logging stops reading failed responses on cancellation", LoggingCancellation),
    ("Routing closes incomplete responses without draining", RoutingCancellation),
    ("Aladin preserves caller cancellation", AladinCancellation),
    ("Aladin disconnect closes the pending WebSocket handshake", AladinSocketCancellation),
    ("Episode and playback services return opaque relayed stream URLs", ApplicationServicesContract),
    ("Playback batches deduplicate, cache and isolate partial failures", PlaybackBatchCacheContract),
    ("Playback batch fan-out respects its concurrency bound", PlaybackBatchConcurrencyContract),
    ("Playback cache keeps account credentials isolated", PlaybackAccountCacheIsolationContract),
    ("Provider search caches each provider result for one hour", ProviderSearchCacheContract),
    ("Playback routes each player and quality independently", PlaybackDeliveryContract),
    ("Stream relay forwards provider headers and rewrites every HLS resource", StreamRelayContract),
    ("Proxy config keeps a page session sticky and distributes sessions across the pool", ProxyRoutingContract),
    ("Playback resolution and stream tickets keep the selected session proxy", ProxyPlaybackContract),
    ("Search runs under the session proxy and partitions its cache by proxy", ProxySearchContract),
    ("Backend accepts the plugin session header and rejects malformed ids", OnlineSessionHeaderContract),
    ("Paid provider accounts are scoped and field-allowlisted", ProviderAccountContract),
    ("Service registration discovers all backend providers", ProviderDiscoveryContract),
    ("Provider failures log one structured error and rethrow", ProviderLoggingContract),
    ("Provider HTTP logging records one sanitized request", ProviderHttpRequestLoggingContract),
    ("Provider HTTP logging includes the complete upstream error body", ProviderHttpErrorLoggingContract),
    ("Provider HTTP logging includes transport exceptions", ProviderHttpExceptionLoggingContract),
    ("A stuck provider times out on its own budget and never blocks the search", ProviderTimeoutContract),
    ("Streaming search emits provider chunks in completion order before the final response", ProviderStreamingContract),
    ("An unexpected provider exception lands in errors without failing the batch", ProviderCatchAllContract),
    ("Plugin asset serving rejects traversal and identifies module content", PluginAssetsContract),
};

var failures = new List<string>();
foreach (var test in tests)
{
    try
    {
        await test.Run();
        Console.WriteLine($"PASS {test.Name}");
    }
    catch (Exception exception)
    {
        failures.Add($"FAIL {test.Name}\n{exception}");
    }
}

if (failures.Count > 0)
{
    Console.Error.WriteLine(string.Join("\n\n", failures));
    return 1;
}

return 0;

static async Task AniLibertyContract()
{
    var http = FakeHttp.Create(request => request.RequestUri!.AbsolutePath switch
    {
        "/api/v1/app/search/releases" => """
            [{"id":42,"year":2024,"name":{"main":"Тестовое аниме","english":"Test Anime"},"poster":{"src":"/poster.jpg"}}]
            """,
        "/api/v1/anime/releases/42" => """
            {"alias":"test-anime-season-2","name":{"main":"Тестовое аниме 2","english":"Test Anime II"},"episodes":[{"ordinal":1,"name":"Начало","hls_1080":"https://video.anilibria.test/1080.m3u8","hls_720":"https://video.anilibria.test/720.m3u8"}]}
            """,
        _ => throw new InvalidOperationException(request.RequestUri.ToString()),
    });
    var provider = new AniLibertyProvider(http);
    var query = new MediaQuery("tv", "Тестовое аниме", "Test Anime", null, 2024, null, null);

    var search = await provider.SearchAsync(query, default);
    Equal("42", Single(search).SourceId);

    var episodes = await provider.GetEpisodesAsync(new SourceSelection("42", query), default);
    var episode = Single(episodes.Episodes);
    Equal(2, episode.Season);
    Equal(1d, episode.Number);

    var playback = await provider.ResolveAsync(new PlaybackSelection("42", query, 2, 1, null, episode.Locator), default);
    Equal("https://video.anilibria.test/1080.m3u8", playback.Url);
    Equal("1080p", playback.Quality);
}

static async Task AnimeGoContract()
{
    const string searchHtml = """
        <div class="p-poster__stack" data-ajax-url="/anime/test-777"><div class="card-title text-truncate"><a href="/x">Тестовое аниме</a></div><div class="anime-year"><a>2024</a></div><img data-original="https://img.test/poster.jpg"></div>
        """;
    const string playerContent = """
        <div data-player="//aniboom.one/embed/token-1?episode=1&amp;translation=10" data-provider="1" data-provide-dubbing="100" data-episode="1"></div>
        <div data-player="//aniboom.one/embed/token-1?episode=1&amp;translation=20" data-provider="1" data-provide-dubbing="200" data-episode="2"></div>
        <div data-dubbing="100"><span class="x">
          Дубляж A</span></div><div data-dubbing="200"><span class="x">
          Дубляж B</span></div>
        """;
    var http = FakeHttp.Create(request => request.RequestUri!.Host == "animego.me" && request.RequestUri.AbsolutePath == "/search/anime"
        ? searchHtml
        : request.RequestUri.Host == "animego.me" && request.RequestUri.AbsolutePath == "/player/777"
            ? "not-json"
        : request.RequestUri.Host == "animego.me" && request.RequestUri.AbsolutePath == "/anime/777/player"
            ? System.Text.Json.JsonSerializer.Serialize(new { content = playerContent })
            : request.RequestUri.Host == "aniboom.one"
                ? """<script>window.data={"hls":"{\"src\":\"//cdn.test/master.m3u8\"}"};</script>"""
                : throw new InvalidOperationException(request.RequestUri.ToString()));
    var provider = new AnimeGoProvider(http);
    var query = new MediaQuery("tv", "Тестовое аниме", null, null, 2024, null, null);

    var search = await provider.SearchAsync(query, default);
    Equal("777", Single(search).SourceId);

    var episodes = await provider.GetEpisodesAsync(new SourceSelection("777", query), default);
    var episode = episodes.Episodes.First(item => item.Number == 1);
    Equal(2, episode.Audios.Count);

    var playback = await provider.ResolveAsync(new PlaybackSelection("777", query, 1, 1, "Дубляж B", episode.Audios[1].Locator), default);
    Equal("https://cdn.test/master.m3u8", playback.Url);
    Equal("Дубляж B", playback.Voice);
}

static async Task KodikContract()
{
    const string api = """
        {"results":[{"id":"kodik-1","title":"Тестовое аниме","title_orig":"Test Anime","type":"anime-serial","year":2024,"link":"//kodikplayer.com/video/movie-link","last_season":1,"translation":{"title":"Дубляж"},"seasons":{"1":{"episodes":{"1":"//kodikplayer.com/video/episode-link"}}}}]}
        """;
    const string iframe = """
        <script src="/assets/js/app.player_deadbeef.js"></script><script>advertDebug=false;domain="d";d_sign="ds";pd="p";pd_sign="ps";ref="r";ref_sign="rs";vInfo.type='anime';vInfo.hash='h';vInfo.id='i';preview-icons=true;</script>
        """;
    var encodedEndpoint = Convert.ToBase64String(Encoding.UTF8.GetBytes("/get-video"));
    const string encodedStream = "https://cdn.test/manifest.m3u8";
    var http = FakeHttp.Create(request => request.RequestUri!.Host switch
    {
        "kodik-api.com" => KodikSearchResponse(request, api),
        "kodikplayer.com" when request.RequestUri.AbsolutePath.StartsWith("/video/") => iframe,
        "kodikplayer.com" when request.RequestUri.AbsolutePath.Contains("app.player") => $"type:\"POST\",url:atob(\"{encodedEndpoint}\")",
        "kodikplayer.com" when request.RequestUri.AbsolutePath == "/get-video" =>
            $"{{\"720\":[{{\"src\":\"{encodedStream}\"}}],\"480\":[{{\"src\":\"{encodedStream}\"}}]}}",
        _ => throw new InvalidOperationException(request.RequestUri.ToString()),
    });
    var provider = new KodikProvider(http);
    var query = new MediaQuery("tv", "Тестовое аниме", "Test Anime", "tt123", 2024, null, null);

    var search = await provider.SearchAsync(query, default);
    var source = Single(search);
    Equal("kodik-1", source.SourceId);

    var episodes = await provider.GetEpisodesAsync(new SourceSelection(source.SourceId, query), default);
    var episode = Single(episodes.Episodes);
    Equal(1, episode.Season);
    Equal(1d, episode.Number);

    var playback = await provider.ResolveAsync(new PlaybackSelection(source.SourceId, query, 1, 1, "Дубляж", episode.Locator), default);
    Equal("https://cdn.test/manifest.m3u8", playback.Url);
    Equal("480p", playback.Quality);
    Equal("480p", Single(playback.Variants!).Quality);
}

static string KodikSearchResponse(HttpRequestMessage request, string response)
{
    var query = request.RequestUri!.Query;
    Equal(true, Regex.IsMatch(query, @"\btoken=[^&]+"));
    if (!query.Contains("title=Test%20Anime", StringComparison.Ordinal)) return """{"results":[]}""";
    Equal(false, query.Contains("kinopoisk_id=", StringComparison.Ordinal));
    return response;
}

static async Task KodikIdentifierPriorityContract()
{
    var calls = new List<Uri>();
    var http = FakeHttp.Create(request =>
    {
        calls.Add(request.RequestUri!);
        return """
            {"results":[{"id":"kodik-kp","title":"Блич","title_orig":"Bleach","type":"anime-serial","year":2022}]}
            """;
    });
    var provider = new KodikProvider(http);
    var query = new MediaQuery(
        "tv",
        "Блич",
        "BLEACH",
        "tt0434665",
        2022,
        30984,
        null,
        [
            new MediaIdentifier(MediaIdentifierTypes.Imdb, "tt0434665"),
            new MediaIdentifier(MediaIdentifierTypes.Kinopoisk, "123456"),
        ]);

    Equal("kodik-kp", Single(await provider.SearchAsync(query, default)).SourceId);
    Equal(4, calls.Count);
    Equal(true, calls.Any(url => url.Query.Contains("kinopoisk_id=123456")));
    Equal(true, calls.Any(url => url.Query.Contains("imdb_id=tt0434665")));
    Equal(2, calls.Count(url => url.Query.Contains("title=")));
}

static async Task AnimeGoCurrentContract()
{
    const string searchHtml = """
        <div class="ani-grid__item">
          <a class="ani-grid__item-picture" href="/anime/test-anime-777"><img src="https://img.test/current.jpg" alt="Тестовое аниме"></a>
          <div class="fw-lighter small">Test Anime</div>
          <div class="ani-grid__item-title"><a href="/anime/test-anime-777">Тестовое аниме</a></div>
          <div class="ani-grid__item-genres"><span>Сериал</span><span>2024</span></div>
        </div>
        """;
    const string playerHtml = """
        <div data-anime-player-episodes-total-value="2" data-anime-player-episodes-page-size-value="100">
          <div data-episode-number="1" data-episode-page="0" data-episode="5001"></div>
          <div data-episode-number="2" data-episode-page="0" data-episode="5002"></div>
        </div>
        """;
    const string videoHtml = """
        <button data-player="//aniboom.one/embed/amber" data-provider-slug="aniboom" data-translation-id="10" data-translation-title="Amber"></button>
        <button data-player="//aniboom.one/embed/jam-club" data-provider-slug="aniboom" data-translation-id="20" data-translation-title="JAM CLUB"></button>
        <button data-player="//aniboom.one/embed/anilibria" data-provider-slug="aniboom" data-translation-id="30" data-translation-title="AniLibria"></button>
        <button data-player="//kodikplayer.com/video/current-link" data-provider-slug="kodik" data-translation-id="20" data-translation-title="Дубляж B"></button>
        <button data-player="/cdn-iframe/123/1/1" data-provider-slug="cvh" data-translation-id="40" data-translation-title="CVH Voice"></button>
        <button data-player="//unknown.test/embed/ignored" data-provider-slug="future-player" data-translation-id="50" data-translation-title="Future Voice"></button>
        """;
    const string iframe = """
        <script src="/assets/js/app.player_deadbeef.js"></script><script>advertDebug=false;domain="d";d_sign="ds";pd="p";pd_sign="ps";ref="r";ref_sign="rs";vInfo.type='anime';vInfo.hash='h';vInfo.id='i';preview-icons=true;</script>
        """;
    var encodedEndpoint = Convert.ToBase64String(Encoding.UTF8.GetBytes("/get-video"));
    var http = FakeHttp.Create(request => (request.Method.Method, request.RequestUri!.Host, request.RequestUri.AbsolutePath) switch
    {
        ("GET", "animego.me", "/search/anime") => searchHtml,
        ("GET", "animego.me", "/player/777") => System.Text.Json.JsonSerializer.Serialize(new { status = "success", data = new { content = playerHtml } }),
        ("GET", "animego.me", "/player/videos/5001") => System.Text.Json.JsonSerializer.Serialize(new { status = "success", data = new { content = videoHtml } }),
        ("GET", "aniboom.one", "/embed/amber") => """<script>window.data={"hls":"{\"src\":\"//cdn.test/amber.m3u8\"}"};</script>""",
        ("GET", "aniboom.one", "/embed/jam-club") => """<script>window.data={"hls":"{\"src\":\"//cdn.test/jam-club.m3u8\"}"};</script>""",
        ("GET", "aniboom.one", "/embed/anilibria") => """<script>window.data={"hls":"{\"src\":\"//cdn.test/anilibria.m3u8\"}"};</script>""",
        ("GET", "kodikplayer.com", "/video/current-link") => iframe,
        ("GET", "kodikplayer.com", "/assets/js/app.player_deadbeef.js") => $"type:\"POST\",url:atob(\"{encodedEndpoint}\")",
        ("POST", "kodikplayer.com", "/get-video") => "{\"1080\":[{\"src\":\"https://cdn.test/current-1080.m3u8\"}],\"720\":[{\"src\":\"https://cdn.test/current-720.m3u8\"}]}",
        ("GET", "plapi.cdnvideohub.com", "/api/v1/player/sv/playlist") => """
            {"items":[{"vkId":"cvh-video","voiceStudio":"CVH Voice","voiceType":"Дубляж","season":1,"episode":1}]}
            """,
        ("GET", "plapi.cdnvideohub.com", "/api/v1/player/sv/video/cvh-video") => """
            {"sources":{"mpegFullHdUrl":"https://cdn.test/cvh-1080.m3u8","mpegHighUrl":"https://cdn.test/cvh-720.m3u8"}}
            """,
        _ => throw new InvalidOperationException(request.RequestUri.ToString()),
    });
    var provider = new AnimeGoProvider(http);
    var query = new MediaQuery("tv", "Тестовое аниме", "Test Anime", null, 2024, null, null);

    var source = Single(await provider.SearchAsync(query, default));
    Equal("777", source.SourceId);
    Equal("Test Anime", source.OriginalTitle);

    var episodes = await provider.GetEpisodesAsync(new SourceSelection("777", query), default);
    Equal(2, episodes.Episodes.Count);
    var episode = episodes.Episodes[0];
    Equal(1d, episode.Number);

    var playback = await provider.ResolveAsync(new PlaybackSelection("777", query, 1, 1, null, episode.Locator), default);
    Equal("https://cdn.test/amber.m3u8", playback.Url);
    Equal("Amber", playback.Voice);
    Equal("aniboom", playback.Player);
    Equal(3, playback.Players!.Count);

    var aniboom = playback.Players.Single(item => item.Id == "aniboom");
    Equal("AniBoom", aniboom.Name);
    Equal("Amber|JAM CLUB|AniLibria", string.Join('|', aniboom.Voices.Select(item => item.Name)));
    Equal("https://cdn.test/amber.m3u8", aniboom.Voices[0].Qualities[0].Url);

    var kodik = playback.Players.Single(item => item.Id == "kodik");
    Equal("1080p|720p", string.Join('|', kodik.Voices[0].Qualities.Select(item => item.Quality)));
    Equal("https://cdn.test/current-1080.m3u8", kodik.Voices[0].Qualities[0].Url);

    var cvh = playback.Players.Single(item => item.Id == "cvh");
    Equal("CVH", cvh.Name);
    Equal("1080p|720p", string.Join('|', cvh.Voices[0].Qualities.Select(item => item.Quality)));
    Equal("https://cdn.test/cvh-1080.m3u8", cvh.Voices[0].Qualities[0].Url);

    using var streamCache = new MemoryCache(new MemoryCacheOptions());
    var service = new PlaybackService(
        new ProviderRegistry([provider]),
        new StreamTicketService(streamCache));
    var response = await service.ResolveAsync(
        new PlaybackRequest("animego", "777", query, 1, 1, null, episode.Locator),
        "https://plugin.test",
        default);
    Equal(3, response.Players!.Count);
    Equal(true, response.StreamUrl.StartsWith("https://plugin.test/stream/", StringComparison.Ordinal));
    var direct = response.Players.Single(player => player.Id == "kodik");
    Equal("https://cdn.test/current-1080.m3u8", direct.Voices[0].Qualities[0].StreamUrl);
    Equal(true, response.Players
        .Where(player => player.Id != "kodik")
        .SelectMany(player => player.Voices)
        .SelectMany(voice => voice.Qualities)
        .All(quality => quality.StreamUrl.StartsWith(
            "https://plugin.test/stream/",
            StringComparison.Ordinal)));
}

static async Task KodikCurrentPlayerContract()
{
    const string iframe = """
        <script src="/assets/js/app.player_single.currenthash.js"></script>
        <script>
          var domain = "anilib.me";
          var d_sign = "ds";
          var pd = "kodikplayer.com";
          var pd_sign = "ps";
          var ref = "https://anilib.me/";
          var ref_sign = "rs";
          var vInfo = {};
          vInfo.type = 'seria';
          vInfo.hash = 'h';
          vInfo.id = 'i';
        </script>
        """;
    var encodedEndpoint = Convert.ToBase64String(Encoding.UTF8.GetBytes("/ftor"));
    var http = FakeHttp.Create(request => (request.Method.Method, request.RequestUri!.AbsolutePath) switch
    {
        ("GET", "/seria/current") => iframe,
        ("GET", "/assets/js/app.player_single.currenthash.js") => $"type:\"POST\",url:atob(\"{encodedEndpoint}\")",
        ("POST", "/ftor") => "{\"links\":{\"1080\":[{\"src\":\"https://cdn.test/current-master.m3u8\"}]}}",
        _ => throw new InvalidOperationException(request.RequestUri.ToString()),
    });

    var streams = await new KodikPlayerResolver(http).ResolveAsync(
        "https://kodikplayer.com/seria/current",
        "https://anilib.me/",
        default);

    Equal("https://cdn.test/current-master.m3u8", Single(streams).Url);
    Equal(1080, streams[0].Height);
}

static async Task KinoPubContract()
{
    const string item = """
        {"item":{"id":55,"title":"Test Series","seasons":[{"number":1,"episodes":[{"number":1,"audios":[{"index":1,"author":{"title":"Dub A"}},{"index":2,"author":{"title":"Dub B"}}],"files":[{"quality":"1080p","url":{"hls":"https://cdn.test/a1.m3u8"}}]}]}]}}
        """;
    var http = FakeHttp.Create(request => request.RequestUri!.AbsolutePath switch
    {
        "/v1/items/search" => """
            {"items":[{"id":55,"title":"Test Series","original_title":"Original","year":2025,"type":"serial","quality":1080,"posters":{"big":"https://img.test/poster.jpg"}}]}
            """,
        "/v1/items/55" => item,
        _ => throw new InvalidOperationException(request.RequestUri.ToString()),
    });
    using var cache = new MemoryCache(new MemoryCacheOptions());
    var provider = new KinoPubProvider(http, cache);
    var context = ProviderRequestContext.For(provider, new ProviderAccount("kinopub",
        new Dictionary<string, string> { ["accessToken"] = "private-access" }));
    var query = new MediaQuery("tv", "Test Series", "Original", null, 2025, null, null);

    var source = Single(await provider.SearchAsync(query, context, default));
    Equal("55", source.SourceId);
    var episodes = await provider.GetEpisodesAsync(new SourceSelection(source.SourceId, query), context, default);
    var episode = Single(episodes.Episodes);
    Equal(2, episode.Audios.Count);
    var playback = await provider.ResolveAsync(
        new PlaybackSelection(source.SourceId, query, 1, 1, "Dub B", episode.Audios[1].Locator),
        context,
        default);
    Equal("https://cdn.test/a2.m3u8", playback.Url);
    Equal("Dub B", playback.Voice);
    Equal(0, cache.Count);
}

static async Task KinoPubMentalistContract()
{
    var http = FakeHttp.Create(request =>
    {
        var q = request.RequestUri!.Query;
        if (request.RequestUri.AbsolutePath == "/v1/items/search")
        {
            if (q.Contains("%D0%9C%D0%B5%D0%BD%D1%82%D0%B0%D0%BB%D0%B8%D1%81%D1%82") || q.Contains("Менталист"))
            {
                return """
                    {"items":[{"id":686,"title":"Менталист / The Mentalist","original_title":"The Mentalist","year":2008,"type":"serial","kinopoisk":395620,"imdb":1196946,"quality":1080,"posters":{"big":"https://img.test/mentalist.jpg"}}]}
                    """;
            }
            if (q.Contains("The%20Mentalist") && q.Contains("field=title"))
            {
                return """{"items":[]}""";
            }
        }
        throw new InvalidOperationException(request.RequestUri.ToString());
    });

    var provider = new KinoPubProvider(http);
    var context = ProviderRequestContext.For(provider, new ProviderAccount("kinopub",
        new Dictionary<string, string> { ["accessToken"] = "test-token" }));

    // User navigates from Season 4 (year 2011) of The Mentalist:
    var query = new MediaQuery(
        Type: "tv",
        Title: "Менталист",
        OriginalTitle: "The Mentalist",
        ImdbId: "tt1196946",
        Year: 2011,
        TmdbId: 5920,
        KinopoiskId: 395620);

    var items = await provider.SearchAsync(query, context, default);
    Equal(1, items.Count);
    var source = Single(items);
    Equal("686", source.SourceId);
    Equal("The Mentalist", source.OriginalTitle);
    Equal(2008, source.Year);

    Equal(true, SearchResultRanker.IsRelevant(query, source));
    var ranked = SearchResultRanker.FilterAndRank(query, [source]);
    Equal(1, ranked.Count);
}

static async Task KinoWatchDeviceFlowContract()
{
    string? requestedHost = null;
    var http = FakeHttp.Create(request =>
    {
        requestedHost = request.RequestUri!.Host;
        return """
            {"code":"opaque-device-code","user_code":"ABCD","expires_in":600,"interval":5}
            """;
    });
    var service = new AccountConnectionService(new StubHttpClientFactory(http));

    var response = await service.StartKinoPubAsync(default);

    Equal("https://kino.watch/device", response.VerificationUri);
    Equal("api.srvkp.com", requestedHost);
}

static async Task KinoWatchTokenLifecycleContract()
{
    var requests = new List<Uri>();
    var http = FakeHttp.Create(request =>
    {
        requests.Add(request.RequestUri!);
        return request.RequestUri!.AbsolutePath switch
        {
            "/oauth2/device" => """
                {"access_token":"first-access","refresh_token":"first-refresh","expires_in":3600}
                """,
            "/oauth2/token" => """
                {"access_token":"second-access","refresh_token":"second-refresh","expires_in":7200}
                """,
            _ => throw new InvalidOperationException(request.RequestUri.ToString()),
        };
    });
    var service = new AccountConnectionService(new StubHttpClientFactory(http));

    var connected = await service.PollKinoPubAsync(new KinoPubDevicePollRequest("device-code"), default);
    var refreshed = await service.RefreshKinoPubAsync(new KinoPubRefreshRequest("first-refresh"), default);

    Equal("first-access", connected.Account.Values["accessToken"]);
    Equal("first-refresh", connected.Account.Values["refreshToken"]);
    Equal(true, long.TryParse(connected.Account.Values["expiresAt"], out _));
    Equal("second-access", refreshed.Account.Values["accessToken"]);
    Equal("second-refresh", refreshed.Account.Values["refreshToken"]);
    Equal(true, requests[1].Query.Contains("grant_type=refresh_token", StringComparison.Ordinal));
    Equal(true, requests[1].Query.Contains("refresh_token=first-refresh", StringComparison.Ordinal));
}

static async Task KinoWatchExpiredTokenContract()
{
    var http = FakeHttp.CreateResponse(request => new HttpResponseMessage(HttpStatusCode.Unauthorized)
    {
        Content = new StringContent("{}", Encoding.UTF8, "application/json"),
        RequestMessage = request,
    });
    var provider = new KinoPubProvider(http);
    var context = ProviderRequestContext.For(provider, new ProviderAccount(
        "kinopub",
        new Dictionary<string, string> { ["accessToken"] = "expired-access" }));

    try
    {
        await provider.SearchAsync(
            new MediaQuery("movie", "Хитрый Койот", "Coyote vs Acme", "tt1756855", null, 1204680, null),
            context,
            default);
        throw new InvalidOperationException("Expired KinoWatch authorization was silently accepted.");
    }
    catch (ProviderException exception)
    {
        Equal(true, exception.Message.Contains("Reconnect", StringComparison.Ordinal));
    }
}

static async Task AladinContract()
{
    var bearerSeen = false;
    string? seenBorth = null;
    string? seenFormBody = null;
    string? seenVorfProof = null;
    var http = FakeHttp.Create(request =>
    {
        if (request.RequestUri!.Host == "apbugall.org")
            bearerSeen |= request.Headers.Authorization?.Scheme == "Bearer"
                && request.Headers.Authorization.Parameter == "22c8122334d050de1bfc97bd08aa5e";
        if (request.RequestUri.AbsolutePath == "/bnsi/movies/7711")
        {
            seenBorth = request.Headers.TryGetValues("Borth", out var values) ? values.FirstOrDefault() : null;
            seenFormBody = request.Content?.ReadAsStringAsync().GetAwaiter().GetResult();
        }
        if (request.RequestUri.AbsolutePath == "/vorf")
        {
            var body = request.Content?.ReadAsStringAsync().GetAwaiter().GetResult() ?? string.Empty;
            using var doc = JsonDocument.Parse(body);
            seenVorfProof = doc.RootElement.GetProperty("proof").GetString();
        }
        return request.RequestUri.AbsolutePath switch
        {
            "/v2/movies/name/list" => """
                {"data":[{"name":"Test Movie","original_name":"Original","year":2025,"token":"movie-token","poster":"https://img.test/movie.jpg","category":{"slug":"movie"},"flags":{"uhd":true,"directors_cut":true},"translations":[{"id":66,"name":"Дубляж","quality":"1080p","uhd":true}]}]}
                """,
            "/v2/movies/token/movie-token" => """
                {"data":{"name":"Test Movie","token":"movie-token","category":{"slug":"movie"},"flags":{"uhd":true,"directors_cut":true},"translations":[{"id":66,"name":"Дубляж","quality":"1080p","uhd":true}]}}
                """,
            "/" => """
                <html><head><meta name="viewporti" content="abcdef123456"></head><body><script>
                var fileList = JSON.parse('{"active":{"id":1000},"all":{"theatrical":{"t66":{"0":{"id":7711}}},"directors":{"t66":{"0":{"id":7722}}}}}');
                </script></body></html>
                """,
            "/bnsi/movies/7711" => """
                {"hlsSource":[{"default":true,"quality":{"1080":"https://cdn.test/movie-1080.m3u8","2160":"https://cdn.test/movie-2160.m3u8"}}]}
                """,
            "/sarn" => """
                {"challenge":"chal-1","nonce":"nonce-1","uap":"uap-1"}
                """,
            "/vorf" => """
                {"ok":true,"token":"guard-edge-token"}
                """,
            _ => throw new InvalidOperationException(request.RequestUri.ToString()),
        };
    });
    using var cache = new MemoryCache(new MemoryCacheOptions());
    var provider = new AladinProvider(http, cache);
    var query = new MediaQuery("movie", "Test Movie", "Original", null, 2025, null, null);

    var source = Single(await provider.SearchAsync(query, default));
    Equal("aladin", source.Provider);
    Equal("2160p", source.Quality);
    Equal("movie", source.MediaType);

    var episodes = await provider.GetEpisodesAsync(new SourceSelection(source.SourceId, query), default);
    var movieEpisode = Single(episodes.Episodes);
    Equal(2, movieEpisode.Audios.Count);
    Equal("Режиссерская версия", movieEpisode.Audios[0].Name);
    Equal("Дубляж", movieEpisode.Audios[1].Name);

    var playback = await provider.ResolveAsync(
        new PlaybackSelection(source.SourceId, query, null, null, null, movieEpisode.Audios[1].Locator),
        default);
    Equal(true, bearerSeen);
    Equal(AladinBorth.Compute("abcdef123456"), seenBorth);
    Equal("token=22c8122334d050de1bfc97bd08aa5e&av1=true&autoplay=0&audio=66", seenFormBody);
    Equal(AladinBorth.ComputeSha256Hex("nonce-1||uap-1|||"), seenVorfProof);
    Equal("https://cdn.test/movie-2160.m3u8", playback.Url);
    Equal("2160p", playback.Quality);
    Equal("guard-edge-token", playback.Headers!["Accepts-Controls"]);
    Equal("https://scalp-as.stloadi.live", playback.Headers["Origin"]);
    Equal(2, playback.Variants!.Count);
    Equal("2160p", playback.Variants[0].Quality);
    Equal("1080p", playback.Variants[1].Quality);
}

static async Task AladinIdentifierFallbackContract()
{
    var calls = new List<Uri>();
    var http = FakeHttp.Create(request =>
    {
        calls.Add(request.RequestUri!);
        if (request.RequestUri!.Query.Contains("tmdb=30984", StringComparison.Ordinal))
            return "{\"data\":null}";
        if (request.RequestUri.Query.Contains("imdb=tt0434665", StringComparison.Ordinal))
        {
            return """
                {"data":{"name":"Блич","original_name":"BLEACH","year":2004,"token":"bleach-token","category":{"slug":"serial"}}}
                """;
        }
        throw new InvalidOperationException(request.RequestUri.ToString());
    });
    var provider = new AladinProvider(http);
    var query = new MediaQuery(
        "tv",
        "Блич",
        "BLEACH",
        null,
        2004,
        null,
        null,
        [
            new MediaIdentifier(MediaIdentifierTypes.Imdb, "tt0434665"),
            new MediaIdentifier(MediaIdentifierTypes.Tmdb, "30984"),
        ]);

    Equal("bleach-token", Single(await provider.SearchAsync(query, default)).SourceId);
    Equal(2, calls.Count);
    Equal("tmdb=30984", calls[0].Query.TrimStart('?'));
    Equal("imdb=tt0434665", calls[1].Query.TrimStart('?'));
}

static async Task AladinSeriesContract()
{
    var http = FakeHttp.Create(request => request.RequestUri!.AbsolutePath switch
    {
        "/v2/movies/token/serial-token" => """
            {"data":{"name":"Show","token":"serial-token","category":{"slug":"serial"},"seasons":[{"season":1,"episodes":[{"episode":2,"translations":[{"id":15,"name":"LostFilm","quality":"1080p"}]}]}]}}
            """,
        "/" => """
            <html><head><meta name="viewporti" content="seriesvp9876"></head><body><script>
            var fileList = JSON.parse('{"active":{"id":10},"all":{"1":{"2":{"t15":{"id":9902}}}}}');
            </script></body></html>
            """,
        "/bnsi/movies/9902" => """
            {"hlsSource":[{"default":true,"quality":{"720":"https://cdn.test/s1e2-720.m3u8","1080":"https://cdn.test/s1e2-1080.m3u8"}}]}
            """,
        "/sarn" => """
            {"challenge":"c","nonce":"n","uap":""}
            """,
        "/vorf" => """
            {"ok":true,"token":"tok-series"}
            """,
        _ => throw new InvalidOperationException(request.RequestUri.ToString()),
    });
    var provider = new AladinProvider(http);
    var query = new MediaQuery("tv", "Show", "Show", null, 2024, null, null);
    var episodes = await provider.GetEpisodesAsync(new SourceSelection("serial-token", query), default);
    var ep = Single(episodes.Episodes);
    Equal(1, ep.Season);
    Equal(2d, ep.Number);
    Equal("LostFilm", ep.Audios[0].Name);

    var playback = await provider.ResolveAsync(
        new PlaybackSelection("serial-token", query, 1, 2, "LostFilm", ep.Audios[0].Locator),
        default);
    Equal("https://cdn.test/s1e2-1080.m3u8", playback.Url);
    Equal("1080p", playback.Quality);
    Equal("tok-series", playback.Headers!["Accepts-Controls"]);
}

static Task MediaIdentifiersContract()
{
    var legacy = JsonSerializer.Deserialize<MediaQuery>(
        """{"type":"movie","title":"Movie","imdbId":"tt42","tmdbId":10,"kinopoiskId":20}""",
        new JsonSerializerOptions { PropertyNameCaseInsensitive = true })!;
    Equal("10", legacy.GetIdentifier(MediaIdentifierTypes.Tmdb));
    Equal("tt42", legacy.GetIdentifier(MediaIdentifierTypes.Imdb));
    Equal(20L, legacy.GetNumericIdentifier(MediaIdentifierTypes.Kinopoisk));

    var identifiers = JsonSerializer.Deserialize<MediaQuery>(
        """{"type":"movie","title":"Movie","identifiers":[{"type":"tmdb_id","value":"99"},{"type":"kp","value":"77"}]}""",
        new JsonSerializerOptions { PropertyNameCaseInsensitive = true })!;
    Equal("99", identifiers.GetIdentifier(MediaIdentifierTypes.Tmdb));
    Equal(77L, identifiers.GetNumericIdentifier(MediaIdentifierTypes.Kinopoisk));
    return Task.CompletedTask;
}

static async Task RezkaContract()
{
    var cookieSeen = true;
    var http = FakeHttp.Create(request =>
    {
        cookieSeen &= request.Headers.TryGetValues("Cookie", out var cookies) &&
            cookies.Contains("dle_user_id=1; dle_hash=private");
        if (request.Method == HttpMethod.Get)
        {
            return """
                <script>initCDNSeriesEvents(123, 7);</script>
                <ul data-favs="fav"><li data-translator_id="7">Dub</li></ul>
                <li data-season_id="1" data-episode_id="1">Pilot</li>
                """;
        }
        var body = request.Content!.ReadAsStringAsync().GetAwaiter().GetResult();
        if (body.Contains("action=get_episodes", StringComparison.Ordinal))
            return "{\"episodes\":\"<li data-season_id=\\\"1\\\" data-episode_id=\\\"1\\\">Pilot</li>\"}";
        if (body.Contains("action=get_stream", StringComparison.Ordinal))
            return "{\"url\":\"[720p]https://cdn.test/episode-720.m3u8,[1080p]https://cdn.test/episode-1080.m3u8\"}";
        throw new InvalidOperationException(body);
    });
    using var cache = new MemoryCache(new MemoryCacheOptions());
    var provider = new RezkaProvider(http, cache);
    var context = ProviderRequestContext.For(provider, new ProviderAccount("rezka",
        new Dictionary<string, string>
        {
            ["host"] = "https://rezka.ag",
            ["cookie"] = "dle_user_id=1; dle_hash=private",
        }));
    var query = new MediaQuery("tv", "Test Series", null, null, 2025, null, null);
    var selection = new SourceSelection("series/test.html", query);

    var episodes = await provider.GetEpisodesAsync(selection, context, default);
    var episode = Single(episodes.Episodes);
    Equal("Pilot", episode.Title);
    var playback = await provider.ResolveAsync(
        new PlaybackSelection(selection.SourceId, query, 1, 1, episode.Voice, episode.Locator),
        context,
        default);
    Equal(true, cookieSeen);
    Equal("https://cdn.test/episode-1080.m3u8", playback.Url);
    Equal("dle_user_id=1; dle_hash=private", playback.Headers!["Cookie"]);
    Equal(0, cache.Count);
}

static async Task FilmixContract()
{
    var http = FakeHttp.Create(request =>
    {
        Equal("http://filmixapp.cyou", request.RequestUri!.GetLeftPart(UriPartial.Authority));
        Equal("okhttp/4.12.0", request.Headers.UserAgent.ToString());
        return request.RequestUri.AbsolutePath switch
        {
            "/api/v2/search" => """
                [
                  {"id":"55","section":"0","title":"Тест","original_title":"Original","poster":"https://img.test/p.jpg","year":"2025"},
                  {"id":56,"section":7,"title":"Тест","original_title":"Original","poster":"https://img.test/s.jpg","year":2025}
                ]
                """,
            "/api/v2/post/55" => """
                {"player_links":{"movie":[{"link":"https://s.test/s/hash55/dir/movie_[,,1080,720,480,].mp4?vs4-origin","translation":"Дубляж"}],"playlist":[]}}
                """,
            "/api/v2/post/56" => """
                {"player_links":{"playlist":{"-1":{"Дубляж ":{"1":{"link":"https://s.test/s/hash56/dir/ep_%s.mp4","qualities":[720,480]}}}}}}
                """,
            _ => throw new InvalidOperationException(request.RequestUri.ToString()),
        };
    });
    http.DefaultRequestHeaders.UserAgent.ParseAdd(
        "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131 Safari/537.36");
    using var cache = new MemoryCache(new MemoryCacheOptions());
    var provider = new FilmixProvider(http, cache);
    var context = ProviderRequestContext.For(provider, new ProviderAccount("filmix",
        new Dictionary<string, string> { ["accessToken"] = "filmix-token" }));
    var query = new MediaQuery("movie", "Тест", "Original", null, 2025, null, null);

    var sources = await provider.SearchAsync(query, context, default);
    Equal(2, sources.Count);
    Equal("55", sources[0].SourceId);
    Equal("movie", sources[0].MediaType);
    Equal("Тест / Original", sources[0].Title);
    Equal(2025, sources[0].Year);
    Equal("56", sources[1].SourceId);
    Equal("tv", sources[1].MediaType);

    // Movie: one pseudo-episode, per-translation audios, single-bracket mp4 link expanded
    // to the best quality preserving extra query.
    var movie = await provider.GetEpisodesAsync(new SourceSelection("55", query), context, default);
    var movieEpisode = Single(movie.Episodes);
    Equal("Фильм", movieEpisode.Title);
    var playback = await provider.ResolveAsync(
        new PlaybackSelection("55", query, null, null, null, null),
        context,
        default);
    Equal("https://s.test/s/hash55/dir/movie_1080.mp4?vs4-origin", playback.Url);
    Equal("1080p", playback.Quality);
    Equal("Дубляж", playback.Voice);

    // Series: season/voice playlist parsed from the post payload (-1 season -> 1, trimmed voice).
    var series = await provider.GetEpisodesAsync(new SourceSelection("56", new MediaQuery("tv", "Тест", null, null, null, null, null)), context, default);
    var episode = Single(series.Episodes);
    Equal(1, episode.Season);
    Equal(1, episode.Number);
    Equal("Дубляж", episode.Audios[0].Name);
    var seriesPlayback = await provider.ResolveAsync(
        new PlaybackSelection("56", query, 1, 1, "Дубляж", episode.Audios[0].Locator),
        context,
        default);
    Equal("https://s.test/s/hash56/dir/ep_720.mp4", seriesPlayback.Url);
    Equal("720p", seriesPlayback.Quality);
}

static async Task FilmixDeviceFlowContract()
{
    var requestedAuthorities = new List<string>();
    var http = FakeHttp.Create(request =>
    {
        if (request.RequestUri!.AbsolutePath != "/api/v2/token_request")
            throw new InvalidOperationException(request.RequestUri.ToString());
        requestedAuthorities.Add(request.RequestUri.GetLeftPart(UriPartial.Authority));
        return """
            {"code":"filmix-device-code","user_code":"ABCD-EFGH"}
            """;
    });
    var accounts = new AccountConnectionService(new StubHttpClientFactory(http));

    var device = await accounts.StartFilmixAsync(default);
    Equal("filmix-device-code", device.Code);
    Equal("ABCD-EFGH", device.UserCode);
    Equal("https://filmix.my/consoles", device.VerificationUri);
    Equal("http://filmixapp.cyou", requestedAuthorities[0]);

    var customAccounts = new AccountConnectionService(
        new StubHttpClientFactory(http),
        new FilmixOptions("https://filmixapp.vip/"));
    await customAccounts.StartFilmixAsync(default);
    Equal("https://filmixapp.vip", requestedAuthorities[1]);

    var connected = await accounts.PollFilmixAsync(new KinoPubDevicePollRequest("filmix-device-code"), default);
    Equal("filmix", connected.Account.Provider);
    Equal("filmix-device-code", connected.Account.Values["accessToken"]);
}

static async Task AnimeONContract()
{
    var http = FakeHttp.Create(request => request.RequestUri!.AbsolutePath switch
    {
        "/api/anime/search" => """
            {"result":[{"id":"7","season":"1","imdbId":"tt1","titleUa":"Тайтл","releaseDate":"2024","image":{"preview":"p.jpg"}}]}
            """,
        "/api/player/7/translations" => """
            {"translations":[{"translation":{"id":3,"name":"Ashdi"},"player":[{"name":"Ashdi","id":9}]}]}
            """,
        "/api/player/7/episodes" => """
            {"episodes":[{"episode":"1","title":"1 серия","fileUrl":"https://cdn.test/e1.mp4"}]}
            """,
        _ => throw new InvalidOperationException(request.RequestUri.ToString()),
    });
    using var cache = new MemoryCache(new MemoryCacheOptions());
    var provider = new AnimeONProvider(http, cache);
    var query = new MediaQuery("tv", "Тайтл", null, null, 2024, null, null);

    var source = Single(await provider.SearchAsync(query, default));
    Equal("7:1", source.SourceId);
    Equal("Тайтл", source.Title);
    Equal("https://animeon.club/api/uploads/images/p.jpg", source.Poster);

    var episodes = await provider.GetEpisodesAsync(new SourceSelection(source.SourceId, query), default);
    var episode = Single(episodes.Episodes);
    Equal(1, episode.Number);
    Equal("Ashdi", episode.Audios[0].Name);

    var playback = await provider.ResolveAsync(
        new PlaybackSelection(source.SourceId, query, 1, 1, "Ashdi", episode.Audios[0].Locator), default);
    Equal("https://cdn.test/e1.mp4", playback.Url);
    Equal("auto", playback.Quality);
}

static async Task AnimeLibContract()
{
    var searchHeaders = (string?)null;
    var http = FakeHttp.Create(request =>
    {
        if (request.RequestUri!.AbsolutePath == "/api/anime")
        {
            searchHeaders = request.Headers.TryGetValues("site-id", out var siteId) ? string.Join(",", siteId) : null;
            if (request.Headers.TryGetValues("Origin", out var origin))
                searchHeaders += $"|{string.Join(",", origin)}";
        }
        return request.RequestUri.AbsolutePath switch
    {
        "/api/anime" => """
            {"data":[{"slug_url":"slug-x","rus_name":"Рус","eng_name":"Eng","releaseDate":"2024-05-01","cover":{"default":"https://img.test/c.jpg"}}]}
            """,
        "/api/episodes" => """
            {"data":[{"id":11,"name":"","number":"1","season":"1"}]}
            """,
        "/api/episodes/11" => """
            {"data":{"players":[{"player":"Animelib","team":{"name":"AniLib"},"video_domain":"main","video":{"quality":[{"href":"a/1080.mp4","quality":1080}]}}]}}
            """,
        "/api/constants" => """
            {"data":{"videoServers":[{"id":"main","url":"https://vs.test/"}]}}
            """,
        _ => throw new InvalidOperationException(request.RequestUri.ToString()),
    };
    });
    using var cache = new MemoryCache(new MemoryCacheOptions());
    var provider = new AnimeLibProvider(http, cache);
    Equal(true, provider.Descriptor.Adult);

    var source = Single(await provider.SearchAsync(new MediaQuery("tv", "Рус", "Eng", null, null, null, null), default));
    Equal("slug-x", source.SourceId);
    // The API 403s bare requests — the app headers ride along.
    Equal("5|https://anilib.me", searchHeaders);
    Equal("Рус / Eng", source.Title);
    Equal(2024, source.Year);

    var episodes = await provider.GetEpisodesAsync(new SourceSelection(source.SourceId, new MediaQuery("tv", "Рус", null, null, null, null, null)), default);
    var episode = Single(episodes.Episodes);
    Equal("AniLib", episode.Audios[0].Name);

    var playback = await provider.ResolveAsync(
        new PlaybackSelection(source.SourceId, new MediaQuery("tv", "Рус", null, null, null, null, null), 1, 1, "AniLib", episode.Audios[0].Locator),
        default);
    Equal("https://vs.test/a/1080.mp4", playback.Url);
    Equal("1080p", playback.Quality);
    Equal("AniLib", playback.Voice);
}

static async Task AnimevostContract()
{
    var http = FakeHttp.Create(request => (request.Method.Method, request.RequestUri!.AbsolutePath) switch
    {
        ("POST", "/index.php") => """
            <div class="shortstory">
              <a href="https://animevost.org/123-test-2-season.html">Тайтл 2nd Season</a>
              <strong>Год выхода: </strong>2020</p>
              <img src="/uploads/posts/1.jpg">
            </div>
            <div class="shortstory">
              <a href="https://animevost.org/124-other.html">Другой тайтл</a>
              <strong>Год выхода: </strong>2019</p>
            </div>
            """,
        ("GET", "/123-test-2-season.html") => """
            <html><script>var data = {"1 серия":"1001","2 серия":"1002",};</script></html>
            """,
        ("GET", "/frame5.php") => """
            <a download="invoice" href="https://s1.test/v/720.mp4">720p</a>
            <a download="invoice" href="https://s1.test/v/480.mp4">480p</a>
            """,
        _ => throw new InvalidOperationException(request.RequestUri.ToString()),
    });
    using var cache = new MemoryCache(new MemoryCacheOptions());
    var provider = new AnimevostProvider(http, cache);
    var query = new MediaQuery("tv", "Тайтл", null, null, null, null, null);

    var sources = await provider.SearchAsync(query, default);
    Equal(2, sources.Count);
    var source = sources[0];
    Equal("2|https://animevost.org/123-test-2-season.html", source.SourceId);
    Equal("Тайтл 2nd Season", source.Title);
    Equal(2020, source.Year);
    Equal("https://animevost.one/uploads/posts/1.jpg", source.Poster);

    var episodes = await provider.GetEpisodesAsync(new SourceSelection(source.SourceId, query), default);
    Equal(2, episodes.Episodes.Count);
    Equal(2, episodes.Episodes[1].Number);

    var playback = await provider.ResolveAsync(
        new PlaybackSelection(source.SourceId, query, 2, 1, null, episodes.Episodes[0].Audios.Count == 0
            ? episodes.Episodes[0].Locator
            : episodes.Episodes[0].Locator),
        default);
    Equal("https://s1.test/v/720.mp4", playback.Url);
    Equal("720p", playback.Quality);
}

static async Task LordFilmContract()
{
    var http = FakeHttp.Create(request => (request.Method.Method, request.RequestUri!.Host, request.RequestUri!.AbsolutePath) switch
    {
        ("POST", "gv.lordfilm5.pro", "/search-result/") => """
            <div class="th-item">
              <a class="th-in with-mask" href="https://gv.lordfilm5.pro/55-film.html"></a>
              <div class="th-title">Тестовый фильм</div>
              <div class="th-series">2025, фильм</div>
              <img src="https://img.test/lf.jpg">
            </div>
            """,
        ("GET", "gv.lordfilm5.pro", "/55-film.html") => """
            <iframe src="https://api.nextembed.ws/embed/movie/777"></iframe>
            """,
        ("GET", "api.nextembed.ws", "/embed/movie/777") => """
            <script> var player = { source: { hls: "https://cdn.interkh.com/m/master.m3u8", dasha: "https://cdn.interkh.com/m/master.mpd", title: "x" }, }; </script>
            """,
        _ => throw new InvalidOperationException(request.RequestUri.ToString()),
    });
    using var cache = new MemoryCache(new MemoryCacheOptions());
    var provider = new LordFilmProvider(http, cache);
    var query = new MediaQuery("movie", "Тестовый фильм", null, null, 2025, null, null);

    var source = Single(await provider.SearchAsync(query, default));
    Equal("https://gv.lordfilm5.pro/55-film.html", source.SourceId);
    Equal("Тестовый фильм", source.Title);
    Equal(2025, source.Year);

    var episodes = await provider.GetEpisodesAsync(new SourceSelection(source.SourceId, query), default);
    var episode = Single(episodes.Episodes);
    Equal("Фильм", episode.Title);

    var playback = await provider.ResolveAsync(
        new PlaybackSelection(source.SourceId, query, null, null, null, null), default);
    // DASH requiring the embed Referer cannot be routed by the HLS relay.
    Equal("https://cdn.interkh.com/m/master.m3u8", playback.Url);
    Equal("HLS", playback.Quality);
    Equal(playback.Url, Single(playback.Variants!).Url);
    Equal("https://api.nextembed.ws/", playback.Headers?["Referer"]);
}

static async Task VideoHubMovieContract()
{
    var calls = new List<Uri>();
    var http = FakeHttp.Create(request =>
    {
        var uri = request.RequestUri!;
        calls.Add(uri);
        return (uri.Host, uri.AbsolutePath) switch
        {
        ("api.alloha.tv", "/") => """
            {"data":{"id_kp":258687,"id_tmdb":157336,"id_imdb":"tt0816692"}}
            """,
        ("plapi.cdnvideohub.com", "/api/v1/player/sv/playlist") => """
            {"isSerial":false,"items":[{"season":0,"episode":0,"voiceStudio":"Дубляж","vkId":"movie-vk-id"}]}
            """,
        ("plapi.cdnvideohub.com", "/api/v1/player/sv/video/movie-vk-id") => """
            {"hlsUrl":"https://cdn.test/videohub/movie.m3u8"}
            """,
        _ => throw new InvalidOperationException(request.RequestUri.ToString()),
        };
    });
    using var cache = new MemoryCache(new MemoryCacheOptions());
    var resolver = new MediaResolverService(http, cache, "env-alloha-token");
    var provider = new VideoHubProvider(http, cache, resolver);
    var query = new MediaQuery("movie", "Интерстеллар", "Interstellar", "tt0816692", 2014, 157336, null);

    var source = Single(await provider.SearchAsync(query, default));
    Equal("258687", source.SourceId);
    Equal("movie", source.MediaType);
    Equal("api.alloha.tv", calls[0].Host);
    Equal("token=env-alloha-token&tmdb=157336", calls[0].Query.TrimStart('?'));
    Equal("plapi.cdnvideohub.com", calls[1].Host);
    Equal("pub=12&aggr=kp&id=258687", calls[1].Query.TrimStart('?'));

    var playback = await provider.ResolveAsync(
        new PlaybackSelection(source.SourceId, query, 1, 1, null, null),
        default);
    Equal("https://cdn.test/videohub/movie.m3u8", playback.Url);
    Equal("Дубляж", playback.Voice);
}

static async Task VideoHubIdentifierContract()
{
    var calls = new List<Uri>();
    var http = FakeHttp.Create(request =>
    {
        calls.Add(request.RequestUri!);
        if (request.RequestUri!.Host != "plapi.cdnvideohub.com")
            throw new InvalidOperationException("VideoHUB must not resolve an already supplied Kinopoisk id.");
        return "{\"isSerial\":false,\"items\":[{\"vkId\":\"movie-vk-id\"}]}";
    });
    using var cache = new MemoryCache(new MemoryCacheOptions());
    var resolver = new MediaResolverService(http, cache, "env-token");
    var provider = new VideoHubProvider(http, cache, resolver);
    var query = new MediaQuery(
        "movie",
        "Интерстеллар",
        "Interstellar",
        null,
        2014,
        null,
        null,
        [new MediaIdentifier(MediaIdentifierTypes.Kinopoisk, "258687")]);

    Equal("258687", Single(await provider.SearchAsync(query, default)).SourceId);
    Equal(1, calls.Count);
    Equal("pub=12&aggr=kp&id=258687", calls[0].Query.TrimStart('?'));
}

static async Task VideoHubImdbFallbackContract()
{
    var calls = new List<Uri>();
    var http = FakeHttp.Create(request =>
    {
        var uri = request.RequestUri!;
        calls.Add(uri);
        if (uri.Host == "api.alloha.tv" && uri.Query.Contains("tmdb=157336", StringComparison.Ordinal))
            return "{\"data\":null}";
        if (uri.Host == "api.alloha.tv" && uri.Query.Contains("imdb=tt0816692", StringComparison.Ordinal))
            return "{\"data\":{\"id_kp\":\"258687\"}}";
        if (uri.Host == "plapi.cdnvideohub.com" && uri.AbsolutePath == "/api/v1/player/sv/playlist")
            return "{\"isSerial\":false,\"items\":[{\"vkId\":\"movie-vk-id\"}]}";
        throw new InvalidOperationException(uri.ToString());
    });
    using var cache = new MemoryCache(new MemoryCacheOptions());
    var resolver = new MediaResolverService(http, cache, "env-token");
    var provider = new VideoHubProvider(http, cache, resolver);
    var query = new MediaQuery("movie", "Интерстеллар", "Interstellar", "tt0816692", 2014, 157336, null);

    var source = Single(await provider.SearchAsync(query, default));

    Equal("258687", source.SourceId);
    Equal("tmdb=157336", calls[0].Query.Split('&')[1]);
    Equal("imdb=tt0816692", calls[1].Query.Split('&')[1]);
    Equal("pub=12&aggr=kp&id=258687", calls[2].Query.TrimStart('?'));
}

static async Task VideoHubAllohaFailureContract()
{
    var http = FakeHttp.Create(_ => throw new HttpRequestException("Alloha unavailable"));
    using var cache = new MemoryCache(new MemoryCacheOptions());
    var resolver = new MediaResolverService(http, cache, "env-token");
    var provider = new VideoHubProvider(http, cache, resolver);

    var sources = await provider.SearchAsync(
        new MediaQuery("movie", "Интерстеллар", "Interstellar", "tt0816692", 2014, 157336, null),
        default);

    Equal(0, sources.Count);
}

static async Task VeoVeoIdentifierContract()
{
    Uri? call = null;
    var http = FakeHttp.Create(request =>
    {
        call = request.RequestUri;
        return "<script>window.MOVIE_ID = 4242;</script>";
    });
    var provider = new VeoVeoProvider(http);
    var query = new MediaQuery(
        "movie",
        "Интерстеллар",
        "Interstellar",
        null,
        2014,
        null,
        null,
        [new MediaIdentifier(MediaIdentifierTypes.Imdb, "tt0816692")]);

    Equal("4242", Single(await provider.SearchAsync(query, default)).SourceId);
    Equal("imdb=tt0816692", call!.Query.TrimStart('?'));
}

static async Task CollapsTitleSearch()
{
    using var http = FakeHttp.Create(request =>
    {
        Equal("api.bhcesh.me", request.RequestUri!.Host);
        Equal(true, Regex.IsMatch(request.RequestUri.Query, @"\btoken=[^&]+"));
        Contains("name=Moon", request.RequestUri.Query);
        return """{"results":[{"id":123,"name":"Moon","year":2009}]}""";
    });
    var source = Single(await new CollapsProvider(http).SearchAsync(
        new MediaQuery("movie", "Moon", null, null, 2009, null, null), default));
    Equal("movie:123", source.SourceId);
    Equal("", source.Quality);
}

static async Task CollapsContract()
{
    var http = FakeHttp.Create(request => request.RequestUri!.AbsolutePath switch
    {
        "/s1e1.m3u8" or "/movie.m3u8" => "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=2000000,RESOLUTION=1280x720\n720.m3u8",
        "/embed/imdb/tt0944947" => """
            <script>
            makePlayer({
              seasons: [{"season":1,"episodes":[{"episode":"1","hls":"https://cdn.test/s1e1.m3u8?a=1\u0026b=2","audio":{"names":["LostFilm","HDRezka"]}}]}],
            });
            </script>
            """,
        "/embed/kp/258687" => """
            <script>
            makePlayer({
              hls: "https://cdn.test/movie.m3u8",
              audio: {"names":["Дубляж"]}
            });
            </script>
            """,
        _ => throw new InvalidOperationException(request.RequestUri.ToString()),
    });
    using var cache = new MemoryCache(new MemoryCacheOptions());
    var provider = new CollapsProvider(http, cache);

    var tvQuery = new MediaQuery("tv", "Игра Престолов", "Game of Thrones", "tt0944947", 2011, 1399, null);
    var tvSource = Single(await provider.SearchAsync(tvQuery, default));
    Equal("imdb:tt0944947", tvSource.SourceId);
    Equal("tv", tvSource.MediaType);

    var episodes = await provider.GetEpisodesAsync(new SourceSelection(tvSource.SourceId, tvQuery), default);
    var ep = Single(episodes.Episodes);
    Equal(1, ep.Season);
    Equal(1d, ep.Number);
    Equal("LostFilm, HDRezka", ep.Voice);

    var playback = await provider.ResolveAsync(new PlaybackSelection(tvSource.SourceId, tvQuery, 1, 1, null, ep.Locator), default);
    Equal("https://cdn.test/s1e1.m3u8?a=1&b=2", playback.Url);
    Equal(true, playback.Headers is null || !playback.Headers.ContainsKey("Origin"));
    Equal("720p", playback.Quality);

    var movieQuery = new MediaQuery("movie", "Интерстеллар", "Interstellar", null, 2014, null, 258687);
    var movieSource = Single(await provider.SearchAsync(movieQuery, default));
    Equal("kp:258687", movieSource.SourceId);
    Equal("movie", movieSource.MediaType);
    var moviePlayback = await provider.ResolveAsync(new PlaybackSelection(movieSource.SourceId, movieQuery, null, null, null, null), default);
    Equal("https://cdn.test/movie.m3u8", moviePlayback.Url);
    Equal("Дубляж", moviePlayback.Voice);
}

static async Task HdvbContract()
{
    var http = FakeHttp.Create(request =>
    {
        var uri = request.RequestUri!;
        if (uri.Host == "apivb.com")
            return """
                [{"title_ru":"Игра престолов","title_en":"Game of Thrones","year":2011,"kinopoisk_id":464963,"translator":"LostFilm","type":"serial","iframe_url":"https://old.example/serial/abc/iframe","serial_episodes":[{"season_number":1,"episodes":[1]}]}]
                """;
        if (uri.Host == "vid1733431681.entouaedon.com" && uri.AbsolutePath == "/serial/abc/iframe")
            return """
                <script>{"file":"\/playlist\/root.txt","key":"csrf-123","href":"cdn.test"}</script>
                """;
        if (uri.Host == "vid11.cdn.test" && uri.AbsolutePath == "/playlist/root.txt")
            return """
                [{"id":"1","folder":[{"episode":"1","folder":[{"title":"LostFilm","file":"/playlist/ep1.txt"}]}]}]
                """;
        if (uri.Host == "vid11.cdn.test" && uri.AbsolutePath == "/playlist/ep1.txt")
            return "https://stream.cdn.test/s1e1/index.m3u8";
        if (uri.Host == "stream.cdn.test")
            return """
                #EXTM3U
                #EXT-X-STREAM-INF:BANDWIDTH=500000,RESOLUTION=640x358
                low.m3u8
                #EXT-X-STREAM-INF:RESOLUTION=1280x720,BANDWIDTH=2000000
                /video/high.m3u8?t=1
                """;
        throw new InvalidOperationException(uri.ToString());
    });
    using var cache = new MemoryCache(new MemoryCacheOptions());
    var provider = new HdvbProvider(http, cache);
    var query = new MediaQuery("tv", "Игра престолов", "Game of Thrones", "tt0944947", 2011, 1399, 464963);

    var source = Single(await provider.SearchAsync(query, default));
    Equal("464963", source.SourceId);
    Equal("tv", source.MediaType);

    var episodes = await provider.GetEpisodesAsync(new SourceSelection("464963", query), default);
    var ep = Single(episodes.Episodes);
    Equal(1, ep.Season);
    Equal(1d, ep.Number);
    Equal("LostFilm", ep.Voice);

    var playback = await provider.ResolveAsync(new PlaybackSelection("464963", query, 1, 1, "LostFilm", ep.Locator), default);
    Equal("https://stream.cdn.test/s1e1/index.m3u8", playback.Url);
    Equal("720p", playback.Quality);
    Equal("720p,358p", string.Join(',', playback.Variants!.Select(v => v.Quality)));
    Equal("https://stream.cdn.test/video/high.m3u8?t=1", playback.Variants![0].Url);
    Equal("https://stream.cdn.test/s1e1/low.m3u8", playback.Variants[1].Url);
}

static async Task VkMovieContract()
{
    var http = FakeHttp.Create(request =>
    {
        var uri = request.RequestUri!;
        if (uri.Host == "login.vk.com")
            return """{"data":{"access_token":"anon-vk-token","expires":4102444800}}""";
        if (uri.Host == "api.vkvideo.ru")
            return """
                {"response":{"catalog_videos":[
                  {"video":{"id":10,"owner_id":-22,"title":"Интерстеллар 2014 трейлер","duration":120,"files":{"mp4_1080":"https://vk.test/trailer.mp4"}}},
                  {"video":{"id":20,"owner_id":-22,"title":"Интерстеллар (2014) 4K","duration":10140,"files":{"mp4_2160":"https://vk.test/2160.mp4","mp4_1080":"https://vk.test/1080.mp4"}}}
                ]}}
                """;
        throw new InvalidOperationException(uri.ToString());
    });
    using var cache = new MemoryCache(new MemoryCacheOptions());
    var provider = new VkMovieProvider(http, cache);
    var query = new MediaQuery("movie", "Интерстеллар", "Interstellar", null, 2014, null, null);

    var source = Single(await provider.SearchAsync(query, default));
    Equal("-22_20", source.SourceId);
    Equal("2160p", source.Quality);

    var playback = await provider.ResolveAsync(new PlaybackSelection("-22_20", query, null, null, null, null), default);
    Equal("https://vk.test/2160.mp4", playback.Url);
    Equal("2160p", playback.Quality);
    Equal(2, playback.Variants!.Count);
}

static async Task RedheadsoundContract()
{
    var http = FakeHttp.Create(request =>
    {
        var uri = request.RequestUri!;
        if (uri.Host == "redheadsound3.top" && uri.AbsolutePath == "/index.php")
            return """<a href="https://redheadsound3.top/777-dune-2026.html">Дюна (2026)</a>""";
        if (uri.Host == "redheadsound3.top" && uri.AbsolutePath == "/777-dune-2026.html")
            return """<iframe src="https://ladoni.pro/lat/9001"></iframe>""";
        if (uri.Host == "ladoni.pro" && uri.AbsolutePath == "/lat/9001")
            return """<script>window.playerData = {"config":{"video":"https://cdn.ladoni.test/dune.m3u8"},"voices":{"1":"Red Head Sound"}};</script>""";
        throw new InvalidOperationException(uri.ToString());
    });
    using var cache = new MemoryCache(new MemoryCacheOptions());
    var provider = new RedheadsoundProvider(http, cache);
    var query = new MediaQuery("movie", "Дюна", "Dune", null, 2026, null, null);

    var source = Single(await provider.SearchAsync(query, default));
    Equal("Дюна (2026)", source.Title);
    Equal(2026, source.Year);

    var episodes = await provider.GetEpisodesAsync(new SourceSelection(source.SourceId, query), default);
    var ep = Single(episodes.Episodes);
    Equal("Red Head Sound", ep.Voice);

    var playback = await provider.ResolveAsync(new PlaybackSelection(source.SourceId, query, 1, 1, null, ep.Locator), default);
    Equal("https://cdn.ladoni.test/dune.m3u8", playback.Url);
}

static async Task EneyidaContract()
{
    var http = FakeHttp.Create(request =>
    {
        var uri = request.RequestUri!;
        if (uri.Host == "eneyida.tv" && uri.AbsolutePath == "/index.php")
            return """
                <article class="short">
                  <a href="https://eneyida.tv/101-game-of-thrones.html" id="short_title">Гра престолів</a>
                  <div class="short_subtitle"><a href="https://eneyida.tv/xfsearch/year/2011/">2011</a> &bull; Game of Thrones</div>
                  <img data-src="/uploads/got.jpg" />
                </article>
                """;
        if (uri.Host == "eneyida.tv" && uri.AbsolutePath == "/101-game-of-thrones.html")
            return """<iframe width="100%" height="400" src="https://ashdi.vip/serial/500"></iframe>""";
        if (uri.Host == "ashdi.vip" && uri.AbsolutePath == "/serial/500")
            return """
                <script>new Playerjs({id:"player", file:'[{"title":"Озвучка UA","folder":[{"title":"Сезон 1","folder":[{"title":"Серія 1","file":"https://cdn.ashdi.test/s1e1/index.m3u8"}]}]}]',});</script>
                """;
        throw new InvalidOperationException(uri.ToString());
    });
    using var cache = new MemoryCache(new MemoryCacheOptions());
    var provider = new EneyidaProvider(http, cache);
    var query = new MediaQuery("tv", "Игра престолов", "Game of Thrones", "tt0944947", 2011, 1399, null);

    var source = Single(await provider.SearchAsync(query, default));
    Equal("101-game-of-thrones.html", source.SourceId);
    Equal(2011, source.Year);

    var episodes = await provider.GetEpisodesAsync(new SourceSelection(source.SourceId, query), default);
    var ep = Single(episodes.Episodes);
    Equal(1, ep.Season);
    Equal(1d, ep.Number);
    Equal("Озвучка UA", ep.Voice);

    var playback = await provider.ResolveAsync(new PlaybackSelection(source.SourceId, query, 1, 1, null, ep.Locator), default);
    Equal("https://cdn.ashdi.test/s1e1/index.m3u8", playback.Url);
}

static async Task GencitContract()
{
    var http = FakeHttp.CreateResponse(request =>
    {
        var uri = request.RequestUri!;
        if (uri.Host == "malsed.site" && uri.AbsolutePath == "/api/tt0944947")
            return new HttpResponseMessage(HttpStatusCode.NotFound);
        if (uri.Host == "malsed.site" && uri.AbsolutePath == "/api/tt944947")
            return new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent("""{"playlist_id":2,"max_quality":1080,"title":"Игра престолов","title_original":"Game of Thrones","year":2011}""", Encoding.UTF8, "application/json"),
            };
        if (uri.Host == "ylitron.pro" && uri.AbsolutePath == "/lat/2")
            return new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent("""<script>window.playerData = {"config":{"video":"https://cdn.gencit.test/fallback.m3u8"},"voices":{"6":"LostFilm"},"playlist":{"current":{"startSeason":1},"serial":{"list":[[{"num":1,"voices":[{"voice_id":6,"video_id":555}]}]]}}};</script>""", Encoding.UTF8, "text/html"),
            };
        if (uri.Host == "ylitron.pro" && uri.AbsolutePath == "/videos.php")
            return new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent("""{"video":"https://cdn.gencit.test/s1e1.m3u8"}""", Encoding.UTF8, "application/json"),
            };
        throw new InvalidOperationException(uri.ToString());
    });
    using var cache = new MemoryCache(new MemoryCacheOptions());
    var provider = new GencitProvider(http, cache);
    var query = new MediaQuery("tv", "Игра Престолов", "Game of Thrones", "tt0944947", 2011, 1399, null);

    var source = Single(await provider.SearchAsync(query, default));
    Equal("2", source.SourceId);
    Equal("tv", source.MediaType);

    var episodes = await provider.GetEpisodesAsync(new SourceSelection("2", query), default);
    var ep = Single(episodes.Episodes);
    Equal(1, ep.Season);
    Equal(1d, ep.Number);
    Equal("LostFilm", ep.Voice);

    var playback = await provider.ResolveAsync(new PlaybackSelection("2", query, 1, 1, "LostFilm", ep.Locator), default);
    Equal("https://cdn.gencit.test/s1e1.m3u8", playback.Url);
}

static async Task LiftContract()
{
    var http = FakeHttp.Create(request =>
    {
        if (request.RequestUri!.Host == "cdn.lift.test")
            return "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1000000,RESOLUTION=640x360\n360.m3u8";
        Equal("api.zenithjs.ws", request.RequestUri!.Host);
        return """
            <script>
            makePlayer({
              seasons: [{"season":1,"episodes":[{"episode":"1","hls":"https://cdn.lift.test/s1e1.m3u8","audio":{"names":["Дубляж"]}}]}],
            });
            </script>
            """;
    });
    using var cache = new MemoryCache(new MemoryCacheOptions());
    var provider = new LiftProvider(http, cache);
    var query = new MediaQuery("tv", "Игра Престолов", "Game of Thrones", "tt0944947", 2011, 1399, null);

    var source = Single(await provider.SearchAsync(query, default));
    Equal("imdb:tt0944947", source.SourceId);

    var episodes = await provider.GetEpisodesAsync(new SourceSelection(source.SourceId, query), default);
    var ep = Single(episodes.Episodes);
    Equal("Дубляж", ep.Voice);

    var playback = await provider.ResolveAsync(new PlaybackSelection(source.SourceId, query, 1, 1, null, ep.Locator), default);
    Equal("https://cdn.lift.test/s1e1.m3u8", playback.Url);
    Equal("360p", playback.Quality);
}

static async Task AniMediaContract()
{
    var http = FakeHttp.Create(request =>
    {
        var uri = request.RequestUri!;
        if (uri.Host == "amd.online" && uri.AbsolutePath == "/index.php")
            return """
                <article></article>
                <div class="grid-item d-flex fd-column">
                  <img src="/uploads/bleach.jpg" />
                  <a href="https://amd.online/anime/bleach.html" class="poster__link"><h3 class="poster__title line-clamp">Блич</h3></a>
                </div>
                """;
        if (uri.Host == "amd.online" && uri.AbsolutePath == "/anime/bleach.html")
            return """
                <div class="pmovie__main-info ws-nowrap">Season 2</div>
                <div data-vid="1" data-vlnk="https://vod.amd.test/vod/123"></div>
                """;
        if (uri.Host == "vod.amd.test" && uri.AbsolutePath == "/vod/123")
            return """<script>new Playerjs({file:"https://cdn.amd.test/s2e1.m3u8"});</script>""";
        throw new InvalidOperationException(uri.ToString());
    });
    using var cache = new MemoryCache(new MemoryCacheOptions());
    var provider = new AniMediaProvider(http, cache);
    var query = new MediaQuery("tv", "Блич", "Bleach", null, 2004, null, null);

    var source = Single(await provider.SearchAsync(query, default));
    Equal("anime/bleach.html", source.SourceId);

    var episodes = await provider.GetEpisodesAsync(new SourceSelection(source.SourceId, query), default);
    var ep = Single(episodes.Episodes);
    Equal(2, ep.Season);
    Equal(1d, ep.Number);

    var playback = await provider.ResolveAsync(new PlaybackSelection(source.SourceId, query, 2, 1, null, ep.Locator), default);
    Equal("https://cdn.amd.test/s2e1.m3u8", playback.Url);
}

static async Task RuDubContract()
{
    var http = FakeHttp.Create(request =>
    {
        var uri = request.RequestUri!;
        if (uri.Host == "play26.ru-dub.xyz" && uri.AbsolutePath == "/catalogue.html")
            return """<a href="https://play26.ru-dub.xyz/game-of-thrones/">Игра престолов<span>8</span></a>""";
        if (uri.Host == "play26.ru-dub.xyz" && uri.AbsolutePath == "/game-of-thrones/")
            return """<a href="https://play26.ru-dub.xyz/video/901"><span class="poster__meta">1 сезон, 1 серия</span></a>""";
        if (uri.Host == "play26.ru-dub.xyz" && uri.AbsolutePath == "/video/901")
            return """<iframe src="https://player.ladonyvesna2005.info/index.php?v=/s6/abc1234567"></iframe>""";
        if (uri.Host == "player.ladonyvesna2005.info" && uri.AbsolutePath == "/index.php")
            return """{"episodes":[{"link":"/s6/abc1234567","label":"1 серия"}]}""";
        if (uri.Host == "player.ladonyvesna2005.info" && uri.AbsolutePath == "/vid.php")
            return "https://cdn.rudub.test/s1e1/master.m3u8";
        throw new InvalidOperationException(uri.ToString());
    });
    using var cache = new MemoryCache(new MemoryCacheOptions());
    var provider = new RuDubProvider(http, cache);
    var query = new MediaQuery("tv", "Игра престолов", "Game of Thrones", "tt0944947", 2011, 1399, null);

    var source = Single(await provider.SearchAsync(query, default));
    Equal("game-of-thrones", source.SourceId);

    var episodes = await provider.GetEpisodesAsync(new SourceSelection(source.SourceId, query), default);
    var ep = Single(episodes.Episodes);
    Equal(1, ep.Season);
    Equal(1d, ep.Number);

    var playback = await provider.ResolveAsync(new PlaybackSelection(source.SourceId, query, 1, 1, null, ep.Locator), default);
    Equal("https://cdn.rudub.test/s1e1/master.m3u8", playback.Url);
}

static async Task NinePesoContract()
{
    var http = FakeHttp.Create(request =>
    {
        var uri = request.RequestUri!;
        if (uri.Host == "231126.tartugi.name" && uri.AbsolutePath == "/CDN/ChangeCDN.php")
            return """<iframe src="https://videobalanser.cc/embed/got123"></iframe>""";
        if (uri.Host == "videobalanser.cc" && uri.AbsolutePath == "/embed/got123")
            return """<script>var tvSeriesId=777;</script>""";
        if (uri.Host == "videobalanser.cc" && uri.AbsolutePath == "/api/tv-series/777/")
            return """{"id":777,"ru_title":"Игра престолов","orig_title":"Game of Thrones","released":"2011-04-17","seasons":[{"season_number":1,"episodes":[{"episode_number":1,"media":[{"id":9991,"translation":"LostFilm 1080p"}]}]}]}""";
        throw new InvalidOperationException(uri.ToString());
    });
    using var cache = new MemoryCache(new MemoryCacheOptions());
    var provider = new NinePesoProvider(http, cache);
    var query = new MediaQuery("tv", "Игра престолов", "Game of Thrones", "tt0944947", 2011, 1399, null);

    var source = Single(await provider.SearchAsync(query, default));
    Equal("tv:777", source.SourceId);

    var episodes = await provider.GetEpisodesAsync(new SourceSelection(source.SourceId, query), default);
    var ep = Single(episodes.Episodes);
    Equal(1, ep.Season);
    Equal(1d, ep.Number);
    Equal("LostFilm", ep.Voice);

    var playback = await provider.ResolveAsync(new PlaybackSelection(source.SourceId, query, 1, 1, null, ep.Locator), default);
    Equal("https://videobalanser.cc/api/stream/9991/hls.m3u8", playback.Url);
}

static async Task RutubeMovieContract()
{
    var http = FakeHttp.Create(request => request.RequestUri!.AbsolutePath switch
    {
        "/api/search/video/" => """
            {"results":[
              {"id":"17465fc541700b94ebd5648423675100","title":"Интерстеллар | Interstellar (2014, 4K)","duration":10144,"thumbnail_url":"https://img.test/interstellar.jpg","category":{"id":4}},
              {"id":"11111111111111111111111111111111","title":"Интерстеллар 2014 трейлер","duration":180,"category":{"id":4}},
              {"id":"22222222222222222222222222222222","title":"Интерстеллар 2014 сериал 1 серия","duration":3600,"category":{"id":4}},
              {"id":"33333333333333333333333333333333","title":"Другой фильм (2014)","duration":7200,"category":{"id":4}},
              {"id":"66666666666666666666666666666666","title":"Интерстеллар (2001)","duration":7200,"category":{"id":4}}
            ]}
            """,
        "/api/play/options/17465fc541700b94ebd5648423675100/" => """
            {"video_balancer":{"m3u8":"https://cdn.rutube.test/interstellar/master.m3u8"}}
            """,
        _ => throw new InvalidOperationException(request.RequestUri.ToString()),
    });
    var provider = new RutubeMovieProvider(http);
    var query = new MediaQuery("movie", "Интерстеллар", "Interstellar", null, 2014, null, null);

    var source = Single(await provider.SearchAsync(query, default));
    Equal("17465fc541700b94ebd5648423675100", source.SourceId);
    Equal("Интерстеллар | Interstellar (2014, 4K)", source.Title);
    Equal(2014, source.Year);
    Equal("movie", source.MediaType);
    Equal("", source.Quality);

    var playback = await provider.ResolveAsync(
        new PlaybackSelection(source.SourceId, query, 1, 1, null, null),
        default);
    Equal("https://cdn.rutube.test/interstellar/master.m3u8", playback.Url);
    Equal("https://rutube.ru/", playback.Headers?["Referer"]);
}

static async Task RutubeRelaxedMovieContract()
{
    var http = FakeHttp.Create(_ => """
        {"results":[
          {"id":"44444444444444444444444444444444","title":"Интерстеллар — премьера в 4K","duration":10144,"category":{"id":7}}
        ]}
        """);
    var provider = new RutubeMovieProvider(http);
    var query = new MediaQuery("film", "Интерстеллар", "Interstellar", null, null, null, null);

    var source = Single(await provider.SearchAsync(query, default));
    Equal("44444444444444444444444444444444", source.SourceId);
    Equal(null, source.Year);
}

static async Task RutubeOriginalTitleFallbackContract()
{
    var http = FakeHttp.Create(request =>
        request.RequestUri!.Query.Contains("Interstellar", StringComparison.Ordinal)
            ? """
              {"results":[
                {"id":"55555555555555555555555555555555","title":"Interstellar","duration":10144}
              ]}
              """
            : """{"results":[]}""");
    var provider = new RutubeMovieProvider(http);
    var query = new MediaQuery("movie", "Локализованное имя", "Interstellar", null, 2014, null, null);

    var source = Single(await provider.SearchAsync(query, default));
    Equal("55555555555555555555555555555555", source.SourceId);
    Equal("Interstellar", source.Title);
}

static async Task RutubeRejectsIncidentalMentionContract()
{
    var http = FakeHttp.Create(_ => """
        {"results":[
          {"id":"5b37e5e9207b94d3b94d5d6b0e0125f8","title":"Миньоны, Супергёрл, Фонари, Человек-Паук: Новый день, Хитрый Койот | Подкаст Me and the Boys #0.5","duration":10569}
        ]}
        """);
    var provider = new RutubeMovieProvider(http);
    var query = new MediaQuery(
        "movie",
        "Хитрый Койот",
        "Coyote vs Acme",
        "tt1756855",
        null,
        1204680,
        null);

    var sources = await provider.SearchAsync(query, default);

    Equal(0, sources.Count);
}

static async Task AniDubContract()
{
    var bodies = new Queue<string>(new[]
    {
        // 1st master: bad node (hard-banned) — must be skipped.
        "https://cdn1.anivids.link/hls/s1/fhd.mp4/index.m3u8\n",
        // 2nd master: dead node (probe fails) — must be marked and skipped.
        "https://cdn2.anivids.link/hls/s1/fhd.mp4/index.m3u8\n",
        // 3rd master: live node (probe returns the manifest).
        "https://cdn3.anivids.link/hls/s1/fhd.mp4/index.m3u8\n",
    });
    var requests = new List<string>();
    var http = FakeHttp.Create(request =>
    {
        requests.Add(request.RequestUri!.AbsoluteUri);
        var path = request.RequestUri.AbsolutePath;
        if (path == "/index.php")
        {
            return request.Method.Method == "POST"
                ? """
                <a class="th-in" href="https://online.anidub.com/200-title-tv-2.html"><div class="th-title">Тайтл ТВ-2</div></a>
                """
                : throw new InvalidOperationException(request.RequestUri.ToString());
        }
        if (path == "/200-title-tv-2.html")
            return """
                <iframe src="https://player.ladonyvesna2005.info/index.php?v=/s2/abcdef0123"></iframe>
                """;
        if (path == "/index.php" || (path.Contains("vid.php") && bodies.Count > 0))
            return bodies.Count > 0 ? bodies.Dequeue() : string.Empty;
        if (request.RequestUri.Host.Contains("cdn2.anivids.link"))
            return "403"; // dead node probe: not a manifest
        if (request.RequestUri.Host.Contains("cdn3.anivids.link"))
            return "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nchunk.m3u8";
        if (path == "/shell.php")
            return """
                <html><head><meta property="og:title" content="[AniDub]_Title_[01]_[720p_x264]"/></head>
                <body><script>player.src([{src: "/v/aa/11.mp4", type: "video/mp4"}]);</script></body></html>
                """;
        if (path == "/v/aa/11.mp4")
            return "binary"; // ranged request; FakeHttp keeps the request URI (no redirect)
        throw new InvalidOperationException(request.RequestUri.ToString());
    });
    using var cache = new MemoryCache(new MemoryCacheOptions());
    var provider = new AniDubProvider(http, cache);
    var query = new MediaQuery("tv", "Тайтл", null, null, null, null, null);

    var source = Single(await provider.SearchAsync(query, default));
    Equal("2|https://online.anidub.com/200-title-tv-2.html", source.SourceId);

    var episodes = await provider.GetEpisodesAsync(new SourceSelection(source.SourceId, query), default);
    var episode = Single(episodes.Episodes);
    Equal(2, episode.Season);

    // Player path: cdn1 hard-banned, cdn2 probed dead, cdn3 alive → rotation observed.
    var playback = await provider.ResolveAsync(
        new PlaybackSelection(source.SourceId, query, 2, 1, "AniDUB", episode.Audios[0].Locator), default);
    Equal("https://cdn3.anivids.link/hls/s1/fhd.mp4/index.m3u8", playback.Url);
    Equal("1080p", playback.Quality);
    Contains("cdn2.anivids.link", string.Join("\n", requests)); // dead node probed and skipped
    Contains("Mozilla/5.0 (Windows NT 10.0; Win64; x64)", playback.Headers?["User-Agent"]);

    // Sibnet path: shell → file → server-side resolve; Referer/Origin force the proxied path.
    var sibEpisodesPage = "<span data=\"https://video.sibnet.ru/shell.php?videoid=3460549\">Серия 1</span>";
    var sibHttp = FakeHttp.Create(request => request.RequestUri!.AbsolutePath switch
    {
        "/page.html" => sibEpisodesPage,
        "/shell.php" => """
            <html><head><meta property="og:title" content="[AniDub]_Title_[01]_[720p_x264]"/></head>
            <body><script>player.src([{src: "/v/aa/11.mp4", type: "video/mp4"}]);</script></body></html>
            """,
        "/v/aa/11.mp4" => "binary",
        _ => throw new InvalidOperationException(request.RequestUri.ToString()),
    });
    var sibProvider = new AniDubProvider(sibHttp, new MemoryCache(new MemoryCacheOptions()));
    var sibEpisodes = await sibProvider.GetEpisodesAsync(
        new SourceSelection("1|https://online.anidub.com/page.html", query), default);
    var sibEpisode = Single(sibEpisodes.Episodes);
    var sibPlayback = await sibProvider.ResolveAsync(
        new PlaybackSelection("1|https://online.anidub.com/page.html", query, 1, 1, "AniDUB", sibEpisode.Audios[0].Locator), default);
    Equal("https://video.sibnet.ru/v/aa/11.mp4", sibPlayback.Url);
    Equal("720p", sibPlayback.Quality);
    Equal("https://video.sibnet.ru/", sibPlayback.Headers?["Referer"]);
    Equal("https://video.sibnet.ru", sibPlayback.Headers?["Origin"]);
}

static async Task ProviderSearchContract()
{
    var good = new StubProvider("good");
    var broken = new StubProvider("broken", shouldFail: true);
    var unused = new StubProvider("unused");
    var coordinator = new ProviderSearchCoordinator(
        new ProviderRegistry([good, broken, unused]),
        maxConcurrency: 2);

    var response = await coordinator.SearchAsync(
        new MediaQuery("tv", "Anime", null, null, 2024, null, null),
        ["good", "broken", "missing", "good"],
        default);

    Equal(1, response.Items.Count);
    Equal("good", response.Items[0].Provider);
    Equal(true, response.Errors.ContainsKey("broken"));
    Equal(true, response.Errors.ContainsKey("missing"));
    Equal(1, good.SearchCalls);
    Equal(1, broken.SearchCalls);
    Equal(0, unused.SearchCalls);
}

static async Task ProviderSearchRelevanceContract()
{
    var items = new SourceItem[]
    {
        new("catalog", "Catalog", "wrong-person", "Человек, выбранный богами", null, 2023, null, "1080p", null, "movie"),
        new("catalog", "Catalog", "english", "Spider-Man: Brand New Day", null, 2026, null, "1080p", null, "movie"),
        new("catalog", "Catalog", "wrong-day", "День D", null, 2013, null, "720p", null, "movie"),
        new("catalog", "Catalog", "wrong-franchise", "Spider-Man: No Way Home", null, 2021, null, "1080p", null, "movie"),
        new("catalog", "Catalog", "wrong-year", "Человек-паук: Новый день", "Spider-Man: Brand New Day", 2015, null, "1080p", null, "movie"),
        new("catalog", "Catalog", "localized", "Человек-паук: Новый день (2026)", "Spider-Man: Brand New Day", 2026, null, "1080p", null, "movie"),
        new("catalog", "Catalog", "wrong-type", "Человек-паук: Новый день", "Spider-Man: Brand New Day", 2026, null, "720p", null, "tv"),
    };
    var coordinator = new ProviderSearchCoordinator(new ProviderRegistry([
        new StubProvider("catalog", items: items),
    ]));

    var response = await coordinator.SearchAsync(
        new MediaQuery(
            "movie",
            "Человек-паук: Новый день",
            "Spider-Man: Brand New Day",
            null,
            2026,
            1291634,
            null),
        null,
        default);

    Equal(2, response.Items.Count);
    Equal("localized", response.Items[0].SourceId);
    Equal("english", response.Items[1].SourceId);

    var typoCoordinator = new ProviderSearchCoordinator(new ProviderRegistry([
        new StubProvider("catalog", items:
        [
            new("catalog", "Catalog", "typo", "Интерстелар", "Interstellar", 2014, null, "1080p", null, "movie"),
        ]),
    ]));
    var typoResponse = await typoCoordinator.SearchAsync(
        new MediaQuery("movie", "Интерстеллар", null, null, 2014, null, null),
        null,
        default);
    Equal(1, typoResponse.Items.Count);

    // Single-word originalTitle ("House") must not pull unrelated multi-word titles containing "House".
    var houseCoordinator = new ProviderSearchCoordinator(new ProviderRegistry([
        new StubProvider("catalog", items:
        [
            new("catalog", "Catalog", "shadows-house", "Дом теней / Shadows House", "Shadows House", 2021, null, "1080p", null, "tv"),
            new("catalog", "Catalog", "momochi", "Принц демонов дома Момоти / The Demon Prince of Momochi House", "The Demon Prince of Momochi House", 2024, null, "1080p", null, "tv"),
            new("catalog", "Catalog", "keion", "Кэйон! Лайв Хаус / K-ON! Live House!", "K-ON! Live House!", 2010, null, "1080p", null, "tv"),
            new("catalog", "Catalog", "dragon-house", "Дракон в поисках дома / Dragon Goes House-Hunting", "Dragon Goes House-Hunting", 2021, null, "1080p", null, "tv"),
            new("catalog", "Catalog", "five-leaves", "Дом Пяти Листьев / House of Five Leaves", "House of Five Leaves", 2010, null, "1080p", null, "tv"),
            new("catalog", "Catalog", "real-house", "Доктор Хаус", "House", 2004, null, "1080p", null, "tv"),
            new("catalog", "Catalog", "house-md", "House M.D.", "House MD", 2004, null, "1080p", null, "tv"),
        ]),
    ]));
    var houseResponse = await houseCoordinator.SearchAsync(
        new MediaQuery("tv", "Доктор Хаус", "House", "tt0412142", 2004, 1408, null),
        null,
        default);
    Equal(2, houseResponse.Items.Count);
    Equal("real-house", houseResponse.Items[0].SourceId);
    Equal("house-md", houseResponse.Items[1].SourceId);
}

static async Task ProviderSearchConcurrencyContract()
{
    var tracker = new SearchConcurrencyTracker();
    var providers = Enumerable.Range(1, 5)
        .Select(index => (IOnlineProvider)new DelayedProvider($"provider-{index}", tracker))
        .ToArray();
    var coordinator = new ProviderSearchCoordinator(new ProviderRegistry(providers), maxConcurrency: 2);

    var result = await coordinator.SearchAsync(
        new MediaQuery("tv", "Anime", null, null, null, null, null),
        null,
        default);

    Equal(5, result.Items.Count);
    Equal(2, tracker.Maximum);
}

static async Task ProviderSearchCancellationContract()
{
    var provider = new CancellableProvider();
    var coordinator = new ProviderSearchCoordinator(new ProviderRegistry([provider]));
    using var cancellation = new CancellationTokenSource();
    var pending = coordinator.SearchAsync(
        new MediaQuery("tv", "Anime", null, null, null, null, null), null, cancellation.Token);
    await provider.Started.Task.WaitAsync(TimeSpan.FromSeconds(2));
    cancellation.Cancel();
    await ExpectCancellation(pending);
}

static async Task ExpectCancellation(Task pending)
{
    try
    {
        await pending.WaitAsync(TimeSpan.FromSeconds(2));
        throw new InvalidOperationException("Expected cancellation to propagate.");
    }
    catch (OperationCanceledException)
    {
    }
}

static async Task SharedPlaybackCancellation()
{
    using var services = CacheServices();
    var provider = new CancellableProvider();
    var service = new PlaybackService(new ProviderRegistry([provider]),
        new StreamTicketService(services.GetRequiredService<IMemoryCache>()),
        services.GetRequiredService<HybridCache>());
    var request = new PlaybackRequest(provider.Id, "video",
        new MediaQuery("tv", "Anime", null, null, null, null, null), 1, 1, null, null);
    using var a = new CancellationTokenSource();
    using var b = new CancellationTokenSource();
    var first = service.ResolveAsync(request, "https://plugin.test", a.Token);
    var upstream = await provider.Started.Task.WaitAsync(TimeSpan.FromSeconds(2));
    var second = service.ResolveAsync(request, "https://plugin.test", b.Token);
    a.Cancel();
    await ExpectCancellation(first);
    Equal(false, upstream.IsCancellationRequested);
    b.Cancel();
    await ExpectCancellation(second);
    await ExpectCancellation(Task.Delay(Timeout.Infinite, upstream));
}

static async Task RelayCancellation()
{
    using var cache = new MemoryCache(new MemoryCacheOptions());
    var tickets = new StreamTicketService(cache);
    var url = tickets.Issue("https://plugin.test", "https://cdn.test/video.ts", null);
    using var cancellation = new CancellationTokenSource();
    var body = new BlockingContent();
    using var http = FakeHttp.CreateResponse(_ => new HttpResponseMessage { Content = body });
    var relay = new StreamRelayService(new StubHttpClientFactory(http), tickets);
    var context = new DefaultHttpContext { RequestAborted = cancellation.Token };
    var pending = relay.RelayAsync(new Uri(url).Segments[^1], context.Request, context.Response, default);
    await body.Started.Task.WaitAsync(TimeSpan.FromSeconds(2));
    cancellation.Cancel();
    await pending.WaitAsync(TimeSpan.FromSeconds(2));
    Equal(true, body.Disposed);
}

static async Task LoggingCancellation()
{
    using var cancellation = new CancellationTokenSource();
    var body = new BlockingContent();
    using var client = new HttpClient(new ProviderHttpLoggingHandler(new CapturingProviderHttpLogger())
    {
        InnerHandler = new StaticResponseHandler(_ => new HttpResponseMessage(HttpStatusCode.BadGateway) { Content = body }),
    });
    var pending = client.GetAsync("https://provider.test", HttpCompletionOption.ResponseHeadersRead, cancellation.Token);
    await body.Started.Task.WaitAsync(TimeSpan.FromSeconds(2));
    cancellation.Cancel();
    await ExpectCancellation(pending);
    Equal(true, body.Disposed);
}

static async Task FanCdnRedirect()
{
    var services = new ServiceCollection();
    services.AddOnlineBalancers();
    using var root = services.BuildServiceProvider();
    using var client = root.GetRequiredService<IHttpClientFactory>().CreateClient("fancdn");
    using var listener = new System.Net.Sockets.TcpListener(IPAddress.Loopback, 0);
    listener.Start();
    using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(3));
    var pending = client.GetAsync($"http://{listener.LocalEndpoint}/", timeout.Token);
    using var server = await listener.AcceptTcpClientAsync(timeout.Token);
    var stream = server.GetStream();
    using var reader = new StreamReader(stream);
    while (await reader.ReadLineAsync(timeout.Token) is { Length: > 0 }) { }
    await stream.WriteAsync("HTTP/1.1 302 Found\r\nLocation: /other\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"u8.ToArray(), timeout.Token);
    using var response = await pending;
    Equal(HttpStatusCode.Found, response.StatusCode);
}

static async Task RoutingCancellation()
{
    using var listener = new System.Net.Sockets.TcpListener(IPAddress.Loopback, 0);
    listener.Start();
    using var client = new HttpClient(new SessionRoutingHandler([]));
    using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(5));
    var pending = client.GetAsync($"http://{listener.LocalEndpoint}/", HttpCompletionOption.ResponseHeadersRead, timeout.Token);
    using var server = await listener.AcceptTcpClientAsync(timeout.Token);
    var stream = server.GetStream();
    using var reader = new StreamReader(stream);
    while (await reader.ReadLineAsync(timeout.Token) is { Length: > 0 }) { }
    await stream.WriteAsync("HTTP/1.1 200 OK\r\nContent-Length: 128\r\n\r\n"u8.ToArray(), timeout.Token);
    (await pending).Dispose();
    Equal(0, await stream.ReadAsync(new byte[1], timeout.Token).AsTask().WaitAsync(TimeSpan.FromSeconds(1)));
}

static async Task AladinCancellation()
{
    using var cancellation = new CancellationTokenSource();
    using var http = FakeHttp.CreateResponse(_ =>
    {
        cancellation.Cancel();
        throw new TaskCanceledException();
    });
    await ExpectCancellation(new AladinProvider(http).SearchAsync(
        new MediaQuery("tv", "Anime", null, null, null, null, null), cancellation.Token));
}

static async Task AladinSocketCancellation()
{
    using var listener = new System.Net.Sockets.TcpListener(IPAddress.Loopback, 0);
    listener.Start();
    using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(5));
    using var cancellation = new CancellationTokenSource();
    var pending = AladinWsSession.TryGetEdgeHashAsync(
        $"ws://{listener.LocalEndpoint}/", "session", "https://plugin.test", cancellation.Token);
    using var server = await listener.AcceptTcpClientAsync(timeout.Token);
    using var reader = new StreamReader(server.GetStream());
    while (await reader.ReadLineAsync(timeout.Token) is { Length: > 0 }) { }
    cancellation.Cancel();
    await ExpectCancellation(pending);
    Equal(true, await reader.ReadLineAsync(timeout.Token) is null);
}

static async Task ApplicationServicesContract()
{
    var provider = new PlaybackStubProvider();
    var registry = new ProviderRegistry([provider]);
    var episodeService = new EpisodeService(registry);
    using var streamCache = new MemoryCache(new MemoryCacheOptions());
    var playbackService = new PlaybackService(registry, new StreamTicketService(streamCache));
    var query = new MediaQuery("tv", "Anime", null, null, 2024, 42, null);

    var result = await episodeService.GetEpisodesAsync(
        new EpisodesRequest(provider.Id, "source", query),
        "https://plugin.test",
        default);
    var episode = Single(result.Episodes);
    Equal(null, episode.Url);
    Equal(null, Single(episode.Audios).Url);

    var playback = await playbackService.ResolveAsync(
        new PlaybackRequest(provider.Id, "source", query, 1, 1, null, "episode-locator"),
        "https://plugin.test",
        default);
    Equal(true, playback.StreamUrl.StartsWith("https://plugin.test/stream/", StringComparison.Ordinal));
    Equal("m3u8", playback.StreamType);
    Equal("Dub", playback.Voice);
    Equal("kodik", playback.Player);
    var player = Single(playback.Players!);
    Equal("Kodik", player.Name);
    Equal(2, player.Voices.Count);
    Equal("Dub", player.Voices[0].Name);
    Equal(2, player.Voices[0].Qualities.Count);
    Equal(true, player.Voices
        .SelectMany(voice => voice.Qualities)
        .All(quality => quality.StreamUrl.StartsWith("https://plugin.test/stream/", StringComparison.Ordinal)));
}

static async Task PlaybackBatchCacheContract()
{
    using var services = CacheServices();
    using var streamCache = new MemoryCache(new MemoryCacheOptions());
    var good = new BatchPlaybackProvider("good");
    var shortLived = new BatchPlaybackProvider("ailiberty");
    var broken = new BatchPlaybackProvider("broken", shouldFail: true);
    var service = new PlaybackService(
        new ProviderRegistry([good, broken, shortLived]),
        new StreamTicketService(streamCache),
        services.GetRequiredService<HybridCache>());
    var query = new MediaQuery("tv", "Anime", null, null, 2024, 42, null);
    var sameSelection = new PlaybackBatchItemRequest(
        "good-1", good.Id, "source", query, 1, 1, "Dub", "locator");

    var first = await service.ResolveBatchAsync(
        new PlaybackBatchRequest([
            sameSelection,
            sameSelection with { Id = "good-2" },
            new PlaybackBatchItemRequest("broken", broken.Id, "source", query, 1, 1, null, null),
        ]),
        "https://plugin.test",
        CancellationToken.None);

    Equal(1, good.ResolveCalls);
    Equal(1, broken.ResolveCalls);
    Equal(2, first.Items.Count(item => item.Playback is not null));
    Equal(true, first.Items.Single(item => item.Id == "broken").Error!.Contains("failed", StringComparison.Ordinal));
    var batchPlayback = first.Items.Single(item => item.Id == "good-1").Playback!;
    var batchPlayer = Single(batchPlayback.Players!);
    Equal("good", batchPlayer.Id);
    Equal("1080p|720p", string.Join('|', batchPlayer.Voices[0].Qualities.Select(item => item.Name)));
    Equal(true, batchPlayer.Voices[0].Qualities.All(quality =>
        quality.StreamUrl.StartsWith("https://plugin.test/stream/", StringComparison.Ordinal)));

    var second = await service.ResolveBatchAsync(
        new PlaybackBatchRequest([sameSelection with { Id = "good-3" }]),
        "https://plugin.test",
        CancellationToken.None);
    Equal(1, good.ResolveCalls);
    Equal(true, Single(second.Items).Playback!.StreamUrl.StartsWith("https://plugin.test/stream/", StringComparison.Ordinal));
    Equal(TimeSpan.FromMinutes(30), PlaybackService.CacheLifetime);
    var request = new PlaybackBatchRequest([sameSelection with { Provider = shortLived.Id }]);
    await service.ResolveBatchAsync(request, "https://plugin.test", default);
    await service.ResolveBatchAsync(request, "https://plugin.test", default);
    Equal(2, shortLived.ResolveCalls);
}

static async Task PlaybackAccountCacheIsolationContract()
{
    using var services = CacheServices();
    using var streamCache = new MemoryCache(new MemoryCacheOptions());
    var provider = new AccountPlaybackProvider();
    var service = new PlaybackService(
        new ProviderRegistry([provider]),
        new StreamTicketService(streamCache),
        services.GetRequiredService<HybridCache>());
    var query = new MediaQuery("movie", "Movie", null, null, 2026, 10, null);
    var item = new PlaybackBatchItemRequest("item", provider.Id, "source", query, null, null, null, null);

    static ProviderAccount Account(string token) => new(
        "account-playback",
        new Dictionary<string, string> { ["token"] = token });

    await service.ResolveBatchAsync(
        new PlaybackBatchRequest([item], new Dictionary<string, ProviderAccount> { [provider.Id] = Account("one") }),
        "https://plugin.test",
        CancellationToken.None);
    await service.ResolveBatchAsync(
        new PlaybackBatchRequest([item], new Dictionary<string, ProviderAccount> { [provider.Id] = Account("one") }),
        "https://plugin.test",
        CancellationToken.None);
    await service.ResolveBatchAsync(
        new PlaybackBatchRequest([item], new Dictionary<string, ProviderAccount> { [provider.Id] = Account("two") }),
        "https://plugin.test",
        CancellationToken.None);

    Equal(2, provider.ResolveCalls);
}

static async Task PlaybackBatchConcurrencyContract()
{
    using var services = CacheServices();
    using var streamCache = new MemoryCache(new MemoryCacheOptions());
    var tracker = new SearchConcurrencyTracker();
    var provider = new ConcurrentPlaybackProvider(tracker);
    var service = new PlaybackService(
        new ProviderRegistry([provider]),
        new StreamTicketService(streamCache),
        services.GetRequiredService<HybridCache>(),
        maxConcurrency: 2);
    var query = new MediaQuery("tv", "Anime", null, null, 2024, 42, null);
    var items = Enumerable.Range(1, 6)
        .Select(index => new PlaybackBatchItemRequest(
            $"item-{index}", provider.Id, $"source-{index}", query, 1, index, null, null))
        .ToArray();

    var response = await service.ResolveBatchAsync(
        new PlaybackBatchRequest(items),
        "https://plugin.test",
        CancellationToken.None);

    Equal(6, response.Items.Count(item => item.Playback is not null));
    Equal(2, tracker.Maximum);
}

static async Task ProviderSearchCacheContract()
{
    using var services = CacheServices();
    var provider = new StubProvider("cached-search");
    var coordinator = new ProviderSearchCoordinator(
        new ProviderRegistry([provider]),
        services.GetRequiredService<HybridCache>());
    var query = new MediaQuery("tv", "Anime", null, null, 2024, 42, null);

    await Task.WhenAll(
        coordinator.SearchAsync(query, null, CancellationToken.None),
        coordinator.SearchAsync(query, null, CancellationToken.None));
    await coordinator.SearchAsync(query, null, CancellationToken.None);

    Equal(1, provider.SearchCalls);
    Equal(TimeSpan.FromHours(1), ProviderSearchCoordinator.CacheLifetime);
}

static ServiceProvider CacheServices()
{
    var services = new ServiceCollection();
    services.AddLogging();
    services.AddMemoryCache();
    services.AddHybridCache();
    return services.BuildServiceProvider();
}

static async Task PlaybackDeliveryContract()
{
    const string origin = "https://plugin.test";
    const string direct = "https://cloud2.solodcdn.com/one.m3u8?sig=a%2Bb";
    const string other = "https://cdn.test/two.m3u8";
    var query = new MediaQuery("tv", "Anime", null, null, 2023, 42, null);
    using var cache = new MemoryCache(new MemoryCacheOptions());
    var tickets = new StreamTicketService(cache);
    var referer = new Dictionary<string, string> { ["Referer"] = "https://animego.me/" };
    var secret = new Dictionary<string, string> { ["Cookie"] = "private" };
    var mixed = new ResolvedPlayback(direct, Headers: referer, Player: "kodik",
        Variants: [new(direct)], Players: [
            new("aniboom", "AniBoom", [new("a", "A", [new(other)])]),
            new("kodik", "Kodik", [new("b", "B", [new(direct)], referer), new("c", "C", [new(other)], secret)]),
            new("cvh", "CVH", [new("d", "D", [new(other)])]),
        ]);
    var service = new PlaybackService(new ProviderRegistry([
        new PlaybackStubProvider("animego", mixed),
        new PlaybackStubProvider("kodik", new(direct, Headers: referer)),
        new PlaybackStubProvider("aniliberty", new(other)),
        new PlaybackStubProvider("rutubemovie", new("https://bl.rutube.ru/master.m3u8", Headers: referer)),
    ]), tickets);
    Task<PlaybackResponse> Load(string id) => service.ResolveAsync(
        new PlaybackRequest(id, "source", query, 1, 1, null, null), origin, default);
    var result = await Load("animego");
    Equal(direct, result.StreamUrl);
    Equal(direct, Single(result.Variants!).Url);
    var players = result.Players!;
    Equal(direct, players[1].Voices[0].Qualities[0].StreamUrl);
    foreach (var voice in new[] { players[0].Voices[0], players[1].Voices[1], players[2].Voices[0] })
        Equal(true, voice.Qualities[0].StreamUrl.StartsWith(origin + "/stream/"));
    Equal(direct, (await Load("kodik")).StreamUrl);
    Equal(other, (await Load("aniliberty")).StreamUrl);

    var master = await Load("rutubemovie");
    Equal(true, master.StreamUrl.StartsWith(origin + "/stream/"));
    var http = FakeHttp.Create(_ => """
        #EXTM3U
        #EXT-X-STREAM-INF:BANDWIDTH=200000
        https://river.rtbcdn.ru/video.m3u8?sig=a%2Bb
        #EXT-X-STREAM-INF:BANDWIDTH=400000
        https://other.test/video.m3u8
        """);
    var context = new DefaultHttpContext();
    context.Request.Scheme = "https";
    context.Request.Host = new HostString("plugin.test");
    context.Response.Body = new MemoryStream();
    await new StreamRelayService(new StubHttpClientFactory(http), tickets)
        .RelayAsync(new Uri(master.StreamUrl).Segments[^1], context.Request, context.Response, default);
    context.Response.Body.Position = 0;
    var playlist = await new StreamReader(context.Response.Body).ReadToEndAsync();
    Equal(false, playlist.Contains("river.rtbcdn.ru"));
    Equal(2, playlist.Split(origin + "/stream/").Length - 1);
    Equal(false, playlist.Contains("other.test"));
}

static async Task StreamRelayContract()
{
    string? referer = null;
    string? observedProxyKey = null;
    var http = FakeHttp.Create(request =>
    {
        referer = request.Headers.Referrer?.ToString();
        observedProxyKey = ProxyRouteScope.Current?.Key;
        return """
            #EXTM3U
            #EXT-X-KEY:METHOD=AES-128,URI="key.bin"
            segment-1.ts
            """;
    });
    using var cache = new MemoryCache(new MemoryCacheOptions());
    var tickets = new StreamTicketService(cache);
    var relay = new StreamRelayService(new StubHttpClientFactory(http), tickets);
    var proxy = new ProxyEndpoint("relay-proxy", new Uri("socks5://127.0.0.1:8001"), null);
    var relayUrl = tickets.Issue(
        "https://plugin.test",
        "https://vd.test/path/video.m3u8?sig=private",
        new Dictionary<string, string> { ["Referer"] = "https://hdkino.pub/" },
        proxy);
    var token = new Uri(relayUrl).Segments[^1];
    var context = new DefaultHttpContext();
    context.Request.Scheme = "https";
    context.Request.Host = new HostString("plugin.test");
    context.Response.Body = new MemoryStream();

    await relay.RelayAsync(token, context.Request, context.Response, default);

    context.Response.Body.Position = 0;
    var manifest = await new StreamReader(context.Response.Body).ReadToEndAsync();
    Equal("https://hdkino.pub/", referer);
    Equal(proxy.Key, observedProxyKey);
    Equal(false, manifest.Contains("vd.test", StringComparison.Ordinal));
    Equal(2, manifest.Split("https://plugin.test/stream/", StringSplitOptions.None).Length - 1);
    var nestedTokens = manifest.Split('\n')
        .SelectMany(line => line.Split('"', StringSplitOptions.RemoveEmptyEntries))
        .Where(value => value.StartsWith("https://plugin.test/stream/", StringComparison.Ordinal))
        .Select(value => new Uri(value).Segments[^1])
        .ToArray();
    Equal(2, nestedTokens.Length);
    Equal(true, nestedTokens.All(nested => tickets.TryGet(nested, out var ticket) && ticket?.Proxy?.Key == proxy.Key));

    // Some CDNs serve the init fragment and media bytes under a playlist-looking URL.
    byte[] fragment = [0, 0, 0, 24, 102, 116, 121, 112, 255, 10, 0, 128];
    using var mediaHttp = FakeHttp.CreateResponse(_ => new HttpResponseMessage(HttpStatusCode.PartialContent)
    {
        Content = new ByteArrayContent(fragment) { Headers = { ContentType = new("application/vnd.apple.mpegurl") } },
    });
    var segment = new DefaultHttpContext();
    using var bytes = new MemoryStream();
    segment.Response.Body = bytes;
    await new StreamRelayService(new StubHttpClientFactory(mediaHttp), tickets)
        .RelayAsync(token, segment.Request, segment.Response, default);
    Equal(206, segment.Response.StatusCode);
    Equal(true, fragment.SequenceEqual(bytes.ToArray()));

    // Upstream error responses on .m3u8 URLs must never be rewritten as HLS manifests.
    var forbiddenHttp = FakeHttp.CreateResponse(_ => new HttpResponseMessage(HttpStatusCode.Forbidden)
    {
        Content = new StringContent("<html>\n<body>403 Forbidden</body>\n</html>", Encoding.UTF8, "text/html"),
    });
    var forbiddenRelay = new StreamRelayService(new StubHttpClientFactory(forbiddenHttp), tickets);
    var forbiddenUrl = tickets.Issue("https://plugin.test", "https://vd.test/path/denied.m3u8", null);
    var forbiddenToken = new Uri(forbiddenUrl).Segments[^1];
    var forbiddenContext = new DefaultHttpContext();
    forbiddenContext.Request.Scheme = "https";
    forbiddenContext.Request.Host = new HostString("plugin.test");
    forbiddenContext.Response.Body = new MemoryStream();

    await forbiddenRelay.RelayAsync(forbiddenToken, forbiddenContext.Request, forbiddenContext.Response, default);

    Equal(StatusCodes.Status403Forbidden, forbiddenContext.Response.StatusCode);
    forbiddenContext.Response.Body.Position = 0;
    var forbiddenBody = await new StreamReader(forbiddenContext.Response.Body).ReadToEndAsync();
    Equal("<html>\n<body>403 Forbidden</body>\n</html>", forbiddenBody);
}

static Task ProxyRoutingContract()
{
    const string yaml = """
        balancers:
          kodik:
            proxy:
              enabled: true
              urls:
                - "socks5://first-user:first-pass@127.0.0.1:8001"
                - "socks5://second-user:second-pass@127.0.0.1:8002"
                - "socks5://third-user:third-pass@127.0.0.1:8003"
          aniliberty:
            proxy:
              enabled: false
              urls:
                - "socks5://ignored:ignored@127.0.0.1:9001"
        """;
    var router = new StickyProxyRouter(BalancerProxyCatalog.Parse(yaml));

    var selected = router.Select("kodik", "page-session-1");
    Equal(true, selected is not null);
    Equal(selected!.Key, router.Select("kodik", "page-session-1")!.Key);
    Equal("first-user", router.Endpoints("kodik").Single(item => item.ProxyUri.Port == 8001).Credentials?.UserName);
    Equal("first-pass", router.Endpoints("kodik").Single(item => item.ProxyUri.Port == 8001).Credentials?.Password);
    Equal<ProxyEndpoint?>(null, router.Select("aniliberty", "page-session-1"));

    var used = Enumerable.Range(0, 256)
        .Select(index => router.Select("kodik", $"page-session-{index}")!.Key)
        .Distinct(StringComparer.Ordinal)
        .Count();
    Equal(3, used);

    // Named pools, defaultProxy, explicit direct override (false), inline override and balancer host.
    const string pooledYaml = """
        proxies:
          eu:
            - "socks5://eu-user:eu-pass@127.0.0.1:8101"
          ru:
            - "socks5://ru-user:ru-pass@127.0.0.1:8102"
        defaultProxy: eu
        balancers:
          redheadsound:
            proxy: ru
          aniliberty:
            proxy: false
          filmix:
            host: "http://filmixapp.vip"
          kodik:
            proxy:
              enabled: true
              urls:
                - "socks5://custom@127.0.0.1:8103"
        """;
    var pooledCatalog = BalancerProxyCatalog.Parse(pooledYaml);
    Equal(8101, Single(pooledCatalog.Endpoints("collaps")).ProxyUri.Port);
    Equal(8101, Single(pooledCatalog.Endpoints("filmix")).ProxyUri.Port);
    Equal(8102, Single(pooledCatalog.Endpoints("redheadsound")).ProxyUri.Port);
    Equal(0, pooledCatalog.Endpoints("aniliberty").Count);
    Equal(8103, Single(pooledCatalog.Endpoints("kodik")).ProxyUri.Port);
    Equal(3, pooledCatalog.AllEndpoints.Count);
    Equal("http://filmixapp.vip", pooledCatalog.Host("filmix"));
    Equal<string?>(null, pooledCatalog.Host("collaps"));

    var unknownPoolFailed = false;
    try
    {
        BalancerProxyCatalog.Parse("defaultProxy: missing");
    }
    catch (InvalidOperationException)
    {
        unknownPoolFailed = true;
    }
    Equal(true, unknownPoolFailed);

    return Task.CompletedTask;
}

static async Task ProxyPlaybackContract()
{
    const string yaml = """
        balancers:
          proxy-aware:
            proxy:
              enabled: true
              urls:
                - "socks5://user:pass@127.0.0.1:8001"
                - "socks5://user:pass@127.0.0.1:8002"
        """;
    var router = new StickyProxyRouter(BalancerProxyCatalog.Parse(yaml));
    var provider = new ProxyAwarePlaybackProvider();
    using var streamCache = new MemoryCache(new MemoryCacheOptions());
    var tickets = new StreamTicketService(streamCache);
    var service = new PlaybackService(new ProviderRegistry([provider]), tickets, router);
    var query = new MediaQuery("movie", "Movie", null, null, 2026, 10, null);

    var playback = await service.ResolveAsync(
        new PlaybackRequest(provider.Id, "source", query, null, null, null, null),
        "https://plugin.test",
        "page-session-1",
        CancellationToken.None);

    var expected = router.Select(provider.Id, "page-session-1")!;
    Equal(expected.Key, provider.ObservedProxyKey);
    var token = new Uri(playback.StreamUrl).Segments[^1];
    Equal(true, tickets.TryGet(token, out var ticket));
    Equal(expected.Key, ticket!.Proxy?.Key);
}

static async Task ProxySearchContract()
{
    const string yaml = """
        balancers:
          proxy-search:
            proxy:
              enabled: true
              urls:
                - "socks5://127.0.0.1:8001"
                - "socks5://127.0.0.1:8002"
        """;
    var router = new StickyProxyRouter(BalancerProxyCatalog.Parse(yaml));
    var firstSession = "page-session-0";
    var secondSession = Enumerable.Range(1, 1000)
        .Select(index => $"page-session-{index}")
        .First(session => router.Select("proxy-search", session)!.Key !=
            router.Select("proxy-search", firstSession)!.Key);
    var provider = new ProxyAwareSearchProvider();
    using var services = CacheServices();
    var coordinator = new ProviderSearchCoordinator(
        new ProviderRegistry([provider]),
        services.GetRequiredService<HybridCache>(),
        router);
    var query = new MediaQuery("movie", "Movie", null, null, 2026, 10, null);

    await coordinator.SearchStreamingAsync(query, [provider.Id], null, null, firstSession, CancellationToken.None);
    await coordinator.SearchStreamingAsync(query, [provider.Id], null, null, firstSession, CancellationToken.None);
    await coordinator.SearchStreamingAsync(query, [provider.Id], null, null, secondSession, CancellationToken.None);

    Equal(2, provider.ObservedProxyKeys.Count);
    Equal(2, provider.ObservedProxyKeys.Distinct(StringComparer.Ordinal).Count());
}

static Task OnlineSessionHeaderContract()
{
    var valid = new DefaultHttpContext();
    valid.Request.Headers[OnlineSession.HeaderName] = "page-session-1";
    Equal("page-session-1", OnlineSession.Read(valid.Request));

    var invalid = new DefaultHttpContext();
    invalid.Request.Headers[OnlineSession.HeaderName] = "bad session/value";
    Throws<ProviderException>(() => OnlineSession.Read(invalid.Request));
    return Task.CompletedTask;
}

static Task ProviderAccountContract()
{
    var provider = new KinoPubProvider(FakeHttp.Create(_ => throw new InvalidOperationException()));
    Throws<ProviderException>(() => ProviderRequestContext.For(provider, null));
    Throws<ProviderException>(() => ProviderRequestContext.For(provider,
        new ProviderAccount("rezka", new Dictionary<string, string> { ["cookie"] = "private" })));

    var account = new ProviderAccount("kinopub", new Dictionary<string, string>
    {
        ["accessToken"] = "access",
        ["refreshToken"] = "refresh",
    });
    var context = ProviderRequestContext.For(provider, account);
    Equal("access", context.RequireAccount("kinopub", "accessToken", "refreshToken")["accessToken"]);
    Throws<ProviderException>(() => context.RequireAccount("kinopub", "accessToken"));
    return Task.CompletedTask;
}

static Task ProviderDiscoveryContract()
{
    var services = new ServiceCollection();
    services.AddOnlineBalancers();
    using var serviceProvider = services.BuildServiceProvider();
    var ids = serviceProvider.GetRequiredService<ProviderRegistry>().All
        .Select(provider => provider.Id)
        .OrderBy(id => id, StringComparer.Ordinal)
        .ToArray();

    string[] expected = [
        "aladin", "anidub", "aniliberty", "animedia", "animego", "animelib", "animeon", "animevost",
        "collaps", "eneyida", "filmix", "gencit", "hdvb", "kinopub", "kodik", "lift", "lordfilm",
        "ninepeso", "redheadsound", "rezka", "rudub", "rutubemovie", "veoveo", "videohub", "vkmovie",
        "ailiberty", "animebesst", "dreamerscast", "mikai", "rgshows",
        "asiage", "geosaitebi", "kinoflix",
        "bamboo", "kinoukr", "uafilm", "uakino", "leproduction", "kinoteatrkg", "kinotochka", "fancdn",
        "kinogo", "zetflix",
    ];
    Equal(string.Join(',', expected.Order(StringComparer.Ordinal)), string.Join(',', ids));
    return Task.CompletedTask;
}

static Task PluginAssetsContract()
{
    var pluginRoot = Path.Combine(AppContext.BaseDirectory, "plugin");
    var indexPath = PluginAssetsEndpoints.ResolveAssetPath(pluginRoot, "index.js");
    Equal(true, indexPath is not null);
    Equal("text/javascript; charset=utf-8", PluginAssetsEndpoints.ContentTypeFor(indexPath!));
    Equal("image/png", PluginAssetsEndpoints.ContentTypeFor("logos/aniliberty.png"));
    Equal(true, PluginAssetsEndpoints.ResolveAssetPath(pluginRoot, "logos/aniliberty.png") is not null);
    using var manifest = JsonDocument.Parse(File.ReadAllText(Path.Combine(pluginRoot, "manifest.json")));
    Equal("index.js", manifest.RootElement.GetProperty("entrypoint").GetString());
    Equal<string?>(null, PluginAssetsEndpoints.ResolveAssetPath(pluginRoot, "../OnlineBalancers.dll"));
    Equal<string?>(null, PluginAssetsEndpoints.ResolveAssetPath(pluginRoot, "missing.js"));
    return Task.CompletedTask;
}

static T Single<T>(IReadOnlyList<T> items)
{
    Equal(1, items.Count);
    return items[0];
}

static void Equal<T>(T expected, T actual)
{
    if (!EqualityComparer<T>.Default.Equals(expected, actual))
        throw new InvalidOperationException($"Expected '{expected}', got '{actual}'.");
}

static void Throws<TException>(Action action) where TException : Exception
{
    try
    {
        action();
    }
    catch (TException)
    {
        return;
    }
    throw new InvalidOperationException($"Expected {typeof(TException).Name}.");
}

static async Task ProviderLoggingContract()
{
    var logger = new CapturingLogger();
    var provider = new LoggingOnlineProvider(new FailingProvider(), "kodik", logger);
    var query = new MediaQuery("tv", "Чёрный клевер", "ブラッククローバー", null, 2017, 73223, null);

    var thrown = false;
    try
    {
        await provider.ResolveAsync(
            new PlaybackSelection("serial-4898", query, 1, 1, "AniLibria.TV", null),
            CancellationToken.None);
    }
    catch (InvalidOperationException)
    {
        thrown = true;
    }
    Equal(true, thrown);

    Equal(1, logger.Entries.Count);
    var (level, message) = logger.Entries[0];
    Equal(LogLevel.Error, level);
    Contains("PROVIDER FAILED", message);
    Contains("provider:    kodik", message);
    Contains("operation:   ResolveAsync (playback)", message);
    Contains("sourceId: serial-4898", message);
    Contains("season/episode/voice: 1/1/AniLibria.TV", message);
    Contains("Чёрный клевер / ブラッククローバー", message);
    Contains("tmdb:73223", message);
    Contains("error:       InvalidOperationException: resolve exploded", message);
    // The full exception text pins the failure site.
    Contains("stack:", message);
    Contains("FailingProvider", message);

    // Successful operations stay silent.
    await provider.SearchAsync(query, CancellationToken.None);
    Equal(1, logger.Entries.Count);
}

static async Task ProviderHttpRequestLoggingContract()
{
    var logger = new CapturingProviderHttpLogger();
    using var handler = new ProviderHttpLoggingHandler(logger)
    {
        InnerHandler = new StaticResponseHandler(_ => new HttpResponseMessage(HttpStatusCode.OK)),
    };
    using var client = new HttpClient(handler);

    using var response = await client.GetAsync(
        "https://provider.test/api/search?token=top-secret&q=movie");

    Equal(HttpStatusCode.OK, response.StatusCode);
    Equal(1, logger.Entries.Count);
    Equal(LogLevel.Information, logger.Entries[0].Level);
    Contains("GET https://provider.test/api/search?<redacted>", logger.Entries[0].Message);
    Equal(false, logger.Entries[0].Message.Contains("top-secret", StringComparison.Ordinal));
}

static async Task ProviderHttpErrorLoggingContract()
{
    const string errorBody = """
        {"error":"upstream exploded","details":{"request":"provider-42","reason":"database unavailable"}}
        """;
    var logger = new CapturingProviderHttpLogger();
    using var handler = new ProviderHttpLoggingHandler(logger)
    {
        InnerHandler = new StaticResponseHandler(_ => new HttpResponseMessage(HttpStatusCode.InternalServerError)
        {
            ReasonPhrase = "Provider Failure",
            Content = new StringContent(errorBody, Encoding.UTF8, "application/json"),
        }),
    };
    using var client = new HttpClient(handler);

    using var response = await client.GetAsync("https://provider.test/api/item/42");

    Equal(HttpStatusCode.InternalServerError, response.StatusCode);
    Equal(2, logger.Entries.Count);
    Equal(LogLevel.Error, logger.Entries[1].Level);
    Contains("500", logger.Entries[1].Message);
    Contains("Provider Failure", logger.Entries[1].Message);
    Contains(errorBody, logger.Entries[1].Message);
    Equal(errorBody, await response.Content.ReadAsStringAsync());
}

static async Task ProviderHttpExceptionLoggingContract()
{
    var logger = new CapturingProviderHttpLogger();
    using var handler = new ProviderHttpLoggingHandler(logger)
    {
        InnerHandler = new ThrowingHttpHandler(new HttpRequestException("connection reset by peer")),
    };
    using var client = new HttpClient(handler);

    try
    {
        await client.GetAsync("https://provider.test/api/item/42");
        throw new InvalidOperationException("Expected provider request to fail.");
    }
    catch (HttpRequestException)
    {
    }

    Equal(2, logger.Entries.Count);
    Equal(LogLevel.Error, logger.Entries[1].Level);
    Contains("GET https://provider.test/api/item/42", logger.Entries[1].Message);
    Equal("connection reset by peer", logger.Entries[1].Exception?.Message ?? string.Empty);
}

static void Contains(string expected, string actual)
{
    if (!actual.Contains(expected, StringComparison.Ordinal))
        throw new InvalidOperationException($"Expected '{actual}' to contain '{expected}'.");
}

static async Task ProviderTimeoutContract()
{
    var coordinator = new ProviderSearchCoordinator(
        new ProviderRegistry([new StubProvider("good"), new StuckProvider("stuck")]),
        maxConcurrency: 2,
        perProviderTimeout: TimeSpan.FromMilliseconds(300));

    var started = DateTimeOffset.UtcNow;
    var response = await coordinator.SearchAsync(
        new MediaQuery("tv", "Anime", null, null, null, null, null),
        null,
        CancellationToken.None);
    var elapsed = DateTimeOffset.UtcNow - started;

    Equal(1, response.Items.Count);
    Equal("good", response.Items[0].Provider);
    // The stuck provider lands in errors as a soft timeout (the UI can retry it) and the
    // whole search finishes on the budget, not on the stuck provider's own stall.
    Equal(true, response.Errors.TryGetValue("stuck", out var message));
    Equal(true, message.Contains("timed out", StringComparison.Ordinal));
    Equal(true, elapsed < TimeSpan.FromSeconds(5));
}


static async Task ProviderStreamingContract()
{
    var chunks = new List<ProviderSearchChunk>();
    var coordinator = new ProviderSearchCoordinator(
        new ProviderRegistry([new StubProvider("good"), new StuckProvider("stuck")]),
        maxConcurrency: 2,
        perProviderTimeout: TimeSpan.FromMilliseconds(300));

    var final = await coordinator.SearchStreamingAsync(
        new MediaQuery("tv", "Anime", null, null, null, null, null),
        providerIds: null,
        accounts: null,
        onChunk: (chunk, ct) =>
        {
            lock (chunks) chunks.Add(chunk);
            return ValueTask.CompletedTask;
        },
        cancellationToken: CancellationToken.None);

    // Chunks arrive in completion order: the fast provider first, the stuck one's soft
    // error when its budget expires.
    Equal(2, chunks.Count);
    Equal("provider", chunks[0].Type);
    Equal("good", chunks[0].Provider);
    Equal(1, chunks[0].Items?.Count);
    Equal("provider-error", chunks[1].Type);
    Equal("stuck", chunks[1].Provider);
    Equal(true, chunks[1].Error!.Contains("timed out", StringComparison.Ordinal));

    // The NDJSON line shape the endpoint serializes.
    var line = JsonSerializer.Serialize(chunks[0], new JsonSerializerOptions(JsonSerializerDefaults.Web));
    Equal(true, line.Contains("\"type\":\"provider\"", StringComparison.Ordinal));
    Equal(true, line.Contains("\"provider\":\"good\"", StringComparison.Ordinal));

    Equal(1, final.Items.Count);
    Equal(true, final.Errors.ContainsKey("stuck"));
}

static async Task ProviderCatchAllContract()
{
    var coordinator = new ProviderSearchCoordinator(
        new ProviderRegistry([new StubProvider("good"), new ExplodingProvider("boom")]),
        maxConcurrency: 2);

    var response = await coordinator.SearchAsync(
        new MediaQuery("tv", "Anime", null, null, null, null, null),
        providerIds: null,
        account: null,
        cancellationToken: CancellationToken.None);

    // The unexpected InvalidOperationException is caught per provider: the batch result
    // and the (NDJSON) stream survive, the offender lands in errors.
    Equal(1, response.Items.Count);
    Equal("good", response.Items[0].Provider);
    Equal(true, response.Errors.TryGetValue("boom", out var message));
    Equal(true, message.Contains("kaboom", StringComparison.Ordinal));
}

file sealed class FailingProvider : IOnlineProvider
{
    public string Id => "kodik";
    public string Name => "Kodik";

    public Task<IReadOnlyList<SourceItem>> SearchAsync(MediaQuery query, CancellationToken cancellationToken) =>
        Task.FromResult<IReadOnlyList<SourceItem>>([]);

    public Task<EpisodesResult> GetEpisodesAsync(SourceSelection source, CancellationToken cancellationToken) =>
        throw new NotSupportedException();

    public Task<ResolvedPlayback> ResolveAsync(PlaybackSelection selection, CancellationToken cancellationToken) =>
        throw new InvalidOperationException("resolve exploded");
}

file sealed class CapturingLogger : ILogger<LoggingOnlineProvider>
{
    public List<(LogLevel Level, string Message)> Entries { get; } = [];

    IDisposable? ILogger.BeginScope<TState>(TState state) => null;
    public bool IsEnabled(LogLevel logLevel) => true;
    public void Log<TState>(
        LogLevel logLevel, EventId eventId, TState state, Exception? exception,
        Func<TState, Exception?, string> formatter) =>
        Entries.Add((logLevel, formatter(state, exception)));
}

file sealed class CapturingProviderHttpLogger : ILogger<ProviderHttpLoggingHandler>
{
    public List<(LogLevel Level, string Message, Exception? Exception)> Entries { get; } = [];

    IDisposable? ILogger.BeginScope<TState>(TState state) => null;
    public bool IsEnabled(LogLevel logLevel) => true;
    public void Log<TState>(
        LogLevel logLevel, EventId eventId, TState state, Exception? exception,
        Func<TState, Exception?, string> formatter) =>
        Entries.Add((logLevel, formatter(state, exception), exception));
}

file sealed class StaticResponseHandler(Func<HttpRequestMessage, HttpResponseMessage> response) : HttpMessageHandler
{
    protected override Task<HttpResponseMessage> SendAsync(
        HttpRequestMessage request,
        CancellationToken cancellationToken) => Task.FromResult(response(request));
}

file sealed class ThrowingHttpHandler(Exception exception) : HttpMessageHandler
{
    protected override Task<HttpResponseMessage> SendAsync(
        HttpRequestMessage request,
        CancellationToken cancellationToken) => Task.FromException<HttpResponseMessage>(exception);
}


file static class FakeHttp
{
    public static HttpClient Create(Func<HttpRequestMessage, string> responder) => new(new Handler(responder))
    {
        Timeout = TimeSpan.FromSeconds(2),
    };

    public static HttpClient CreateResponse(Func<HttpRequestMessage, HttpResponseMessage> responder) =>
        new(new ResponseHandler(responder)) { Timeout = TimeSpan.FromSeconds(2) };

    private sealed class Handler(Func<HttpRequestMessage, string> responder) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            var response = new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent(responder(request), Encoding.UTF8, "application/json"),
                RequestMessage = request,
            };
            return Task.FromResult(response);
        }
    }

    private sealed class ResponseHandler(Func<HttpRequestMessage, HttpResponseMessage> responder) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request,
            CancellationToken cancellationToken) => Task.FromResult(responder(request));
    }
}

file sealed class StubHttpClientFactory(HttpClient client) : IHttpClientFactory
{
    public HttpClient CreateClient(string name) => client;
}

file sealed class StuckProvider(string id) : IOnlineProvider
{
    public string Id => id;
    public string Name => id;

    public async Task<IReadOnlyList<SourceItem>> SearchAsync(
        MediaQuery query, ProviderRequestContext context, CancellationToken cancellationToken)
    {
        await Task.Delay(Timeout.InfiniteTimeSpan, cancellationToken);
        return [];
    }

    public Task<IReadOnlyList<SourceItem>> SearchAsync(MediaQuery query, CancellationToken cancellationToken) =>
        SearchAsync(query, ProviderRequestContext.Empty, cancellationToken);

    public Task<EpisodesResult> GetEpisodesAsync(SourceSelection source, CancellationToken cancellationToken) =>
        throw new NotSupportedException();

    public Task<ResolvedPlayback> ResolveAsync(PlaybackSelection selection, CancellationToken cancellationToken) =>
        throw new NotSupportedException();
}

file sealed class ExplodingProvider(string id) : IOnlineProvider
{
    public string Id => id;
    public string Name => id;

    public Task<IReadOnlyList<SourceItem>> SearchAsync(MediaQuery query, ProviderRequestContext context, CancellationToken cancellationToken) =>
        throw new InvalidOperationException("kaboom");

    public Task<IReadOnlyList<SourceItem>> SearchAsync(MediaQuery query, CancellationToken cancellationToken) =>
        throw new InvalidOperationException("kaboom");

    public Task<EpisodesResult> GetEpisodesAsync(SourceSelection source, CancellationToken cancellationToken) =>
        throw new NotSupportedException();

    public Task<ResolvedPlayback> ResolveAsync(PlaybackSelection selection, CancellationToken cancellationToken) =>
        throw new NotSupportedException();
}

file sealed class StubProvider(
    string id,
    bool shouldFail = false,
    IReadOnlyList<SourceItem>? items = null) : IOnlineProvider
{
    public string Id => id;
    public string Name => id;
    public int SearchCalls { get; private set; }

    public Task<IReadOnlyList<SourceItem>> SearchAsync(MediaQuery query, CancellationToken cancellationToken)
    {
        SearchCalls++;
        if (shouldFail)
            throw new ProviderException($"{id} failed");

        IReadOnlyList<SourceItem> result = items ??
        [
            new SourceItem(id, id, $"{id}-source", query.Title ?? id, null, query.Year, null, "1080p", null, query.Type ?? "tv"),
        ];
        return Task.FromResult(result);
    }

    public Task<EpisodesResult> GetEpisodesAsync(SourceSelection source, CancellationToken cancellationToken) =>
        throw new NotSupportedException();

    public Task<ResolvedPlayback> ResolveAsync(PlaybackSelection selection, CancellationToken cancellationToken) =>
        throw new NotSupportedException();
}

file sealed class ProxyAwareSearchProvider : IOnlineProvider
{
    public string Id => "proxy-search";
    public string Name => "Proxy search";
    public List<string> ObservedProxyKeys { get; } = [];

    public Task<IReadOnlyList<SourceItem>> SearchAsync(MediaQuery query, CancellationToken cancellationToken) =>
        SearchAsync(query, ProviderRequestContext.Empty, cancellationToken);

    public Task<IReadOnlyList<SourceItem>> SearchAsync(
        MediaQuery query,
        ProviderRequestContext context,
        CancellationToken cancellationToken)
    {
        ObservedProxyKeys.Add(ProxyRouteScope.Current?.Key ?? string.Empty);
        return Task.FromResult<IReadOnlyList<SourceItem>>([
            new SourceItem(Id, Name, "source", query.Title ?? "Movie", null, query.Year, null, null, null, query.Type ?? "movie"),
        ]);
    }

    public Task<EpisodesResult> GetEpisodesAsync(SourceSelection source, CancellationToken cancellationToken) =>
        throw new NotSupportedException();

    public Task<ResolvedPlayback> ResolveAsync(PlaybackSelection selection, CancellationToken cancellationToken) =>
        throw new NotSupportedException();
}

file sealed class SearchConcurrencyTracker
{
    private int _current;
    private int _maximum;

    public int Maximum => _maximum;

    public void Enter()
    {
        var current = Interlocked.Increment(ref _current);
        var observed = _maximum;
        while (current > observed)
        {
            var replaced = Interlocked.CompareExchange(ref _maximum, current, observed);
            if (replaced == observed) break;
            observed = replaced;
        }
    }

    public void Exit() => Interlocked.Decrement(ref _current);
}

file sealed class DelayedProvider(string id, SearchConcurrencyTracker tracker) : IOnlineProvider
{
    public string Id => id;
    public string Name => id;

    public async Task<IReadOnlyList<SourceItem>> SearchAsync(MediaQuery query, CancellationToken cancellationToken)
    {
        tracker.Enter();
        try
        {
            await Task.Delay(25, cancellationToken);
            return [new SourceItem(id, id, id, query.Title ?? id, null, null, null, "720p", null, "tv")];
        }
        finally
        {
            tracker.Exit();
        }
    }

    public Task<EpisodesResult> GetEpisodesAsync(SourceSelection source, CancellationToken cancellationToken) =>
        throw new NotSupportedException();

    public Task<ResolvedPlayback> ResolveAsync(PlaybackSelection selection, CancellationToken cancellationToken) =>
        throw new NotSupportedException();
}

file sealed class BlockingContent : HttpContent
{
    public TaskCompletionSource Started { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);
    public bool Disposed { get; private set; }
    protected override bool TryComputeLength(out long length) { length = 0; return false; }
    protected override Task SerializeToStreamAsync(Stream stream, TransportContext? context) =>
        SerializeToStreamAsync(stream, context, default);
    protected override Task SerializeToStreamAsync(Stream stream, TransportContext? context, CancellationToken token)
    {
        Started.TrySetResult();
        return Task.Delay(TimeSpan.FromSeconds(5), token);
    }
    protected override void Dispose(bool disposing)
    {
        Disposed = true;
        base.Dispose(disposing);
    }
}

file sealed class CancellableProvider : IOnlineProvider
{
    public TaskCompletionSource<CancellationToken> Started { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);
    public string Id => "cancellable";
    public string Name => "Cancellable";

    public async Task<IReadOnlyList<SourceItem>> SearchAsync(MediaQuery query, CancellationToken cancellationToken)
    {
        Started.TrySetResult(cancellationToken);
        await Task.Delay(Timeout.InfiniteTimeSpan, cancellationToken);
        return [];
    }

    public Task<EpisodesResult> GetEpisodesAsync(SourceSelection source, CancellationToken cancellationToken) =>
        throw new NotSupportedException();

    public async Task<ResolvedPlayback> ResolveAsync(PlaybackSelection selection, CancellationToken cancellationToken)
    {
        Started.SetResult(cancellationToken);
        await Task.Delay(Timeout.InfiniteTimeSpan, cancellationToken);
        throw new InvalidOperationException();
    }
}

file sealed class PlaybackStubProvider(string id = "playback", ResolvedPlayback? playback = null) : IOnlineProvider
{
    public string Id => id;
    public string Name => "Playback";
    public int ResolveCalls { get; private set; }

    public Task<IReadOnlyList<SourceItem>> SearchAsync(MediaQuery query, CancellationToken cancellationToken) =>
        Task.FromResult<IReadOnlyList<SourceItem>>([]);

    public Task<EpisodesResult> GetEpisodesAsync(SourceSelection source, CancellationToken cancellationToken) =>
        Task.FromResult(new EpisodesResult(
            [new EpisodeItem("episode", 1, 1, "Episode", "Dub", null, [new AudioItem("audio", "Dub", "audio-locator")], "episode-locator")],
            1));

    public Task<ResolvedPlayback> ResolveAsync(PlaybackSelection selection, CancellationToken cancellationToken)
    {
        ResolveCalls++;
        if (playback is not null) return Task.FromResult(playback);
        var dubQualities = new PlaybackVariant[]
        {
            new("https://cdn.test/master-1080.m3u8", "1080p"),
            new("https://cdn.test/master-720.m3u8", "720p"),
        };
        return Task.FromResult(new ResolvedPlayback(
            dubQualities[0].Url,
            "1080p",
            "Dub",
            Variants: dubQualities,
            Player: "kodik",
            Players:
            [
                new ResolvedPlaybackPlayer(
                    "kodik",
                    "Kodik",
                    [
                        new ResolvedPlaybackVoice("dub", "Dub", dubQualities),
                        new ResolvedPlaybackVoice(
                            "original",
                            "Original",
                            [new PlaybackVariant("https://cdn.test/original-1080.m3u8", "1080p")]),
                    ]),
            ]));
    }
}

file sealed class ProxyAwarePlaybackProvider : IOnlineProvider
{
    public string Id => "proxy-aware";
    public string Name => "Proxy aware";
    public string? ObservedProxyKey { get; private set; }

    public Task<IReadOnlyList<SourceItem>> SearchAsync(MediaQuery query, CancellationToken cancellationToken) =>
        Task.FromResult<IReadOnlyList<SourceItem>>([]);

    public Task<EpisodesResult> GetEpisodesAsync(SourceSelection source, CancellationToken cancellationToken) =>
        throw new NotSupportedException();

    public Task<ResolvedPlayback> ResolveAsync(PlaybackSelection selection, CancellationToken cancellationToken)
    {
        ObservedProxyKey = ProxyRouteScope.Current?.Key;
        return Task.FromResult(new ResolvedPlayback("https://cdn.test/master.m3u8"));
    }
}

file sealed class BatchPlaybackProvider(string id, bool shouldFail = false) : IOnlineProvider
{
    public string Id => id;
    public string Name => id;
    public int ResolveCalls { get; private set; }

    public Task<IReadOnlyList<SourceItem>> SearchAsync(MediaQuery query, CancellationToken cancellationToken) =>
        Task.FromResult<IReadOnlyList<SourceItem>>([]);

    public Task<EpisodesResult> GetEpisodesAsync(SourceSelection source, CancellationToken cancellationToken) =>
        throw new NotSupportedException();

    public async Task<ResolvedPlayback> ResolveAsync(
        PlaybackSelection selection,
        CancellationToken cancellationToken)
    {
        ResolveCalls++;
        await Task.Delay(20, cancellationToken);
        if (shouldFail)
            throw new ProviderException($"{id} failed");
        return new ResolvedPlayback(
            $"https://cdn.test/{id}/{selection.SourceId}-1080.m3u8",
            "1080p",
            Variants:
            [
                new PlaybackVariant($"https://cdn.test/{id}/{selection.SourceId}-1080.m3u8", "1080p"),
                new PlaybackVariant($"https://cdn.test/{id}/{selection.SourceId}-720.m3u8", "720p"),
            ]);
    }
}

file sealed class AccountPlaybackProvider : IOnlineProvider
{
    public string Id => "account-playback";
    public string Name => "Account playback";
    public ProviderDescriptor Descriptor => new(Id, Name, Access: "account");
    public int ResolveCalls { get; private set; }

    public Task<IReadOnlyList<SourceItem>> SearchAsync(MediaQuery query, CancellationToken cancellationToken) =>
        Task.FromResult<IReadOnlyList<SourceItem>>([]);

    public Task<EpisodesResult> GetEpisodesAsync(SourceSelection source, CancellationToken cancellationToken) =>
        throw new NotSupportedException();

    public Task<ResolvedPlayback> ResolveAsync(
        PlaybackSelection selection,
        CancellationToken cancellationToken) => throw new NotSupportedException();

    public Task<ResolvedPlayback> ResolveAsync(
        PlaybackSelection selection,
        ProviderRequestContext context,
        CancellationToken cancellationToken)
    {
        ResolveCalls++;
        var values = context.RequireAccount(Id, "token");
        return Task.FromResult(new ResolvedPlayback(
            $"https://cdn.test/{values["token"]}/{selection.SourceId}.m3u8"));
    }
}

file sealed class ConcurrentPlaybackProvider(SearchConcurrencyTracker tracker) : IOnlineProvider
{
    public string Id => "concurrent-playback";
    public string Name => "Concurrent playback";

    public Task<IReadOnlyList<SourceItem>> SearchAsync(MediaQuery query, CancellationToken cancellationToken) =>
        Task.FromResult<IReadOnlyList<SourceItem>>([]);

    public Task<EpisodesResult> GetEpisodesAsync(SourceSelection source, CancellationToken cancellationToken) =>
        throw new NotSupportedException();

    public async Task<ResolvedPlayback> ResolveAsync(
        PlaybackSelection selection,
        CancellationToken cancellationToken)
    {
        tracker.Enter();
        try
        {
            await Task.Delay(30, cancellationToken);
            return new ResolvedPlayback($"https://cdn.test/{selection.SourceId}.m3u8");
        }
        finally
        {
            tracker.Exit();
        }
    }
}
