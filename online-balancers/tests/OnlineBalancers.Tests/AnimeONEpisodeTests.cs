using OnlineBalancers;
using OnlineBalancers.Providers;

public static class AnimeONEpisodeTests
{
    public static async Task RunAsync()
    {
        using var http = new HttpClient(new Pages());
        var provider = new AnimeONProvider(http);
        var query = new MediaQuery("tv", "Наруто", null, null, null, null, null);
        var episodes = (await provider.GetEpisodesAsync(new("913:1", query), default)).Episodes;
        if (episodes.Count != 2 || episodes[1].Number != 2)
            throw new InvalidOperationException("Expected episode IDs from both pages.");
        var playback = await provider.ResolveAsync(new("913:1", query, 1, 2, "QTV", episodes[1].Locator), default);
        if (playback.Url != "https://cdn.test/2.m3u8")
            throw new InvalidOperationException("Expected the selected episode's HLS stream.");
        try
        {
            await provider.ResolveAsync(new("913:1", query, 1, 1, "QTV", episodes[0].Locator), default);
        }
        catch (ProviderException) { return; }
        throw new InvalidOperationException("An unavailable embed must not become a stream.");
    }

    private sealed class Pages : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken token)
        {
            var uri = request.RequestUri!;
            var body = uri.AbsolutePath switch
            {
                "/api/player/913/translations" =>
                    """{"translations":[{"translation":{"id":1167,"name":"QTV"},"player":[{"name":"Ashdi","id":1052}]}]}""",
                "/api/player/913/episodes" when uri.Query.Contains("skip=-1&") =>
                    """{"episodes":[{"id":19527,"episode":1}],"pagination":{"hasMore":true}}""",
                "/api/player/913/episodes" when uri.Query.Contains("skip=1&") =>
                    """{"episodes":[{"id":19528,"episode":2}],"pagination":{"hasMore":false}}""",
                "/api/player/19527/episode" => """{"videoUrl":"https://ashdi.vip/vod/1?player=animeon.club"}""",
                "/api/player/19528/episode" => """{"videoUrl":"https://ashdi.vip/vod/2?player=animeon.club"}""",
                "/vod/1" => "<h1>Плеєр недоступний для перегляду</h1>",
                "/vod/2" => """new Playerjs({file: "https://cdn.test/2.m3u8"})""",
                _ => throw new InvalidOperationException(uri.ToString())
            };
            return Task.FromResult(new HttpResponseMessage { Content = new StringContent(body) });
        }
    }
}
