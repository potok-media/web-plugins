using OnlineBalancers;
using OnlineBalancers.Providers;

public static class CdnTests
{
    public static async Task RunAsync()
    {
        using var http = new HttpClient(new FanHandler());
        IOnlineProvider provider = new FanCdnProvider(http);
        var context = ProviderRequestContext.For(provider, new("fancdn",
            new Dictionary<string, string> { ["cookie"] = "session=test==" }));
        var query = new MediaQuery("movie", "A & B", null, null, 2020, null, null, [new("kp", "435")]);
        Check(provider.Descriptor.RequiresAccount, "FanCDN requires a personal session");
        await Reject(() => provider.SearchAsync(query, default));
        Check((await provider.SearchAsync(query with { Type = "tv" }, context, default)).Count == 0, "Movie only");
        Check((await provider.SearchAsync(query with { KinopoiskId = 999, Identifiers = null }, context, default)).Count == 0,
            "Reject a different film with a matching title");
        var item = (await provider.SearchAsync(query, context, default)).Single();
        Check(item is { SourceId: "435", MediaType: "movie", Title: "A & B" }, "No session key in source");
        Check((await provider.GetEpisodesAsync(new(item.SourceId, query), context, default)).Episodes.Count == 0,
            "Movies have no episodes");
        var selection = new PlaybackSelection(item.SourceId, query, null, null, "Original", null);
        var result = await provider.ResolveAsync(selection, context, default);
        Check(result is { Url: "https://cdn.test/en/hls.m3u8?x=1", Voice: "Original" }
            && result.Headers?.ContainsKey("Cookie") != true && result.Players?.Single().Voices.Count == 2,
            "Select a voice, preserve signed URLs and keep account cookies off the CDN");
        await Reject(() => provider.ResolveAsync(selection with { SourceId = "//foreign.test" }, context, default));
        await Reject(() => provider.ResolveAsync(selection with { Voice = "Missing" }, context, default));
    }

    private static async Task Reject(Func<Task> action)
    {
        try { await action(); }
        catch (ProviderException) { return; }
        throw new Exception("FanCDN accepted an invalid request");
    }

    private static void Check(bool success, string message)
    {
        if (!success) throw new Exception(message);
    }

    private sealed class FanHandler : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken token)
        {
            var uri = request.RequestUri!;
            Check(uri.GetLeftPart(UriPartial.Authority) == "https://fanserial.me" && request.Method == HttpMethod.Get
                && request.Headers.GetValues("Cookie").Single() == "session=test==", "Session scope");
            var body = uri.PathAndQuery switch
            {
                "/engine/ajax/msearch.php?q=A%20%26%20B" => """
                    [{"title":"A & B","year":2020,"url":"//foreign.test/path"},
                     {"title":"A & B","year":2010,"url":"/wrong-year"},
                     {"title":"Other","year":2020,"url":"/wrong-title"},
                     {"title":"A & B","year":"2020","url":"/film"}]
                    """,
                "/film" => """<iframe src="/movies/435?key=short-lived"></iframe>""",
                "/film.php?kp=435&key=short-lived" => """
                    [{"title":"Broken","file":"javascript:alert(1)"},
                     {"title":"Дубляж","file":"https://cdn.test/ru/hls.m3u8"},
                     {"title":"Original","file":"https://cdn.test/en/hls.m3u8?x=1"}]
                    """,
                _ => throw new Exception("Unexpected FanCDN request")
            };
            return Task.FromResult(new HttpResponseMessage { Content = new StringContent(body) });
        }
    }
}
