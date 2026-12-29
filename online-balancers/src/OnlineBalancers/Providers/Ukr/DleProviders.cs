using System.Text.Json;
using Microsoft.Extensions.Caching.Memory;

namespace OnlineBalancers.Providers;

public abstract class UkrDleProvider(HttpClient http, IMemoryCache? cache, string name, string host)
    : UkrProvider(http, cache, name, host)
{
    protected override async Task<IReadOnlyList<SourceItem>> SearchCatalogAsync(string term, string type, CancellationToken token)
    {
        var bamboo = Id == "bamboo";
        var options = bamboo ? "" : "search_start=0&full_search=0&";
        var html = await GetStringAsync(Get($"{Root}index.php?do=search&subaction=search&{options}story={Uri.EscapeDataString(term)}"), token);
        var starts = Matches(html, bamboo ? """<li\b[^>]*class=["'][^"']*\bslide-item\b[^"']*["']""" :
            """<div\b[^>]*class=["'][^"']*\bgrid-items__item\b[^"']*["']""").ToArray();
        var items = new List<SourceItem>();
        for (var i = 0; i < starts.Length; i++)
        {
            var row = html[starts[i].Index..(i + 1 < starts.Length ? starts[i + 1].Index : html.Length)];
            var title = Read(row, bamboo ? @"<h6>\s*<a\b[^>]*>([^<]+)" :
                """<a\b[^>]*class=["'][^"']*\bitem__title\b[^"']*["'][^>]*>([^<]+)""");
            var link = Read(row, """\shref=["']([^"']+\.html)["']""");
            if (title.Length == 0 || !IsPage(link)) continue;
            var poster = Read(row, """\s(?:data-)?src=["'](/[^/"'][^"']*)["']""");
            items.Add(new(Id, Name, new Uri(Root, link).AbsolutePath, title, null,
                int.TryParse(Read(row, @"/year/(\d{4})/"), out var year) ? year : null,
                poster.Length == 0 ? null : new Uri(Root, poster).AbsoluteUri, "HLS", "UA", type));
        }
        return items.DistinctBy(i => i.SourceId).ToArray();
    }

    protected async Task<Track[]> PlayerAsync(string html, bool ashdi, CancellationToken token)
    {
        var frame = Matches(html, @"<iframe\b[^>]*>").Select(m => Attr(m.Value, "src"))
            .FirstOrDefault(src => Uri.TryCreate(src, UriKind.Absolute, out var u) && u.Scheme == "https" &&
                u.IsDefaultPort && u.UserInfo.Length == 0 && (ashdi ? u.Host == "ashdi.vip" :
                    u.Host.StartsWith("hdvbua.", StringComparison.Ordinal) && u.Host.Count(c => c == '.') == 1 &&
                    u.AbsolutePath.StartsWith("/embed/", StringComparison.Ordinal)));
        if (frame == null) return [];
        var player = await GetStringAsync(Get(frame), token);
        var file = Read(player, """\bfile\s*:\s*'([^']+)'""");
        if (file.Length == 0) file = Read(player, @"\bfile\s*:\s*""([^""]+)""");
        if (IsStream(file)) return [new(1, 1, "UA", file)];
        if (!file.StartsWith('[')) return [];

        using var doc = JsonDocument.Parse(file, new JsonDocumentOptions { AllowTrailingCommas = true });
        var tracks = new List<Track>();
        foreach (var outer in doc.RootElement.EnumerateArray())
        foreach (var inner in Folder(outer))
        {
            var season = Number(Title(ashdi ? inner : outer));
            var voice = Title(ashdi ? outer : inner);
            var index = 0;
            foreach (var episode in Folder(inner))
            {
                index++;
                if (episode.TryGetProperty("file", out var url) && IsStream(url.GetString()))
                    tracks.Add(new(season, Number(Title(episode), index), voice, url.GetString()));
            }
        }
        return tracks.ToArray();

        static string Title(JsonElement node) => node.TryGetProperty("title", out var t) ? t.GetString()?.Trim() ?? "UA" : "UA";
        static IEnumerable<JsonElement> Folder(JsonElement node) =>
            node.TryGetProperty("folder", out var f) && f.ValueKind == JsonValueKind.Array ? f.EnumerateArray() : [];
    }
}

