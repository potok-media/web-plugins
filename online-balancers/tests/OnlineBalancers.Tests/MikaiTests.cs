using System.Net;
using Microsoft.Extensions.Caching.Memory;
using OnlineBalancers;
using OnlineBalancers.Providers;

public static class MikaiTests
{
    public static async Task RunAsync()
    {
        using var cache = new MemoryCache(new MemoryCacheOptions());
        var handler = new Fixtures();
        using var http = new HttpClient(handler);
        IOnlineProvider provider = new MikaiProvider(http, cache);
        var query = new MediaQuery("tv", "A & B", null, null, null, null, null);
        var items = await provider.SearchAsync(query, default);
        Check(items.Count == 2 && items[0] is { Provider: "mikai", SourceId: "42", Title: "Тест",
            OriginalTitle: "A & B", Year: 2025, Poster: "https://images.mikai.me/poster/small/abc.webp" }
            && items[1] is { Title: "別", Year: null }, "search metadata and name fallback");

        var result = await provider.GetEpisodesAsync(new("42", query), default);
        Check(result.SeasonsCount == 2 && result.Episodes.Select(e => e.Number).SequenceEqual([1d, 3d]),
            "season, ordering and ASHDI filtering");
        var episode = result.Episodes[0];
        Check(episode.Season == 2 && episode.Audios.Select(a => a.Name).SequenceEqual(["Team", "ASHDI"])
            && episode.Locator == episode.Audios[0].Locator, "voice grouping and default");
        var selection = new PlaybackSelection("42", query, 2, 1, null, episode.Audios[1].Locator);
        var playback = await provider.ResolveAsync(selection, default);
        Check(playback is { Url: "https://cdn.example.org/b/index.m3u8?x=1", Voice: "ASHDI" },
            "selected voice and signed HLS query");
        await Reject(() => provider.ResolveAsync(selection with { Locator = episode.Locator }, default));
        await Reject(() => provider.ResolveAsync(selection with { Locator = "invalid!" }, default));
        await Reject(() => provider.GetEpisodesAsync(new("../42", query), default));
        Check(handler.Count == 4, "unexpected requests or cache miss");
        try
        {
            await provider.SearchAsync(query with { Title = "blocked" }, default);
            throw new Exception("Mikai swallowed HTTP 403");
        }
        catch (HttpRequestException ex) when (ex.StatusCode == HttpStatusCode.Forbidden) { }
        Check(handler.Count == 5, "retried HTTP 403");
    }

    private static async Task Reject(Func<Task> action)
    {
        try { await action(); }
        catch (ProviderException) { return; }
        throw new Exception("Mikai accepted invalid input or missing HLS");
    }

    private static void Check(bool ok, string message)
    {
        if (!ok) throw new Exception($"Mikai: {message}");
    }

    // Synthetic fixtures based on lampac-nextgen/lampac Modules/OnlineAnime/Mikai
    // Model.cs + Controller.cs and Modules/OnlineUKR/Ashdi Controller.Vod.
    private sealed class Fixtures : HttpMessageHandler
    {
        public int Count { get; private set; }
        private const string Search = "https://api.mikai.me/v1/anime/search?page=1&limit=24&sort=year&order=desc&name=";

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken token)
        {
            Count++;
            Check(request.Method == HttpMethod.Get && request.Headers.Referrer is null
                && request.Headers.Authorization is null && !request.Headers.Contains("Origin"), "request headers");
            var url = request.RequestUri!.AbsoluteUri;
            if (url == Search + "blocked")
                return Task.FromResult(new HttpResponseMessage(HttpStatusCode.Forbidden));
            var body = url switch
            {
                Search + "A%20%26%20B" => """
                    {"ok":true,"total":4,"result":[
                      {"id":42,"year":2025,"details":{"names":{"name":"Тест","nameEnglish":"A & B"}},"media":{"posterUid":"abc"}},
                      {"id":7,"details":{"names":{"nameNative":"別"}}},{"id":0,"slug":"bad"},{"id":10}]}
                    """,
                "https://api.mikai.me/v1/anime/42" => """
                    {"ok":true,"result":{"slug":"test-2-sezon","players":[
                      {"team":{"name":"Team"},"providers":[
                        {"name":"Other","episodes":[{"number":4,"playLink":"https://ashdi.vip/other"}]},
                        {"name":"ashdi","episodes":[{"number":3,"playLink":"https://ashdi.vip/c"},
                          {"number":1,"playLink":"https://ashdi.vip/a"},{"number":2,"playLink":""},
                          {"number":5,"playLink":"https://ashdi.vip.example.org/d"}]}]},
                      {"providers":[{"name":"ASHDI","episodes":[{"number":0,"playLink":"https://ashdi.vip/b"}]}]}]}}
                    """,
                "https://ashdi.vip/b" => """<script>new Playerjs({file: 'https://cdn.example.org/b/index.m3u8?x=1'})</script>""",
                "https://ashdi.vip/a" => """<script>const poster = "https://cdn.example.org/a/index.m3u8";</script>""",
                _ => throw new Exception($"Unexpected URL: {url}")
            };
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(body) });
        }
    }
}
