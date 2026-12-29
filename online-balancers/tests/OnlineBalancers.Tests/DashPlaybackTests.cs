using Microsoft.Extensions.Caching.Memory;
using OnlineBalancers;

public static class DashPlaybackTests
{
    public static async Task RunAsync()
    {
        const string manifest = "https://dash.akamaized.net/envivio/EnvivioDash3/manifest.mpd";
        const string alternate = "https://cdn.test/path/Manifest.MPD?sig=a%2Fb&fallback=x.m3u8";
        using var cache = new MemoryCache(new MemoryCacheOptions());
        var tickets = new StreamTicketService(cache);

        Task<PlaybackResponse> Resolve(ResolvedPlayback playback, StickyProxyRouter? router = null,
            string provider = "lift")
        {
            var registry = new ProviderRegistry([new Stub(provider, playback)]);
            var service = new PlaybackService(registry, tickets, router ?? StickyProxyRouter.Direct);
            var query = new MediaQuery("movie", "Movie", null, null, 2026, 10, null);
            return service.ResolveAsync(new PlaybackRequest(provider, "source", query, null, null, null, null),
                "https://plugin.test", "session", CancellationToken.None);
        }

        var result = await Resolve(new(manifest, Headers: new Dictionary<string, string>(),
            Variants: [new(alternate), new("https://cdn.test/video.mp4?file=x.mpd")]));
        if (result.StreamType != "dash" || result.StreamUrl != manifest || result.Variants![0].Url != alternate)
            throw new Exception("DASH playback must preserve the manifest base URL and query.");
        var qualities = result.Players!.Single().Voices.Single().Qualities;
        if (qualities[0].StreamType != "dash" || qualities[0].StreamUrl != alternate ||
            qualities[1].StreamType != "mp4" || !qualities[1].StreamUrl.StartsWith("https://plugin.test/stream/"))
            throw new Exception("DASH classification must use the path of each quality.");

        var other = await Resolve(new(manifest), provider: "other");
        if (!other.StreamUrl.StartsWith("https://plugin.test/stream/"))
            throw new Exception("Untrusted providers must not gain direct routing.");

        var proxy = new StickyProxyRouter(BalancerProxyCatalog.Parse("""
            balancers:
              lift:
                proxy:
                  enabled: true
                  urls: ["socks5://127.0.0.1:8001"]
            """));
        var headers = new Dictionary<string, string> { ["Referer"] = "https://example.test/" };
        await Reject(Resolve(new(manifest), proxy));
        await Reject(Resolve(new(manifest, Headers: headers)));
        await Reject(Resolve(new("http://cdn.test/manifest.mpd")));
        await Reject(Resolve(new("https://internal/manifest.mpd")));
        await Reject(Resolve(new("https://192.168.1.1/manifest.mpd")));
        await Reject(Resolve(new("https://user:password@cdn.test/manifest.mpd")));
        await Reject(Resolve(new(manifest, Players: [new("player", "Player",
            [new("voice", "Voice", [new(manifest)], headers)])])));
    }

    private static async Task Reject(Task<PlaybackResponse> response)
    {
        try { await response; }
        catch (ProviderException) { return; }
        throw new Exception("Unsafe DASH routing should have been rejected.");
    }

    private sealed class Stub(string id, ResolvedPlayback playback) : IOnlineProvider
    {
        public string Id => id;
        public string Name => id;
        public Task<IReadOnlyList<SourceItem>> SearchAsync(MediaQuery query, CancellationToken token) =>
            throw new NotSupportedException();
        public Task<EpisodesResult> GetEpisodesAsync(SourceSelection selection, CancellationToken token) =>
            throw new NotSupportedException();
        public Task<ResolvedPlayback> ResolveAsync(PlaybackSelection selection, CancellationToken token) =>
            Task.FromResult(playback);
    }
}
