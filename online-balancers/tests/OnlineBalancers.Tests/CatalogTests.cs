using System.Text;
using System.Text.Json;
using OnlineBalancers;
using OnlineBalancers.Providers;

public static class CatalogTests
{
    public static async Task RunAsync()
    {
        using var http = new HttpClient(new Handler());
        var tv = new MediaQuery("tv", "A & B", null, null, 2025, null, 123);
        try
        {
            await new KinogoProvider(http).GetEpisodesAsync(new("/external.html", tv), default);
            throw new Exception("Untrusted Kinogo player accepted");
        }
        catch (ProviderException) { }
        foreach (IOnlineProvider provider in new IOnlineProvider[] { new KinogoProvider(http), new ZetflixProvider(http) })
        {
            var id = provider.Id;
            var source = (await provider.SearchAsync(tv, default)).Single();
            Check(source.Provider == id && source.Title == tv.Title && source.Year == 2025, "Search metadata");
            var result = await provider.GetEpisodesAsync(new(source.SourceId, tv), default);
            Check(result.Episodes is [{ Season: 1, Number: 3, Audios.Count: 2 }], "Episode grouping");
            var audio = result.Episodes.Single().Audios.Single(a => a.Name == "Студия");
            var selection = new PlaybackSelection(source.SourceId, tv, 1, 3, audio.Id, audio.Locator);
            var playback = await provider.ResolveAsync(selection, default);
            Check(playback is { Url: "https://cdn.test/3.m3u8", Variants.Count: 2, Headers: null }, "Voice and quality");
            foreach (var invalid in new[] { selection with { Episode = 2 }, selection with { Voice = "no" },
                selection with { Locator = "https://other.test/x" }, selection with { SourceId = "//other.test" } })
            {
                try
                {
                    await provider.ResolveAsync(invalid, default);
                    throw new Exception($"Invalid {id} selection accepted");
                }
                catch (ProviderException) { }
            }
            var movie = new MediaQuery("movie", "Film", null, null, null, null, 456);
            var film = (await provider.SearchAsync(movie, default)).Single();
            var direct = await provider.ResolveAsync(new(film.SourceId, movie, null, null, null, null), default);
            Check(direct.Url == "https://cdn.test/film.mp4", $"{id} direct movie");
            Check((await provider.SearchAsync(movie with { Title = null, KinopoiskId = null }, default)).Count == 0,
                $"{id} missing identifiers");
        }
    }

    private static void Check(bool success, string message)
    {
        if (!success) throw new Exception(message);
    }

    // Synthetic responses based on Modules/OnlineRUS; no live credentials or expiring URLs.
    private sealed class Handler : HttpMessageHandler
    {
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken token)
        {
            Check(request.Headers.Referrer == null && !request.Headers.Contains("Origin") &&
                !request.Headers.Contains("Cookie"), "Unexpected impersonation");
            const string file = "[720p]//cdn.test/3.mp4,[1080p]https://cdn.test/3.m3u8";
            var url = request.RequestUri!.AbsoluteUri;
            if (request.Method == HttpMethod.Post)
            {
                Check(url == "https://player.kinogo.luxury/api/playlist/load" &&
                    await request.Content!.ReadAsStringAsync(token) == "\"opaque\"", "Playlist load contract");
                return new() { Content = new StringContent(JsonSerializer.Serialize(new { success = true, data = new { file } })) };
            }
            const string playlist = """
                [{"title":"Сезон 1","folder":[{"title":"Серия 3","folder":[
                {"title":"Original","file":"https://cdn.test/original.mp4"},
                {"title":"Студия","id":"5","data":"opaque"}]}]}]
                """;
            var body = url switch
            {
                "https://kinogo.luxury/external.html" => """<iframe data-src="//other.test/embed">""",
                "https://kinogo.luxury/search/Film" => """
                    <div id="3" class="shortstory"><a href="https://kinogo.luxury/3.html"><h2>Film</h2>
                    <div class="shortstory__meta">
                    """,
                "https://kinogo.luxury/3.html" => """<iframe data-src="//player.kinogo.luxury/embed/3">""",
                "https://player.kinogo.luxury/embed/3" =>
                    Encode("""[{"title":"Студия","file":"https://cdn.test/film.mp4"}]"""),
                "https://7apr.zet-flix.online/iplayer/videodb.php?kp=456" =>
                    """new Playerjs({file:"https://cdn.test/film.mp4"});""",
                "https://kinogo.luxury/search/A%20%26%20B" => """
                    <div id="2" class="shortstory"><a href="https://kinogo.luxury/2-test.html"><h2>A &amp; B</h2>
                    Год выпуска:</b><a>2025</a><div class="shortstory__meta">
                    """,
                "https://kinogo.luxury/2-test.html" => """<iframe data-src="//player.kinogo.luxury/embed/2">""",
                "https://player.kinogo.luxury/embed/2" => Encode(playlist),
                "https://go.zet-flix.online/" => """<script>location.replace("7apr.zet-flix.online");</script>""",
                "https://7apr.zet-flix.online/iplayer/videodb.php?kp=123&season=1" => $$"""
                    new Playerjs({file:[{title:"Original",folder:[{comment:"3 серия",file:"https://cdn.test/original.mp4"}]},
                    {title:"Студия",folder:[{comment:"3 серия",file:"{{file}}"}]},],poster:""});
                    """,
                "https://7apr.zet-flix.online/iplayer/videodb.php?kp=123&season=2" => "",
                _ => throw new Exception("Unexpected URL: " + url)
            };
            return new() { Content = new StringContent(body) };
        }

        private static string Encode(string playlist)
        {
            var raw = Convert.ToBase64String(Encoding.UTF8.GetBytes(playlist));
            return JsonSerializer.Serialize(new { file = "#233" + raw[^2..] + "xx" + raw[..^2] + "xx2" });
        }
    }
}
