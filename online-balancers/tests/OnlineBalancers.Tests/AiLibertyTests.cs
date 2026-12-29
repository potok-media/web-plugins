using System.Net;
using Microsoft.Extensions.Caching.Memory;
using OnlineBalancers;
using OnlineBalancers.Providers;

public static class AiLibertyTests
{
    public static async Task RunAsync()
    {
        using var cache = new MemoryCache(new MemoryCacheOptions());
        using var http = new HttpClient(new Pages());
        var provider = new AiLibertyProvider(http, cache);
        var query = new MediaQuery("tv", "A & B", null, null, null, null, null);
        var item = (await provider.SearchAsync(query, default)).Single();
        Check(item is { Provider: "ailiberty", SourceId: "a-b-2", Title: "A & B II", Year: 2025,
            Poster: "https://ailiberty.top/img/a.jpg", Quality: "" }, "Incorrect release metadata");

        var list = await provider.GetEpisodesAsync(new(item.SourceId, query), default);
        var episode = list.Episodes.First();
        Check(list.SeasonsCount == 2 && list.Episodes.Count == 2 &&
            episode is { Season: 2, Number: 7, Url: null, Locator: not null } &&
            list.Episodes.Last().Number == 3, "Incorrect PlayerJS episode list");
        var selection = new PlaybackSelection(item.SourceId, query, 2, 7, null, episode.Locator);
        var play = await provider.ResolveAsync(selection, default);
        Check(play.Url == "https://ailiberty.top/high.m3u8?t=2&v=1" &&
            play.Variants is [{ Quality: "1080p" }, { Quality: "720p", Url: "https://cdn.example/a.m3u8" },
                { Quality: "480p" }, { Quality: "360p" }], "Expected fresh, descending stream variants");
        var repeat = await provider.ResolveAsync(selection with { Locator = null }, default);
        Check(repeat.Url == "https://ailiberty.top/high.m3u8?t=3&v=1", "Stale playback token");

        var fallback = await provider.GetEpisodesAsync(new("season", query), default);
        Check(fallback.Episodes.Single() is { Season: 3, Number: 5 }, "Missed title or episode number");
        await Reject(() => provider.ResolveAsync(selection with { Season = 4 }, default));
        await Reject(() => provider.ResolveAsync(selection with { Episode = null, Locator = null }, default));
        await Reject(() => provider.ResolveAsync(selection with { Episode = 99, Locator = null }, default));
        await Reject(() => provider.GetEpisodesAsync(new("../wrong", query), default));
        await Reject(() => provider.GetEpisodesAsync(new("broken", query), default));
    }

    private static async Task Reject(Func<Task> action)
    {
        try { await action(); }
        catch (ProviderException) { return; }
        throw new InvalidOperationException("AiLiberty accepted invalid data");
    }

    private static void Check(bool ok, string error)
    {
        if (!ok) throw new InvalidOperationException(error);
    }

    private sealed class Pages : HttpMessageHandler
    {
        private int visits;

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken token)
        {
            Check(request.Method == HttpMethod.Get && request.Headers.Referrer is null, "Unexpected request");
            Check(request.Version == HttpVersion.Version11, "AiLiberty aborts HTTP/2 requests with COMPRESSION_ERROR");
            var html = request.RequestUri!.AbsoluteUri switch
            {
                "https://ailiberty.top/?search=A%20%26%20B" => """
                    <a href="https://other.example/releases/no"><h3>Wrong host</h3></a>
                    <a href="https://ailiberty.top/releases/a-b-2"><img src="/img/a.jpg">
                      <h3>A &amp; B II</h3><div class="text-gray-500">Весна 2025</div></a>
                    <a href="/releases/a-b-2"><h3>Duplicate</h3></a>
                    """,
                "https://ailiberty.top/releases/a-b-2" => $$"""
                    <h1>A &amp; B <span>II</span></h1>
                    new Playerjs({file: [
                      {"title":"preview","file":"[720p]javascript:bad"},
                      {"title":"Серия #7: 42","file":"[360p]/low.m3u8,[720p]//cdn.example/a.m3u8,[1080p]\/high.m3u8?t={{++visits}}\u0026v=1,[480p]medium.m3u8"},
                      {"title":"Бонус","file":"[720p]/extra.m3u8"}
                    ], default_quality:"720p"});
                    """,
                "https://ailiberty.top/releases/broken" => "file: [bad]}",
                "https://ailiberty.top/releases/season" => """
                    <title>Тест: 3-й сезон</title>
                    new Playerjs({file: [{"title":"5 серия","file":"[720p]/5.m3u8"}]});
                    """,
                _ => throw new InvalidOperationException("Unexpected URL: " + request.RequestUri)
            };
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(html) });
        }
    }
}
