using OnlineBalancers;
using OnlineBalancers.Providers;

public static class MovieProviderRegressions
{
    public static async Task RunAsync()
    {
        var movie = new MediaQuery("movie", "Night of the Living Dead", null, null, 1968, null, null);
        using var rutube = new HttpClient(new Fixture("""
    {"results":[
      {"id":"11111111111111111111111111111111","title":"Night of the Living Dead","duration":5760},
      {"id":"22222222222222222222222222222222","title":"Night of the Living Dead Playthrough","duration":4000}
    ]}
    """));
        var results = await new RutubeMovieProvider(rutube).SearchAsync(movie, default);
        if (results is not [{ Title: "Night of the Living Dead" }])
            Fail("RUTUBE included a board game playthrough or lost the film");

        using var veo = new HttpClient(new Fixture("""
    [{"order":1,"season":{"order":1},"episodeVariants":[{"title":"Dub","filepath":"https://cdn.test/first.m3u8"}]},
     {"order":3,"season":{"order":2},"episodeVariants":[
       {"title":"Dub","filepath":"https://cdn.test/dub.m3u8"},
       {"title":"Original","filepath":"https://cdn.test/original.m3u8"}]}]
    """));
        using var nine = new HttpClient(new Fixture("""
    {"seasons":[{"season_number":2,"episodes":[{"episode_number":3,"media":[
      {"id":1,"translation":"Dub"},
      {"id":2,"translation":"Original","audio_tracks":[{"stream_path":"https://cdn.test/original.m3u8"}]}
    ]}]}]}
    """));
        await CheckEpisode(new VeoVeoProvider(veo), "42");
        await CheckEpisode(new NinePesoProvider(nine), "tv:42");

        async Task CheckEpisode(IOnlineProvider provider, string id)
        {
            var selection = new PlaybackSelection(id, movie with { Type = "tv" }, 2, 3, "Original", null);
            try
            {
                var playback = await provider.ResolveAsync(selection, default);
                if (playback.Url != "https://cdn.test/original.m3u8")
                    Fail($"{provider.Id}: wrong episode or voice without locator");
            }
            catch (ProviderException ex) { Fail($"{provider.Id}: {ex.Message}"); }
            try
            {
                await provider.ResolveAsync(selection with { Episode = 99 }, default);
                Fail($"{provider.Id}: played a different episode for a missing selection");
            }
            catch (ProviderException) { }
        }

        static void Fail(string message) => throw new InvalidOperationException(message);
    }

    sealed class Fixture(string body) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken token) =>
            Task.FromResult(new HttpResponseMessage { Content = new StringContent(body) });
    }
}
