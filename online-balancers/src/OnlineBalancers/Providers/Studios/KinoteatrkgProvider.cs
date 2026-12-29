using Microsoft.Extensions.Caching.Memory;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace OnlineBalancers.Providers;

public sealed class KinoteatrkgProvider(HttpClient http, IMemoryCache? cache = null)
    : StudioProvider(http, cache, "https://kinoteatr.kg/")
{
    public override string Id => "kinoteatrkg";
    public override string Name => "Kinoteatr.kg";

    protected override bool IsPage(Uri page) => Regex.IsMatch(page.PathAndQuery, @"^/site/(view|mult)\?id=[0-9]+$");

    private sealed record Film(string Title, string Original, int? Year, bool HighFrameRate, Entry[] Entries);

    private async Task<(Uri Page, string Body)> FetchAsync(Uri page, CancellationToken token)
    {
        try
        {
            return (page, await GetStringAsync(Get(page.AbsoluteUri, Site.AbsoluteUri), token));
        }
        catch (HttpRequestException ex) when (ex.HttpRequestError is HttpRequestError.SecureConnectionError or HttpRequestError.NameResolutionError)
        {
            var canonical = new Uri("https://www.kinoteatr.kg/");
            var target = new Uri(canonical, page.PathAndQuery);
            return (target, await GetStringAsync(Get(target.AbsoluteUri, canonical.AbsoluteUri), token));
        }
    }

    public override async Task<IReadOnlyList<SourceItem>> SearchAsync(MediaQuery query, CancellationToken cancellationToken)
    {
        if (query.Type == "tv") return [];
        var titles = Titles(query.Title, query.OriginalTitle).ToArray();
        var seen = new HashSet<string>();
        foreach (var title in titles)
        {
            var term = Uri.EscapeDataString(title);
            foreach (var suggest in new[] { true, false })
            {
                var endpoint = suggest ? $"site/suggest?term={term}" : $"search?query={term}";
                var (_, body) = await FetchAsync(new Uri(Site, endpoint), cancellationToken);
                var paths = suggest ? Suggestions(body, title) : SearchLinks(body);
                var results = new List<SourceItem>();
                foreach (var path in paths.Where(seen.Add).Take(6))
                {
                    if (Page(path) is not { } page) continue;
                    var film = await LoadAsync(page, cancellationToken);
                    if (film.Entries.Length == 0 || (query.Year > 0 && film.Year > 0 && film.Year != query.Year) ||
                        !titles.Any(t => SameTitle(film.Title, t) || SameTitle(film.Original, t))) continue;
                    results.Add(new(Id, Name, path, film.Title, film.Original, film.Year, null,
                        film.HighFrameRate ? "60 FPS" : "", null, "movie"));
                }
                if (results.Count > 0) return results;
            }
        }
        return [];
    }

    private static bool SameTitle(string name, string title) =>
        Matches(Regex.Replace(name, @"\b60\s*fps\b", "", RegexOptions.IgnoreCase), title);

    private static IEnumerable<string> Suggestions(string body, string title)
    {
        JsonElement data;
        try { data = JsonElement.Parse(body); }
        catch (JsonException) { yield break; }
        if (data.ValueKind != JsonValueKind.Object) yield break;
        foreach (var (group, route) in new[] { ("films", "view"), ("mults", "mult") })
        {
            if (!data.TryGetProperty(group, out var rows) || rows.ValueKind != JsonValueKind.Array) continue;
            foreach (var row in rows.EnumerateArray())
                if (row.ValueKind == JsonValueKind.Object && row.TryGetProperty("id", out var id) &&
                    row.TryGetProperty("title", out var name) && SameTitle(Text(name.ToString()), title) &&
                    long.TryParse(id.ToString(), out var key) && key > 0)
                    yield return $"/site/{route}?id={key}";
        }
    }

    private static IEnumerable<string> SearchLinks(string html)
    {
        foreach (Match m in Regex.Matches(html, """href=["'][^"']*?(/site/(?:mult|view)\?id=\d+)["'&]""", RegexOptions.IgnoreCase))
            yield return m.Groups[1].Value;
    }

    protected override async Task<Entry[]> ReadAsync(Uri page, CancellationToken token) =>
        (await LoadAsync(page, token)).Entries;

    private Task<Film> LoadAsync(Uri page, CancellationToken token) =>
        CachedAsync($"{Id}:film:{page.PathAndQuery}", TimeSpan.FromMinutes(2), async () =>
        {
            var (actualPage, html) = await FetchAsync(page, token);
            var mult = page.AbsolutePath == "/site/mult";
            var heading = Capture(html, mult
                ? """<h2\b[^>]*text-danger[^>]*>([\s\S]*?)</h2>"""
                : @"<h1\b[^>]*>([\s\S]*?)</h1>");
            var title = Text(Regex.Replace(heading, @"<span\b[\s\S]*?</span>", "", RegexOptions.IgnoreCase));
            var original = Text(Capture(heading, @"<span[^>]*>([\s\S]*?)</span>"));
            var year = Capture(html, mult ? @"fa-camera-retro[\s\S]{0,100}?((?:19|20)\d{2})"
                : @"Год\s*</span>\s*<strong>\s*(\d{4})");
            var quality = Capture(html, @"Качество\s*</span>\s*<strong>([^<]+)");
            var fps = Regex.IsMatch(title + " " + quality, @"\b60\s*fps\b", RegexOptions.IgnoreCase);
            var entries = title.Length == 0 ? [] : await FindVideoAsync(html, actualPage, token);
            return new Film(title, original, int.TryParse(year, out var y) ? y : null, fps, entries);
        });

    private async Task<Entry[]> FindVideoAsync(string html, Uri page, CancellationToken token)
    {
        var start = html.IndexOf("kt-view-player-box", StringComparison.OrdinalIgnoreCase);
        var links = Regex.Matches(html, """(?:\bsrc\s*=\s*["']|["'](?=(?:https?:)?/))([^"']+?\.mp4(?:\?[^"']*)?)["']""", RegexOptions.IgnoreCase);
        foreach (var link in links.OrderByDescending(m => start >= 0 && m.Index >= start).Take(5))
        {
            var video = External(new Uri(page, "/"), link.Groups[1].Value);
            if (video is null || video.AbsolutePath.Contains("trailer", StringComparison.OrdinalIgnoreCase)) continue;
            using var request = Get(video.AbsoluteUri, page.AbsoluteUri);
            request.Headers.Range = new(0, 0);
            using var response = await Http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, token);
            if (response.IsSuccessStatusCode && response.Content.Headers.ContentType?.MediaType != "text/html")
                return [new(1, 1, "Фильм", page.AbsoluteUri, [new(video.AbsoluteUri)])];
        }
        return [];
    }
}
