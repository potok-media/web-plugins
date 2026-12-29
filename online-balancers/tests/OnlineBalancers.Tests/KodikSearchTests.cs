using System.Net;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.Extensions.Caching.Memory;
using OnlineBalancers;
using OnlineBalancers.Providers;

public static class KodikSearchTests
{
    public static async Task RunAsync()
    {
        using var cache = new MemoryCache(new MemoryCacheOptions());
        var handler = new SearchHandler();
        using var http = new HttpClient(handler);
        var query = new MediaQuery("tv", "Блич", "Bleach", "tt0000001", 2022, null, null,
            [new("imdb_id", "tt0434665"), new("kp", "123456"), new("romaji", " Burīchi ")]);
        var provider = new KodikProvider(http, cache);
        var items = await provider.SearchAsync(query, default);
        Check(handler.Count == 5 && items.Select(x => x.SourceId).ToHashSet()
            .SetEquals(["imdb", "kp", "original", "ru", "romaji"]), "Expected five independent searches");
        Check(items.Count == 5 && items.Single(x => x.SourceId == "kp").Quality == "WEB-DL 1080p",
            "Duplicate IDs or incorrect API quality");
        Check(items.Single(x => x.SourceId == "ru").Quality == "", "Unknown quality must stay unknown");
        var episodes = await provider.GetEpisodesAsync(new("romaji", query), default);
        Check(episodes.Episodes.Single().Number == 3 && handler.Count == 5, "Episode lookup missed cache");
        var changed = await provider.SearchAsync(query with { Title = "Новое" }, default);
        Check(handler.Count == 6 && changed.Any(x => x.SourceId == "new") &&
            changed.All(x => x.SourceId != "ru"), "Stale localized title");

        var retry = new MediaQuery("tv", "test", " TEST ", "tt0000002", null, null, null);
        Check((await provider.SearchAsync(retry, default)).Single().SourceId == "test" && handler.Count == 8,
            "Partial failure discarded a match or repeated equivalent titles");
        Check((await provider.SearchAsync(retry, default)).Count == 2 && handler.Count == 9,
            "Failed lookup was cached");

        await new KodikProvider(http, cache).SearchAsync(query, default);
        Check(handler.Count == 9, "Repeated query missed the shared cache");
        var release = query with { Identifiers = [new("mal", "61987")] };
        var exact = await provider.SearchAsync(release, default);
        Check(exact.Count == 2 && exact.All(x => x.Title == "Записки аптекаря [ТВ-3, часть 1]" && x.MediaId == "mal:61987") &&
            handler.Count == 10, "A MAL release must select only its Kodik translations");
        var localized = release with { Title = "Монолог фармацевта 3", OriginalTitle = null };
        Check(SearchResultRanker.IsRelevant(localized, exact[0]) &&
            SearchResultRanker.FilterAndRank(localized, exact).Count == 2,
            "Localized titles must not hide a matching release in streamed or final results");
        Check(!SearchResultRanker.IsRelevant(localized, exact[0] with { MediaId = "mal:54492" }),
            "A different release must not bypass relevance checks");
        Check((await provider.GetEpisodesAsync(new(exact[0].SourceId, release), default))
            .Episodes.Single().Season == 3 && handler.Count == 10, "Selected release must survive episode lookup");
    }

    private static void Check(bool condition, string message)
    {
        if (!condition) throw new InvalidOperationException(message);
    }

    private sealed class SearchHandler : HttpMessageHandler
    {
        public int Count;
        private bool failed;

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken token)
        {
            Interlocked.Increment(ref Count);
            var args = QueryHelpers.ParseQuery(request.RequestUri!.Query);
            Check(!string.IsNullOrWhiteSpace(args["token"]) &&
                request.Headers.Referrer is null, "Expected built-in token and no third-party referrer");
            var filter = args.Single(x => x.Key is "title" or "kinopoisk_id" or "imdb_id" or "shikimori_id");
            var result = (filter.Key, filter.Value.ToString()) switch
            {
                ("shikimori_id", "61987") => """
                    {"id":"dub1","title":"Записки аптекаря [ТВ-3, часть 1]","shikimori_id":"61987","seasons":{"3":{"episodes":{"1":"//kodikplayer.com/video/1"}}}},
                    {"id":"dub2","title":"Записки аптекаря [ТВ-3, часть 1]","shikimori_id":"61987"},
                    {"id":"other","title":"Записки аптекаря [ТВ-1]","shikimori_id":"54492"}
                    """,
                ("imdb_id", "tt0434665") => """{"id":"imdb"}""",
                ("kinopoisk_id", "123456") => """{"id":"kp","quality":"WEB-DL 1080p"}""",
                ("title", "Bleach") => """{"id":"original"},{"id":"imdb"},{"id":" "}""",
                ("title", "Блич") => """{"id":"ru"}""",
                ("title", "Новое") => """{"id":"new"}""",
                ("title", "Burīchi") => """{"id":"romaji","seasons":{"1":{"episodes":{"3":"//kodikplayer.com/video/3"}}}}""",
                ("title", "TEST" or "test") => """{"id":"test"}""",
                ("imdb_id", "tt0000002") when failed => """{"id":"retry"}""",
                ("imdb_id", "tt0000002") => null,
                _ => throw new InvalidOperationException("Unexpected Kodik query")
            };
            if (result is null)
            {
                failed = true;
                return Task.FromResult(new HttpResponseMessage(HttpStatusCode.ServiceUnavailable));
            }
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent("{\"results\":[" + result + "]}")
            });
        }
    }
}
