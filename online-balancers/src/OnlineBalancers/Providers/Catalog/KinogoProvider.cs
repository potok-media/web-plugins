using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.Extensions.Caching.Memory;

namespace OnlineBalancers.Providers;

// https://github.com/lampac-nextgen/lampac/tree/f8001bb0d76ca9314c9279b09129a39aab7ca3e6/Modules/OnlineRUS/Kinogo
public sealed class KinogoProvider(HttpClient http, IMemoryCache? cache = null) : ProviderBase(http, cache), IOnlineProvider
{
    private const string Site = "https://kinogo.luxury";
    public string Id => "kinogo";
    public string Name => "Kinogo";
    // Cross-site iframe origins require explicit trust from the host application.
    public IReadOnlySet<string> TrustedPlayerHosts { get; init; } = new HashSet<string>();

    public async Task<IReadOnlyList<SourceItem>> SearchAsync(MediaQuery query, CancellationToken cancellationToken)
    {
        var title = (string.IsNullOrWhiteSpace(query.Title) ? query.OriginalTitle : query.Title)?.Trim();
        if (string.IsNullOrEmpty(title) || title is "." or "..") return [];
        var html = await GetStringAsync(Get($"{Site}/search/{Uri.EscapeDataString(title)}"), cancellationToken);
        var sources = new List<SourceItem>();
        foreach (var row in Regex.Split(html, """<div id="[0-9]+" class="shortstory">""").Skip(1))
        {
            var block = row.Split("""<div class="shortstory__meta">""", 2)[0];
            var href = Regex.Match(block, """<a href="https?://kinogo\.luxury(/[^"#]+)""").Groups[1].Value;
            var name = WebUtility.HtmlDecode(Regex.Match(block, "<h2>([^<]+)</h2>").Groups[1].Value).Trim();
            if (!ValidPath(href) || name.Length == 0) continue;
            var year = Regex.Match(block, @"Год выпуска:</b><a[^>]*>(\d{4})").Groups[1].Value;
            var poster = Regex.Match(block, """<img\s+data-src="(/[^"]+)""").Groups[1].Value;
            sources.Add(new(Id, Name, href, name, null, int.TryParse(year, out var y) ? y : null,
                poster.Length > 0 ? Site + poster : null, "", null, query.Type == "tv" ? "tv" : "movie"));
        }
        return sources;
    }

    public async Task<EpisodesResult> GetEpisodesAsync(SourceSelection selection, CancellationToken cancellationToken) =>
        CatalogPlaylist.Episodes((await LoadAsync(selection.SourceId, cancellationToken)).Tracks);

    public async Task<ResolvedPlayback> ResolveAsync(PlaybackSelection selection, CancellationToken cancellationToken)
    {
        var (embed, tracks) = await LoadAsync(selection.SourceId, cancellationToken);
        var track = CatalogPlaylist.Select(tracks, selection);
        if (track.Data != null)
        {
            var request = new HttpRequestMessage(HttpMethod.Post, new Uri(embed, "/api/playlist/load"))
            {
                Content = new StringContent(JsonSerializer.Serialize(track.Data), Encoding.UTF8, "application/json")
            };
            var response = await GetJsonAsync<LoadResponse>(request, cancellationToken);
            if (response.Success == false) throw new ProviderException("Kinogo rejected playlist load.");
            track = track with { File = response.File ?? response.Data?.File };
        }
        return CatalogPlaylist.Playback(track);
    }

    private static bool ValidPath(string path) =>
        Regex.IsMatch(path, @"^/[\w-]+(?:/[\w-]+)*(?:\.html)?\z");

    private Task<Playlist> LoadAsync(string path, CancellationToken token)
    {
        if (!ValidPath(path)) throw new ProviderException("Invalid Kinogo source.");
        return CachedAsync($"kinogo:playlist:{path}", TimeSpan.FromMinutes(5), async () =>
        {
            var html = await GetStringAsync(Get(Site + path), token);
            var src = WebUtility.HtmlDecode(Regex.Match(html, """<iframe\s+[^>]*?data-src="([^"]+)""").Groups[1].Value);
            if (src.StartsWith("//")) src = "https:" + src;
            if (!Uri.TryCreate(src, UriKind.Absolute, out var embed) || embed.Scheme != "https" ||
                !embed.IsDefaultPort || embed.UserInfo.Length != 0 ||
                !(embed.Host == "kinogo.luxury" || embed.Host.EndsWith(".kinogo.luxury", StringComparison.Ordinal)
                    || TrustedPlayerHosts.Contains(embed.Host)))
                throw new ProviderException("Missing or untrusted Kinogo player.");
            var player = await GetStringAsync(Get(embed.AbsoluteUri), token);
            var encoded = Regex.Match(player, "\"file\"\\s*:\\s*(\"#2[^\"]+\")").Groups[1].Value;
            var tracks = new List<CatalogTrack>();
            foreach (var root in Decode(encoded))
            {
                if (root?.Folder == null)
                {
                    Add(root, 1, 1);
                    continue;
                }
                if (!Number(root.Title, out var season)) continue;
                foreach (var item in root.Folder)
                {
                    if (item == null || !Number(item.Title, out var episode)) continue;
                    if (item.Folder == null) Add(item, season, episode, useTitle: false);
                    else foreach (var voice in item.Folder) Add(voice, season, episode);
                }
            }
            return new Playlist(embed, tracks);

            void Add(Item? item, int season, int episode, bool useTitle = true)
            {
                if (item == null) return;
                var data = string.IsNullOrEmpty(item.Id) || string.IsNullOrEmpty(item.Data) ? null : item.Data;
                if (data == null && CatalogPlaylist.Variants(item.File).Length == 0) return;
                var voice = WebUtility.HtmlDecode(Regex.Replace(item.Title ?? "", "<[^>]+>", "")).Trim();
                tracks.Add(new(season, episode, useTitle && voice.Length > 0 ? voice : Name, item.File, data));
            }
        });
    }

    private static bool Number(string? title, out int n) =>
        int.TryParse(Regex.Match(title ?? "", @"(\d+)\s*$").Groups[1].Value, out n) && n > 0;

    // Playerjs #2: two decimal digits specify the separator between Base64 chunks.
    private static Item?[] Decode(string encoded)
    {
        if (encoded.Length == 0) return [];
        string value;
        try { value = JsonSerializer.Deserialize<string>(encoded) ?? ""; }
        catch (JsonException) { return []; }
        if (value.Length < 5 || !int.TryParse(value.AsSpan(2, 2), out var separator)) return [];
        var buffer = new StringBuilder();
        foreach (var chunk in value[4..].Split((char)separator))
        {
            if (chunk.Length <= 32) buffer.Append(chunk);
            else
            {
                var n = chunk[^1] - '0';
                if (n is < 0 or > 9) return [];
                buffer.Append(chunk, 2 * n, chunk.Length - 3 * n - 1).Append(chunk, 0, n);
            }
        }
        try
        {
            buffer.Append('=', (4 - buffer.Length % 4) % 4);
            return JsonSerializer.Deserialize<Item?[]>(Convert.FromBase64String(buffer.ToString()), JsonSerializerOptions.Web) ?? [];
        }
        catch (Exception ex) when (ex is FormatException or JsonException) { return []; }
    }

    private sealed record Playlist(Uri Embed, List<CatalogTrack> Tracks);
    private sealed record Item(string? Title, string? File, string? Id, string? Data, Item?[]? Folder);
    private sealed record LoadResponse(bool? Success, string? File, Item? Data);
}
