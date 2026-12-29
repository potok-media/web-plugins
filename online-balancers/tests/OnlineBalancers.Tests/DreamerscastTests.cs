using OnlineBalancers;
using OnlineBalancers.Providers;

public static class DreamerscastTests
{
    public static async Task RunAsync()
    {
        using var http = new HttpClient(new Handler());
        IOnlineProvider provider = new DreamerscastProvider(http);
        var query = new MediaQuery("tv", null, "A & B", null, null, null, null);
        Check(provider.Id == "dreamerscast", "Provider id");
        Check((await provider.SearchAsync(query with { OriginalTitle = null }, default)).Count == 0, "Empty query");
        var source = (await provider.SearchAsync(query, default)).Single();
        Check(source is { Title: "Тест", OriginalTitle: "Test 3rd Season", Year: 2025,
            Poster: "https://dreamerscast.com/img/test.jpg", MediaType: "tv" }, "Release metadata");
        var result = await provider.GetEpisodesAsync(new(source.SourceId, query), default);
        Check(result.Episodes is [{ Season: 3, Number: 3, Title: "3 серия" }, { Number: 4 }],
            "Decode Playerjs, skip non-HLS files and preserve episode numbers");
        var episode = result.Episodes[0];
        var selection = new PlaybackSelection(source.SourceId, query, 3, 3, null, episode.Audios.Single().Locator);
        var playback = await provider.ResolveAsync(selection, default);
        Check(playback is { Url: "https://cdn.test/hls/test.m3u8?a=1&b=2", Quality: "HLS", Headers: null },
            "Resolve the selected HLS file without impersonation");
        Check((await provider.ResolveAsync(selection with { Episode = 4, Locator = null }, default)).Url
            == "https://cdn.test/hls/4.m3u8", "Selection by episode");
        foreach (var invalid in new[] {
            selection with { Episode = 1, Locator = null }, selection with { Season = 2 },
            selection with { SourceId = "3|//other.test/release" },
            selection with { Locator = "https://other.test/hls/movie.m3u8" } })
        {
            try
            {
                await provider.ResolveAsync(invalid, default);
                throw new Exception("Invalid Dreamerscast selection accepted");
            }
            catch (ProviderException) { }
        }
        Check((await provider.GetEpisodesAsync(new("1|/broken", query), default)).Episodes.Count == 0,
            "Malformed player data");
    }

    private static void Check(bool success, string message)
    {
        if (!success) throw new Exception(message);
    }

    private sealed class Handler : HttpMessageHandler
    {
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken token)
        {
            Check(request.RequestUri!.GetLeftPart(UriPartial.Authority) == "https://dreamerscast.com" &&
                request.Headers.Referrer is null && !request.Headers.Contains("Origin") &&
                request.Headers.UserAgent.Count == 0, "Unexpected host or impersonation");
            if (request.Method == HttpMethod.Post)
            {
                Check(request.RequestUri.AbsolutePath == "/" &&
                    request.Headers.GetValues("X-Requested-With").Single() == "XMLHttpRequest" &&
                    await request.Content!.ReadAsStringAsync(token) == "search=A+%26+B&status=&pageSize=16&pageNumber=1",
                    "Search contract");
                return new() { Content = new StringContent("""
                    {"releases":[{"url":"/release/test","russian":"Тест","original":"Test 3rd Season",
                    "dateissue":2025,"image":"/img/test.jpg"},{"url":"//other.test/path","original":"Other"}]}
                    """, null, "application/json") };
            }
            // Synthetic #2 playlist: UTF-8 titles, two //...== inserts, trailing commas.
            var html = request.RequestUri.AbsolutePath switch
            {
                "/release/test" => """
                    new Playerjs("#2eyJmaWxlIjpb//YQ==eyJ0aXRsZSI6IjEg0YHQtdGA0LjRjyIsImZpbGUiOiJodHRwczovL2Nkbi50ZXN0L290aGVyLm1wNCJ9LHsidGl0bGUiOiIzINGB0LXRgNC40Y8iLCJmaWxlIjoiaHR0cHM6Ly9jZG4udGVzdC9maWxlLm1wNCBvciBodHRwczovL2Nkbi50ZXN0L2hscy90ZXN0Lm0zdTg/YT0xJmI9MjsifSx7InRpdGxlIjoiNCDRgdC10YDQuNGPIiwiZmlsZSI6Imh0dHBzOi8vY2RuLnRlc3QvaGxzLzQubTN1OCJ9//Yg==LF0sfQ==");
                    """,
                "/broken" => """Playerjs("#2!!!");""",
                _ => throw new Exception("Unexpected release request")
            };
            return new() { Content = new StringContent(html) };
        }
    }
}
