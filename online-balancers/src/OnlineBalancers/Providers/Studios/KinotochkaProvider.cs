using Microsoft.Extensions.Caching.Memory;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace OnlineBalancers.Providers;

public sealed class KinotochkaProvider(HttpClient http, IMemoryCache? cache = null)
    : StudioProvider(http, cache, "https://kinovibe.vip/")
{
    public override string Id => "kinotochka";
    public override string Name => "Kinotochka";

    private static int Season(Uri page) =>
        int.TryParse(Capture(page.AbsolutePath, @"-(\d+)-sezon"), out var season) ? season : 0;

    public override async Task<IReadOnlyList<SourceItem>> SearchAsync(MediaQuery query, CancellationToken cancellationToken)
    {
        var title = Titles(query.Title, query.OriginalTitle).FirstOrDefault();
        var results = new List<SourceItem>();
        void Add(Uri page, string label)
        {
            var season = Season(page);
            var type = season > 0 ? "tv" : "movie";
            if (query.Type is "movie" or "tv" && type != query.Type) return;
            results.Add(new(Id, Name, page.AbsolutePath, season > 0 ? $"{label} {season} сезон" : label,
                query.OriginalTitle, query.Year, null, "", null, type));
        }

        if (query.GetNumericIdentifier(MediaIdentifierTypes.Kinopoisk) is long kp)
        {
            var url = $"{Site}api/find-by-kinopoisk.php?kinopoisk={kp}";
            var rows = await GetJsonAsync<JsonElement>(Get(url, Site.AbsoluteUri), cancellationToken);
            if (rows.ValueKind == JsonValueKind.Array)
                foreach (var row in rows.EnumerateArray())
                    if (row.ValueKind == JsonValueKind.Object && row.TryGetProperty("url", out var link) &&
                        Page(link.ToString()) is { } page)
                        Add(page, title ?? (row.TryGetProperty("name", out var name) ? name.ToString() : page.AbsolutePath));
        }
        if (results.Count == 0 && title is not null && query.Type != "movie")
        {
            using var request = new HttpRequestMessage(HttpMethod.Post, new Uri(Site, "index.php?do=search"));
            request.Headers.Referrer = Site;
            request.Content = new FormUrlEncodedContent(new Dictionary<string, string>
            {
                ["do"] = "search", ["subaction"] = "search", ["search_start"] = "0",
                ["full_search"] = "0", ["result_from"] = "1", ["story"] = title
            });
            var html = await GetStringAsync(request, cancellationToken);
            foreach (var row in html.Split("sres-wrap clearfix").Skip(1))
            {
                var name = Text(Capture(row, @"<h2[^>]*>([^<]+?)\s+\d+\s+сезон\s+\(\d{4}\)"));
                if (Matches(name, title) && Page(Capture(row, """href=["']([^"']+\.html)["']""")) is { } page && Season(page) > 0)
                    Add(page, name);
            }
        }
        return results.DistinctBy(r => r.SourceId).ToArray();
    }

    protected override async Task<Entry[]> ReadAsync(Uri page, CancellationToken token)
    {
        var html = await GetStringAsync(Get(page.AbsoluteUri, Site.AbsoluteUri), token);
        var season = Season(page);
        if (season == 0)
        {
            var file = Capture(html, """\bid\s*:\s*["']playerjshd["']\s*,\s*file\s*:\s*["']([^"']+)""");
            var variants = Videos(file);
            return variants.Length == 0 ? [] : [new(1, 1, "Фильм", page.AbsoluteUri, variants)];
        }
        var path = Capture(html, """\bfile\s*:\s*["']([^"']+\.txt(?:\?[^"']*)?)["']""");
        if (path.Length == 0 || External(page, path) is not { } playlist) return [];
        var root = await GetJsonAsync<JsonElement>(Get(playlist.AbsoluteUri, page.AbsoluteUri), token);
        if (root.ValueKind != JsonValueKind.Object || !root.TryGetProperty("playlist", out var rows) ||
            rows.ValueKind != JsonValueKind.Array) return [];
        var entries = new List<Entry>();
        foreach (var row in rows.EnumerateArray())
        {
            if (row.ValueKind != JsonValueKind.Object || !row.TryGetProperty("comment", out var comment) ||
                !row.TryGetProperty("file", out var file)) continue;
            var title = Text(comment.ToString().Split('<')[0]);
            if (!int.TryParse(Capture(title, @"^(\d+)"), out var number)) continue;
            var videos = Videos(file.ToString());
            if (videos.Length > 0) entries.Add(new(season, number, title, page.AbsoluteUri, videos));
        }
        return entries.ToArray();
    }
}
