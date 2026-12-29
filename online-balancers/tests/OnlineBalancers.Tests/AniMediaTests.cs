using OnlineBalancers;
using OnlineBalancers.Providers;

public static class AniMediaTests
{
    public static async Task RunAsync()
    {
        using var http = new HttpClient(new Pages());
        var provider = new AniMediaProvider(http);
        var query = new MediaQuery("tv", "Boruto", null, null, null, null, null);
        var episode = (await provider.GetEpisodesAsync(new("14-boruto.html", query), default)).Episodes.Single();
        var playback = await provider.ResolveAsync(new("14-boruto.html", query, 1, 1, null, episode.Locator), default);
        if (playback.Url != "https://a1.aser.pro/content/stream/show/001/hls/index.m3u8")
            throw new InvalidOperationException("Expected the original HLS URL passed to vodSource.");
    }

    private sealed class Pages : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken token)
        {
            var html = request.RequestUri!.AbsolutePath switch
            {
                "/14-boruto.html" => """<span data-vid="1" data-vlnk="https://aser.pro/vod/1"></span>""",
                "/vod/1" => """
                    var vodSource = (function (original) {
                        return Promise.resolve(original);
                    })("https:\/\/a1.aser.pro\/content\/stream\/show\/001\/hls\/index.m3u8");
                    vodReady(function (vodUrl) { new Playerjs({file: vodUrl}); });
                    """,
                _ => throw new InvalidOperationException(request.RequestUri.ToString())
            };
            return Task.FromResult(new HttpResponseMessage { Content = new StringContent(html) });
        }
    }
}
