using System.Text.Json;
using OnlineBalancers;
using OnlineBalancers.Providers;

public static class AnimeGoMovieTests
{
    public static async Task RunAsync()
    {
        using var http = new HttpClient(new Pages());
        var provider = new AnimeGoProvider(http);
        var query = new MediaQuery("movie", "Movie", null, null, null, null, null);
        var episode = (await provider.GetEpisodesAsync(new("385", query), default)).Episodes.Single();
        var playback = await provider.ResolveAsync(new("385", query, 1, 1, null, episode.Locator), default);
        if (episode.Number != 1 || playback.Url != "https://cdn.test/movie.m3u8")
            throw new InvalidOperationException("Expected the inline movie player.");
    }

    private sealed class Pages : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken token)
        {
            const string content = """
                <div data-anime-player-episodes-total-value="1">
                    <button data-player="//aniboom.one/embed/movie" data-provider-slug="aniboom" data-translation-id="1" data-translation-title="Dub"></button>
                </div>
                """;
            var body = request.RequestUri!.AbsolutePath switch
            {
                "/player/385" => JsonSerializer.Serialize(new { data = new { content } }),
                "/embed/movie" => """<script>window.data={"hls":"{\"src\":\"//cdn.test/movie.m3u8\"}"};</script>""",
                _ => throw new InvalidOperationException(request.RequestUri.ToString())
            };
            return Task.FromResult(new HttpResponseMessage { Content = new StringContent(body) });
        }
    }
}
