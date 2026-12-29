using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.Extensions.Caching.Memory;

namespace OnlineBalancers.Providers;

// Static Playerjs responses only. No synthetic episodes or browser session replay.
// https://github.com/lampac-nextgen/lampac/tree/f8001bb0d76ca9314c9279b09129a39aab7ca3e6/Modules/OnlineRUS/Zetflix
public sealed class ZetflixProvider(HttpClient http, IMemoryCache? cache = null) : ProviderBase(http, cache), IOnlineProvider
{
    public string Id => "zetflix";
    public string Name => "Zetflix";

    public async Task<IReadOnlyList<SourceItem>> SearchAsync(MediaQuery query, CancellationToken cancellationToken)
    {
        var id = query.GetNumericIdentifier(MediaIdentifierTypes.Kinopoisk)?.ToString();
        if (id == null) return [];
        var tracks = await LoadAsync(id, query, 1, cancellationToken);
        if (tracks.Count == 0) return [];
        return [new(Id, Name, id, query.Title ?? query.OriginalTitle ?? id, query.OriginalTitle,
            query.Year, null, CatalogPlaylist.Variants(tracks[0].File)[0].Quality ?? "",
            tracks[0].Voice, query.Type == "tv" ? "tv" : "movie")];
    }

    public async Task<EpisodesResult> GetEpisodesAsync(SourceSelection selection, CancellationToken cancellationToken)
    {
        var all = new List<CatalogTrack>();
        // No season count in the static response. Stop if the server ignores the season parameter.
        var seen = new HashSet<string>();
        for (var season = 1; season <= (selection.Query.Type == "tv" ? 32 : 1); season++)
        {
            var tracks = await LoadAsync(selection.SourceId, selection.Query, season, cancellationToken);
            if (tracks.Count == 0 || !seen.Add(string.Join('\n', tracks.Select(t => t.File)))) break;
            all.AddRange(tracks);
        }
        return CatalogPlaylist.Episodes(all);
    }

    public async Task<ResolvedPlayback> ResolveAsync(PlaybackSelection selection, CancellationToken cancellationToken)
    {
        var tracks = await LoadAsync(selection.SourceId, selection.Query, selection.Season ?? 1, cancellationToken);
        return CatalogPlaylist.Playback(CatalogPlaylist.Select(tracks, selection));
    }

    private Task<List<CatalogTrack>> LoadAsync(string id, MediaQuery query, int season, CancellationToken token)
    {
        if (id != query.GetNumericIdentifier(MediaIdentifierTypes.Kinopoisk)?.ToString() || season < 1)
            throw new ProviderException("Invalid Zetflix source.");
        var tv = query.Type == "tv";
        var path = $"/iplayer/videodb.php?kp={id}" + (tv ? $"&season={season}" : "");
        return CachedAsync($"zetflix:{path}", TimeSpan.FromMinutes(5), async () =>
        {
            var host = await CachedAsync("zetflix:host", TimeSpan.FromMinutes(20), async () =>
            {
                var html = await GetStringAsync(Get("https://go.zet-flix.online/"), token);
                var domain = Regex.Match(html, "\"([a-z0-9-]+\\.zet-flix\\.online)\"\\);</script>").Groups[1].Value;
                if (domain.Length == 0) throw new ProviderException("Zetflix player host unavailable.");
                return "https://" + domain;
            });
            try
            {
                return Parse(await GetStringAsync(Get(host + path), token), tv, season);
            }
            catch (HttpRequestException ex) when (ex.StatusCode == HttpStatusCode.NotFound)
            {
                return new List<CatalogTrack>();
            }
        });
    }

    private static List<CatalogTrack> Parse(string html, bool tv, int season)
    {
        var tracks = new List<CatalogTrack>();
        var marker = Regex.Match(html, """\bfile"?\s*:\s*(?=\[|")""");
        if (!marker.Success) return tracks;
        var json = Regex.Replace(html[(marker.Index + marker.Length)..],
            @"([,{]\s*)(title|file|folder|comment)\s*:", "$1\"$2\":");
        try
        {
            var reader = new Utf8JsonReader(Encoding.UTF8.GetBytes(json), new JsonReaderOptions { AllowTrailingCommas = true });
            using var document = JsonDocument.ParseValue(ref reader);
            var root = document.RootElement;
            if (root.ValueKind == JsonValueKind.String && !tv) Add("Дубляж", 1, root.GetString());
            if (root.ValueKind != JsonValueKind.Array) return tracks;
            foreach (var voice in root.EnumerateArray())
            {
                var title = Text(voice, "title") ?? "Озвучка";
                if (!tv) Add(title, 1, Text(voice, "file"));
                else if (voice.ValueKind == JsonValueKind.Object && voice.TryGetProperty("folder", out var folder)
                    && folder.ValueKind == JsonValueKind.Array)
                {
                    foreach (var entry in folder.EnumerateArray())
                    {
                        var number = Regex.Match(Text(entry, "comment") ?? "", @"^\d+").Value;
                        if (int.TryParse(number, out var episode) && episode > 0)
                            Add(title, episode, Text(entry, "file"));
                    }
                }
            }
        }
        catch (JsonException) { return []; }
        return tracks;

        void Add(string voice, int episode, string? file)
        {
            if (CatalogPlaylist.Variants(file).Length != 0) tracks.Add(new(season, episode, voice, file));
        }

        static string? Text(JsonElement node, string key) =>
            node.ValueKind == JsonValueKind.Object && node.TryGetProperty(key, out var field)
            && field.ValueKind == JsonValueKind.String ? field.GetString() : null;
    }
}
