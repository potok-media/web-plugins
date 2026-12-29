using OnlineBalancers;
using OnlineBalancers.Providers;

public static class AniLibertyMovieTests
{
    public static async Task RunAsync()
    {
        using var http = new HttpClient(new Releases());
        var provider = new AniLibertyProvider(http);
        var query = new MediaQuery("movie", "Твоё имя", null, null, 2016, null, null);
        var movie = (await provider.SearchAsync(query, default)).Single();
        if (movie is not { SourceId: "6826", MediaType: "movie", Quality: "" })
            throw new InvalidOperationException("Expected MOVIE without an advertised resolution.");

        var fallback = await provider.SearchAsync(query with { Title = "Другой запрос" }, default);
        if (fallback is not [{ MediaType: "movie", Quality: "" }, { MediaType: "tv", Quality: "" }])
            throw new InvalidOperationException("Search fallback lost release types or invented quality.");

        var selection = new PlaybackSelection(movie.SourceId, query, null, null, null, null);
        var playback = await provider.ResolveAsync(selection, default);
        if (playback is not { Url: "https://cdn.test/720.m3u8", Quality: "720p",
            Variants: [{ Quality: "720p" }, { Quality: "480p" }] })
            throw new InvalidOperationException("Expected only the available movie streams.");

        await Reject(selection with { Episode = 99 });
        await Reject(selection with { SourceId = "9542" });

        async Task Reject(PlaybackSelection request)
        {
            try { await provider.ResolveAsync(request, default); }
            catch (ProviderException) { return; }
            throw new InvalidOperationException("Unexpected fallback to an unrequested episode.");
        }
    }

    private sealed class Releases : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken token)
        {
            var json = request.RequestUri!.AbsolutePath switch
            {
                "/api/v1/app/search/releases" => """
                    [{"id":6826,"type":{"value":"MOVIE"},"name":{"main":"Твоё имя","english":"Kimi no Na wa"}},
                     {"id":9542,"type":{"value":"TV"},"name":{"main":"Фрирен","english":"Sousou no Frieren"}}]
                    """,
                "/api/v1/anime/releases/6826" => """
                    {"type":{"value":"MOVIE"},"episodes":[{"ordinal":1,"hls_1080":null,
                    "hls_720":"https://cdn.test/720.m3u8","hls_480":"https://cdn.test/480.m3u8"}]}
                    """,
                "/api/v1/anime/releases/9542" => """
                    {"type":{"value":"TV"},"episodes":[{"ordinal":1,"hls_720":"https://cdn.test/tv.m3u8"}]}
                    """,
                _ => throw new InvalidOperationException(request.RequestUri.AbsolutePath),
            };
            return Task.FromResult(new HttpResponseMessage { Content = new StringContent(json) });
        }
    }
}
