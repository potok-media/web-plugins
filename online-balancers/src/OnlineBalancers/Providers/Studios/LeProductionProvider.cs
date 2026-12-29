using Microsoft.Extensions.Caching.Memory;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace OnlineBalancers.Providers;

public sealed class LeProductionProvider(HttpClient http, IMemoryCache? cache = null)
    : StudioProvider(http, cache, "https://www.le-production.tv/")
{
    public override string Id => "leproduction";
    public override string Name => "LeProduction";
    private static readonly Uri Online = new("https://www.le-production.online/");

    private async Task<(Uri Page, string Html)> FetchAsync(Uri page, CancellationToken token)
    {
        try { return (page, await GetStringAsync(Get(page.AbsoluteUri, Site.AbsoluteUri), token)); }
        catch (HttpRequestException ex) when (ex.HttpRequestError is HttpRequestError.SecureConnectionError or HttpRequestError.NameResolutionError)
        {
            var target = new Uri(Online, page.PathAndQuery);
            return (target, await GetStringAsync(Get(target.AbsoluteUri, Online.AbsoluteUri), token));
        }
    }

    public override async Task<IReadOnlyList<SourceItem>> SearchAsync(MediaQuery query, CancellationToken cancellationToken)
    {
        foreach (var term in Titles(query.OriginalTitle, query.Title))
        {
            var url = $"{Site}index.php?do=search&subaction=search&search_start=0&full_search=0&result_from=1&story={Uri.EscapeDataString(term)}";
            var (_, html) = await FetchAsync(new Uri(url), cancellationToken);
            var items = new List<SourceItem>();
            foreach (var card in Regex.Split(html, """<div\b[^>]*class=["']short-item["']""", RegexOptions.IgnoreCase).Skip(1))
            {
                var title = Text(Capture(card, @"<h3\b[^>]*>([\s\S]*?)</h3>"));
                var href = Capture(card, """href=["']([^"']+\.html)["']""");
                var page = Page(href.StartsWith(Online.AbsoluteUri, StringComparison.OrdinalIgnoreCase)
                    ? href[(Online.AbsoluteUri.Length - 1)..] : href);
                if (page is null || title.Length == 0) continue;
                var type = title.Contains("сезон", StringComparison.OrdinalIgnoreCase) ? "tv" : query.Type ?? "movie";
                items.Add(new(Id, Name, page.AbsolutePath, title, null, null, null, "", Name, type));
            }
            if (items.Count > 0) return items.DistinctBy(i => i.SourceId).ToArray();
        }
        return [];
    }

    protected override async Task<Entry[]> ReadAsync(Uri page, CancellationToken token)
    {
        var (actualPage, html) = await FetchAsync(page, token);
        foreach (Match frame in Regex.Matches(html, @"<iframe\b[^>]+>", RegexOptions.IgnoreCase))
        {
            var player = External(actualPage, Capture(frame.Value, """\bsrc=["']([^"']+)["']"""));
            if (player is null || (!player.AbsolutePath.StartsWith("/playlist_iframe/") &&
                Capture(frame.Value, """\bid=["'](omfg)["']""") == "")) continue;
            var body = await GetStringAsync(Get(player.AbsoluteUri, actualPage.AbsoluteUri), token);
            var file = Capture(body, @"\bfile\s*:\s*([\s\S]*?)\s*,\s*embed\s*:");
            if (!file.StartsWith('['))
            {
                var videos = Videos(file);
                if (videos.Length > 0) return [new(1, 1, "Фильм", player.AbsoluteUri, videos)];
                continue;
            }
            using var doc = JsonDocument.Parse(file, new JsonDocumentOptions { AllowTrailingCommas = true });
            var entries = new List<Entry>();
            var season = 1;
            foreach (var item in doc.RootElement.EnumerateArray())
            {
                if (!item.TryGetProperty("comment", out var comment) || !item.TryGetProperty("file", out var links)) continue;
                var title = Text(comment.ToString());
                if (int.TryParse(Capture(title, @"(\d+)\s*сезон"), out var s)) season = s;
                var code = Regex.Match(title, @"\bS(\d+)E(\d+)\b", RegexOptions.IgnoreCase);
                int episode;
                if (code.Success)
                {
                    if (!int.TryParse(code.Groups[1].Value, out season) ||
                        !int.TryParse(code.Groups[2].Value, out episode)) continue;
                }
                else if (!int.TryParse(Capture(title, @"(\d+)\s*серия"), out episode) &&
                         !int.TryParse(Capture(title, @"^Глава\s+(\d+)\b"), out episode)) continue;
                var videos = Videos(links.ToString());
                if (videos.Length > 0) entries.Add(new(season, episode, title, player.AbsoluteUri, videos));
            }
            return entries.ToArray();
        }
        return [];
    }
}