public sealed class BamBooProvider(HttpClient http, IMemoryCache? cache = null)
    : UkrDleProvider(http, cache, "BamBoo", "https://bambooua.com")
{
    protected override async Task<Track[]> LoadAsync(string source, CancellationToken token)
    {
        var html = await PageAsync(source, token);
        var season = Number(Read(html, @"<title>[^<]*?(\d+)\s*сезон"));
        var tracks = new List<Track>();
        var voice = "UA";
        var index = 0;
        foreach (var node in Matches(html, @"<h3\b[^>]*>(.*?)</h3>|(<span\b[^>]*>)(.*?)</span>"))
        {
            if (node.Groups[1].Success)
            {
                voice = Read(node.Value, @"<h3\b[^>]*>([^<]+)");
                if (voice.Length == 0) voice = "UA";
                index = 0;
                continue;
            }
            var tag = node.Groups[2].Value;
            if (!Attr(tag, "class").Split(' ').Contains("play_me")) continue;
            var file = Attr(tag, "data-file");
            if (!IsStream(file)) continue;
            var title = Attr(tag, "data-title");
            if (title.Length == 0) title = Read(node.Groups[3].Value, @"<p\b[^>]*>([^<]+)");
            var numbered = Matches(title, @"сер[іи]я|episode|^\d+$").Any();
            index++;
            tracks.Add(new(season, numbered ? Number(title, index) : index, voice, file));
        }
        return tracks.ToArray();
    }
}

public sealed class UaKinoProvider(HttpClient http, IMemoryCache? cache = null)
    : UkrDleProvider(http, cache, "UaKino", "https://uakino.cx")
{
    protected override async Task<Track[]> LoadAsync(string source, CancellationToken token) =>
        await PlayerAsync(await PageAsync(source, token), false, token);
}

public sealed class KinoUkrProvider(HttpClient http, IMemoryCache? cache = null)
    : UkrDleProvider(http, cache, "KinoUkr", "https://kinoukr.com")
{
    // The public feed only lists recent additions. Share the page cache across search terms.
    private Task<string> DetailsAsync(string source, CancellationToken token) =>
        CachedAsync($"{Id}:page:{source}", TimeSpan.FromHours(4), () => PageAsync(source, token));

    protected override async Task<IReadOnlyList<SourceItem>> SearchCatalogAsync(string term, string type, CancellationToken token)
    {
        var home = await CachedAsync($"{Id}:home", TimeSpan.FromMinutes(30), () => GetStringAsync(Get($"{Root}home/"), token));
        var links = Matches(home, """<a\b[^>]*class=["']mask flex-col ps-link["'][^>]*>""")
            .Select(m => Attr(m.Value, "href")).Where(IsPage).Select(link => new Uri(Root, link).AbsolutePath)
            .Select(path => path.StartsWith("/home/", StringComparison.Ordinal) ? path : "/home" + path)
            .Distinct().Take(12);
        var items = new List<SourceItem>();
        foreach (var path in links)
        {
            string page;
            try { page = await DetailsAsync(path, token); }
            catch (HttpRequestException) { continue; }
            var title = Read(page, """<h1\b[^>]*itemprop=["']name["'][^>]*>([^<]+)""");
            var original = Read(page, """<div\b[^>]*class=["']foriginal["'][^>]*>([^<]+)""");
            if (!title.Contains(term, StringComparison.OrdinalIgnoreCase) && !original.Contains(term, StringComparison.OrdinalIgnoreCase)) continue;
            if (!page.Contains("https://ashdi.vip/", StringComparison.OrdinalIgnoreCase)) continue;
            items.Add(new(Id, Name, path, title.Length > 0 ? title : original, original,
                int.TryParse(Read(page, @"Рік:</span>\s*<a\b[^>]*>(\d{4})"), out var year) ? year : null,
                null, "HLS", "UA", type));
        }
        return items;
    }

    protected override async Task<Track[]> LoadAsync(string source, CancellationToken token) =>
        await PlayerAsync(await DetailsAsync(source, token), true, token);
}
