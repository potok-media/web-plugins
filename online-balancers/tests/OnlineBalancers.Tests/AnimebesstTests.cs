using OnlineBalancers;
using OnlineBalancers.Providers;

public static class AnimebesstTests
{
    public static async Task RunAsync()
    {
        using var http = new HttpClient(new Handler());
        IOnlineProvider provider = new AnimebesstProvider(http);
        Check(provider.Id == "animebesst" && provider.Descriptor.Category == "anime", "Animebesst descriptor");
        var query = new MediaQuery("tv", " ", "A & B", null, null, null, null);
        Check((await provider.SearchAsync(query with { OriginalTitle = null }, default)).Count == 0, "Empty query");
        var source = (await provider.SearchAsync(query, default)).Single();
        Check(source is { Title: "A & B 2 сезон", Year: 2024, Poster: "https://anime1.best/img/a.jpg", MediaType: "tv" },
            "Decode search metadata and exclude news, foreign links and sidebar");
        var result = await provider.GetEpisodesAsync(new(source.SourceId, query), default);
        Check(result.Episodes is [{ Season: 2, Number: 3, Audios: [{ Name: "A" }, { Name: "Б" }] }],
            "Group voice tracks and decode Unicode");
        var audio = result.Episodes.Single().Audios.Last();
        var selection = new PlaybackSelection(source.SourceId, query, 2, 3, null, audio.Locator);
        var playback = await provider.ResolveAsync(selection, default);
        Check(playback is { Url: "https://cdn.test/master.m3u8?a=1&b=2", Voice: "Б", Headers: null },
            "Resolve the selected player and retain the signed query");
        foreach (var invalid in new[]
        {
            selection with { Season = 1 }, selection with { Episode = 4 },
            selection with { Locator = "https://other.test/" },
            selection with { SourceId = "2|https://other.test/x.html" }
        })
        {
            try
            {
                await provider.ResolveAsync(invalid, default);
                throw new Exception("Animebesst accepted an unrelated selection");
            }
            catch (ProviderException) { }
        }
    }

    private static void Check(bool success, string message)
    {
        if (!success) throw new Exception(message);
    }

    private sealed class Handler : HttpMessageHandler
    {
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken token)
        {
            Check(!request.Headers.Contains("Origin") && request.Headers.Referrer is null, "Unexpected site headers");
            var body = request.RequestUri!.AbsoluteUri switch
            {
                "https://anime1.best/index.php?do=search" when request.Method == HttpMethod.Post &&
                    await request.Content!.ReadAsStringAsync(token) ==
                    "do=search&subaction=search&search_start=0&full_search=0&result_from=1&story=A+%26+B" => """
                    <div class="shortstory-listab"><div class="shortstory-listab-title"><a href="https://anime1.best/n.html">Новости</a></div></div>
                    <div class="shortstory-listab"><div class="shortstory-listab-title"><a href="https://other.test/x.html">Other</a></div></div>
                    <div class="shortstory-listab"><img class="img-fit lozad" data-src="/img/a.jpg">
                    <div class="shortstory-listab-title"><a href="https://anime1.best/tv/a.html">A &amp; B 2 сезон</a></div>
                    <a href="/year/">2024</a></div>
                    <div id="sidebar"><div class="shortstory-listab"><div class="shortstory-listab-title"><a href="https://anime1.best/b.html">B</a></div></div>
                    """,
                "https://anime1.best/tv/a.html" => """
                    <script>var videoList = [
                      {"id":"3 (A)","link":"\/\/player.test\/a"},
                      {"id":"3 (\u0411)","link":"https:\/\/player.test\/b"},
                      {"id":"4","link":"http://127.0.0.1/private"}
                    ];</script>
                    """,
                "https://player.test/b" => """new Player({file:"https://cdn.test/master.m3u8?a=1&b=2"});""",
                _ => throw new Exception($"Unexpected Animebesst request: {request.RequestUri}")
            };
            return new HttpResponseMessage { Content = new StringContent(body) };
        }
    }
}
