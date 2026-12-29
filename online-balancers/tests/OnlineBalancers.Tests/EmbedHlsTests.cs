using OnlineBalancers;
using OnlineBalancers.Providers;

public static class EmbedHlsTests
{
    public static async Task RunAsync()
    {
        using var http = new HttpClient(new Handler());
        foreach (IOnlineProvider provider in new IOnlineProvider[] { new LiftProvider(http), new CollapsProvider(http) })
        {
            var query = new MediaQuery("tv", "Series", null, null, null, null, 5401195);
            var source = (await provider.SearchAsync(query, default)).Single();
            Check(source.Quality == "720p", "Search must use the first available episode's manifest");
            var episodes = await provider.GetEpisodesAsync(new(source.SourceId, query), default);
            var episode = episodes.Episodes.Single();
            Check(episode.Season == 1 && episode.Number == 2, "Blocked items must be hidden");
            var selection = new PlaybackSelection(source.SourceId, query, 1, 2, null, episode.Locator);
            var playback = await provider.ResolveAsync(selection, default);
            Check(playback.Headers is null && playback.Url == Master && playback.Quality == "720p", "Direct adaptive playback");
            Check(playback.Variants is [
                { Quality: "720p", Url: Master + "&resolutionFilter=1280x720" },
                { Quality: "360p", Url: Master + "&resolutionFilter=640x360" }
            ], "Keep audio groups and deduplicate failover variants");

            foreach (var blocked in new[] { selection with { Episode = 1, Locator = null }, selection with { Season = 2 } })
            {
                try
                {
                    await provider.ResolveAsync(blocked, default);
                    throw new Exception("Blocked selection must not play another episode");
                }
                catch (ProviderException) { }
            }

            Check((await provider.SearchAsync(query with { KinopoiskId = 42 }, default)).Count == 0, "Entire series blocked");
            Check((await provider.SearchAsync(query with { KinopoiskId = null, Title = null }, default)).Count == 0,
                "Empty queries must not call the title API");
            var movie = await provider.ResolveAsync(new("kp:7", query, null, null, null, null), default);
            Check(movie.Url == "https://cdn.test/movie.m3u8" && movie.Quality == "HLS" &&
                movie.Variants is not { Count: > 0 }, "Media playlist has no known resolution");
            var dash = await provider.ResolveAsync(new("kp:8", query, null, null, null, null), default);
            Check(dash.Variants is [{ Quality: "HLS" }, { Url: "https://cdn.test/film.mpd", Quality: "DASH AV1 ≤1080p" }],
                "Keep HLS as default alongside a verified adaptive DASH stream");
            var noCors = await provider.ResolveAsync(new("kp:9", query, null, null, null, null), default);
            Check(noCors.Variants is not { Count: > 0 }, "Do not offer inaccessible DASH streams");
        }
    }

    private const string Master = "https://cdn.test/master.m3u8?a=1&b=2";

    private static void Check(bool success, string message)
    {
        if (!success) throw new Exception(message);
    }

    private sealed class Handler : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken token)
        {
            Check(!request.Headers.Contains("Origin") && request.Headers.Referrer is null &&
                request.Headers.UserAgent.Count == 0, "Unexpected site or browser impersonation");
            var uri = request.RequestUri!;
            var body = uri.PathAndQuery switch
            {
                "/embed/kp/5401195" => """
                    makePlayer({playlist:{seasons: [
                        {"season":2,"blocked":true,"episodes":[{"episode":"2","hls":"https://cdn.test/blocked.m3u8"}]},
                        {"season":1,"blocked":false,"episodes":[
                            {"episode":"1","blocked":true,"hls":"https://cdn.test/blocked.m3u8"},
                            {"episode":"2","hls":"https://cdn.test/master.m3u8?a=1\u0026b=2"},
                            {"episode":"3","hls":""}
                        ]}
                    ]}});
                    """,
                "/embed/kp/42" => """makePlayer({seasons: [{"season":1,"blocked":true,"episodes":[]}]});""",
                "/embed/kp/7" => """makePlayer({source: {hls: "https://cdn.test/movie.m3u8"}});""",
                "/embed/kp/8" => """makePlayer({source: {hls: "https://cdn.test/movie.m3u8", dasha: "https://cdn.test/film.mpd"}});""",
                "/embed/kp/9" => """makePlayer({source: {hls: "https://cdn.test/movie.m3u8", dash: "https://cdn.test/private.mpd"}});""",
                "/film.mpd" or "/private.mpd" => """
                    <MPD xmlns="urn:mpeg:dash:schema:mpd:2011"><Period><AdaptationSet contentType="video">
                    <Representation codecs="av01.0.08M.08" height="486"/><Representation codecs="av01.0.08M.08" height="1080"/>
                    </AdaptationSet></Period></MPD>
                    """,
                "/movie.m3u8" => "#EXTM3U\n#EXTINF:4,\nsegment.ts",
                "/master.m3u8?a=1&b=2" => """
                    #EXTM3U
                    #EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="audio",URI="audio.m3u8"
                    #EXT-X-STREAM-INF:BANDWIDTH=400000,RESOLUTION=640x360,AUDIO="audio"
                    low.m3u8
                    #EXT-X-STREAM-INF:CODECS="avc1,mp4a",RESOLUTION=1280x720,AUDIO="audio"
                    high.m3u8
                    #EXT-X-STREAM-INF:RESOLUTION=1280x720,AUDIO="audio"
                    backup.m3u8
                    #EXT-X-STREAM-INF:RESOLUTION=3840x2160
                    """,
                _ => throw new Exception($"Unexpected request: {uri}")
            };
            var response = new HttpResponseMessage { Content = new StringContent(body) };
            if (uri.AbsolutePath == "/film.mpd") response.Headers.Add("Access-Control-Allow-Origin", "*");
            return Task.FromResult(response);
        }
    }
}
