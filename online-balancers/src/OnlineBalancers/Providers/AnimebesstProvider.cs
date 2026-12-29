using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.Extensions.Caching.Memory;

namespace OnlineBalancers.Providers;

public sealed class AnimebesstProvider(HttpClient http, IMemoryCache? cache = null)
    : ProviderBase(http, cache), IOnlineProvider
{
    private const string Host = "https://anime1.best";
    private sealed record Track(int Number, string Voice, string Player)
    {
        public string Locator => LocatorCodec.Encode(new { Number, Voice });
    }

    public string Id => "animebesst";
    public string Name => "Animebesst";
    public ProviderDescriptor Descriptor => new(Id, Name, "anime");

    public async Task<IReadOnlyList<SourceItem>> SearchAsync(MediaQuery query, CancellationToken cancellationToken)
    {
        var title = (string.IsNullOrWhiteSpace(query.Title) ? query.OriginalTitle : query.Title)?.Trim();
        if (string.IsNullOrEmpty(title)) return [];
        var type = string.Equals(query.Type, "movie", StringComparison.OrdinalIgnoreCase) ? "movie" : "tv";
        return await CachedAsync<IReadOnlyList<SourceItem>>($"{Id}:search:{type}:{title}", TimeSpan.FromHours(4), async () =>
        {
            var request = new HttpRequestMessage(HttpMethod.Post, $"{Host}/index.php?do=search")
            {
                Content = new FormUrlEncodedContent(new Dictionary<string, string>
                {
                    ["do"] = "search", ["subaction"] = "search", ["search_start"] = "0",
                    ["full_search"] = "0", ["result_from"] = "1", ["story"] = title
                })
            };
            var html = await GetStringAsync(request, cancellationToken);
            var items = new List<SourceItem>();
            var main = html.Split("id=\"sidebar\"", 2)[0];
            foreach (var card in main.Split("class=\"shortstory-listab\"").Skip(1))
            {
                if (card.Contains("Новости")) continue;
                var match = Regex.Match(card, """class="shortstory-listab-title">\s*<a href="([^"]+)">([^<]+)</a>""");
                var page = WebUtility.HtmlDecode(match.Groups[1].Value);
                if (!IsRelease(page)) continue;
                var name = WebUtility.HtmlDecode(match.Groups[2].Value).Trim();
                if (name.Length == 0) continue;
                var season = Regex.Match(name, @"(\d+)\s+сезон", RegexOptions.IgnoreCase).Groups[1].Value;
                var year = Regex.Match(card, @">(\d{4})</a>").Groups[1].Value;
                var image = WebUtility.HtmlDecode(Regex.Match(card, """<img[^>]*\bdata-src="([^"]+)""").Groups[1].Value);
                var poster = image.Length > 0 && Uri.TryCreate(new Uri(Host), image, out var uri) &&
                    uri.Scheme is "http" or "https" ? uri.AbsoluteUri : null;
                items.Add(new SourceItem(Id, Name, $"{(int.TryParse(season, out var s) && s > 0 ? s : 1)}|{page}",
                    name, null, int.TryParse(year, out var y) ? y : null, poster, "HLS", null, type));
            }
            return items;
        });
    }

    public async Task<EpisodesResult> GetEpisodesAsync(SourceSelection selection, CancellationToken cancellationToken)
    {
        var (season, tracks) = await PlaylistAsync(selection.SourceId, cancellationToken);
        var episodes = new List<EpisodeItem>();
        foreach (var group in tracks.GroupBy(t => t.Number).OrderBy(g => g.Key))
        {
            var audios = group.Select(t => new AudioItem(t.Locator, t.Voice, t.Locator)).ToArray();
            episodes.Add(new EpisodeItem($"{Id}:{selection.SourceId}:{group.Key}", season, group.Key,
                $"{group.Key} серия", audios[0].Name, null, audios, audios[0].Locator));
        }
        return new EpisodesResult(episodes, episodes.Count == 0 ? 0 : season);
    }

    public async Task<ResolvedPlayback> ResolveAsync(PlaybackSelection selection, CancellationToken cancellationToken)
    {
        // Only the release page supplies player URLs. A client locator selects a listed track.
        var (season, tracks) = await PlaylistAsync(selection.SourceId, cancellationToken);
        if (selection.Season is not null && selection.Season != season)
            throw new ProviderException("Animebesst season not found.");
        var track = tracks.FirstOrDefault(t =>
            (selection.Episode is null || t.Number == selection.Episode) &&
            (!string.IsNullOrWhiteSpace(selection.Locator)
                ? t.Locator == selection.Locator
                : string.IsNullOrWhiteSpace(selection.Voice) || t.Voice == selection.Voice))
            ?? throw new ProviderException("Animebesst track not found.");
        var player = await GetStringAsync(Get(track.Player), cancellationToken);
        var file = Regex.Match(player, """\bfile\s*:\s*["']([^"']+)["']""").Groups[1].Value.Replace(@"\/", "/");
        if (!TryUrl(file, out var stream) || !stream.AbsolutePath.EndsWith(".m3u8", StringComparison.OrdinalIgnoreCase))
            throw new ProviderException("Animebesst player did not return HLS.");
        return new ResolvedPlayback(stream.AbsoluteUri, "HLS", track.Voice);
    }

    private static bool IsRelease(string value) =>
        value.StartsWith(Host + "/", StringComparison.Ordinal) &&
            Uri.TryCreate(value, UriKind.Absolute, out var uri) &&
            uri.AbsolutePath.EndsWith(".html", StringComparison.Ordinal) && uri.Query == "" && uri.Fragment == "";

    private async Task<(int Season, Track[] Tracks)> PlaylistAsync(string sourceId, CancellationToken token)
    {
        var parts = sourceId.Split('|', 2);
        if (parts.Length != 2 || !int.TryParse(parts[0], out var season) || season < 1 || !IsRelease(parts[1]))
            throw new ProviderException("Invalid Animebesst release.");
        var page = parts[1];
        var tracks = await CachedAsync($"{Id}:playlist:{page}", TimeSpan.FromHours(1), async () =>
        {
            var html = await GetStringAsync(Get(page), token);
            return ParseTracks(html);
        });
        return (season, tracks);
    }

    private static Track[] ParseTracks(string html)
    {
        var start = Regex.Match(html, @"\bvar\s+videoList\s*=\s*");
        if (!start.Success) return [];
        try
        {
            var reader = new Utf8JsonReader(Encoding.UTF8.GetBytes(html[(start.Index + start.Length)..]));
            using var doc = JsonDocument.ParseValue(ref reader);
            if (doc.RootElement.ValueKind != JsonValueKind.Array) return [];
            var tracks = new List<Track>();
            foreach (var item in doc.RootElement.EnumerateArray())
            {
                if (item.ValueKind != JsonValueKind.Object || !item.TryGetProperty("id", out var id) ||
                    !item.TryGetProperty("link", out var link) || !TryUrl(link.ToString(), out var player)) continue;
                var parts = id.ToString().Split(' ', 2, StringSplitOptions.TrimEntries);
                if (!int.TryParse(parts[0], out var number) || number < 1) continue;
                var voice = parts.Length == 2 ? parts[1].Trim('(', ')') : "";
                tracks.Add(new Track(number, voice.Length == 0 ? "Animebesst" : voice, player.AbsoluteUri));
            }
            return tracks.DistinctBy(t => (t.Number, t.Voice)).ToArray();
        }
        catch (JsonException)
        {
            throw new ProviderException("Invalid Animebesst playlist.");
        }
    }

    private static bool TryUrl(string value, [System.Diagnostics.CodeAnalysis.NotNullWhen(true)] out Uri? uri) =>
        Uri.TryCreate(value.StartsWith("//", StringComparison.Ordinal) ? "https:" + value : value, UriKind.Absolute, out uri)
        && uri.Scheme is "http" or "https" && uri.IsDefaultPort && uri.UserInfo.Length == 0
        && uri.HostNameType == UriHostNameType.Dns && uri.Host.Contains('.') && !uri.IsLoopback;
}
