using System.Globalization;
using System.Text.RegularExpressions;
using Microsoft.Extensions.Caching.Memory;

namespace OnlineBalancers.Providers;

// API v1: https://github.com/lampac-nextgen/lampac/tree/main/Modules/OnlineAnime/Mikai
public sealed partial class MikaiProvider(HttpClient http, IMemoryCache? cache = null)
    : ProviderBase(http, cache), IOnlineProvider
{
    private const string Api = "https://api.mikai.me/v1/anime";
    public string Id => "mikai";
    public string Name => "Mikai";
    public ProviderDescriptor Descriptor => new(Id, Name, "anime");

    public async Task<IReadOnlyList<SourceItem>> SearchAsync(MediaQuery query, CancellationToken cancellationToken)
    {
        var title = string.IsNullOrWhiteSpace(query.Title) ? query.OriginalTitle : query.Title;
        if (string.IsNullOrWhiteSpace(title))
            return [];

        var url = $"{Api}/search?page=1&limit=24&sort=year&order=desc&name={Uri.EscapeDataString(title)}";
        var response = await CachedAsync($"mikai:search:{title}", TimeSpan.FromHours(4),
            () => GetJsonAsync<Response<Anime?[]>>(Get(url), cancellationToken));
        var results = new List<SourceItem>();
        foreach (var item in response.Result ?? [])
        {
            if (item is not { Id: > 0 }) continue;
            var names = item.Details?.Names;
            var name = new[] { names?.Name, names?.NameEnglish, names?.NameNative, item.Slug }
                .FirstOrDefault(s => !string.IsNullOrWhiteSpace(s));
            if (name is null) continue;
            var uid = item.Media?.PosterUid;
            results.Add(new SourceItem(Id, Name, item.Id.ToString(CultureInfo.InvariantCulture), name,
                names?.NameEnglish ?? names?.NameNative, item.Year > 0 ? item.Year : null,
                string.IsNullOrWhiteSpace(uid) ? null : $"https://images.mikai.me/poster/small/{Uri.EscapeDataString(uid)}.webp",
                "", null, query.Type == "movie" ? "movie" : "tv"));
        }
        return results;
    }

    public async Task<EpisodesResult> GetEpisodesAsync(SourceSelection selection, CancellationToken cancellationToken)
    {
        var release = await LoadAsync(selection.SourceId, cancellationToken);
        var episodes = release.Tracks.GroupBy(t => t.Number).OrderBy(g => g.Key).Select(group =>
        {
            var id = $"{Id}:{selection.SourceId}:{group.Key}";
            var audios = group.Select((track, i) => new AudioItem($"{id}:{i}", track.Voice,
                LocatorCodec.Encode(new Locator(track.Number, track.Player, track.Voice)))).ToArray();
            return new EpisodeItem(id, release.Season, group.Key, $"{group.Key} серия",
                audios[0].Name, null, audios, audios[0].Locator);
        }).ToArray();
        return new EpisodesResult(episodes, episodes.Length == 0 ? 0 : release.Season);
    }

    public async Task<ResolvedPlayback> ResolveAsync(PlaybackSelection selection, CancellationToken cancellationToken)
    {
        var locator = string.IsNullOrWhiteSpace(selection.Locator) ? null : LocatorCodec.Decode<Locator>(selection.Locator);
        var release = await LoadAsync(selection.SourceId, cancellationToken);
        // Only fetch links returned by Mikai. A client-supplied locator cannot specify a URL.
        var track = release.Tracks.FirstOrDefault(t => locator is null
            ? t.Number == selection.Episode && (string.IsNullOrWhiteSpace(selection.Voice) || t.Voice == selection.Voice)
            : t.Number == locator.Number && t.Player == locator.Player && t.Voice == locator.Voice)
            ?? throw new ProviderException("Mikai episode or voice was not found.");
        var html = await GetStringAsync(Get(track.Url), cancellationToken);
        var url = HlsFile().Match(html).Groups[1].Value;
        if (!Uri.TryCreate(url, UriKind.Absolute, out var stream) || stream.IsLoopback || stream.UserInfo.Length != 0)
            throw new ProviderException("Mikai ASHDI player did not return an HLS stream.");
        return new ResolvedPlayback(url, Voice: track.Voice);
    }

    private Task<Release> LoadAsync(string sourceId, CancellationToken cancellationToken)
    {
        if (!int.TryParse(sourceId, NumberStyles.None, CultureInfo.InvariantCulture, out var id) || id <= 0)
            throw new ProviderException("Invalid Mikai anime id.");

        return CachedAsync($"mikai:anime:{id}", TimeSpan.FromHours(2), async () =>
        {
            var response = await GetJsonAsync<Response<Anime>>(Get($"{Api}/{id}"), cancellationToken);
            var anime = response.Result ?? throw new ProviderException("Mikai anime was not found.");
            var tracks = new List<Track>();
            foreach (var (index, player) in (anime.Players ?? []).Index())
            {
                var provider = player?.Providers?.FirstOrDefault(p =>
                    string.Equals(p?.Name, "ASHDI", StringComparison.OrdinalIgnoreCase));
                if (provider?.Episodes is null) continue;
                var voice = player?.Team?.Name;
                var number = 0;
                foreach (var episode in provider.Episodes.OrderBy(e => e?.Number))
                {
                    if (episode is null || !Uri.TryCreate(episode.PlayLink, UriKind.Absolute, out var uri)
                        || uri.Scheme != Uri.UriSchemeHttps || !uri.IsDefaultPort || uri.UserInfo.Length != 0
                        || !(uri.Host == "ashdi.vip" || uri.Host.EndsWith(".ashdi.vip", StringComparison.OrdinalIgnoreCase)))
                        continue;
                    number++;
                    tracks.Add(new Track(episode.Number > 0 ? episode.Number : number, index,
                        string.IsNullOrWhiteSpace(voice) ? "ASHDI" : voice, uri.AbsoluteUri));
                }
            }
            return new Release(SeasonOf(anime), tracks);
        });
    }

    private static int SeasonOf(Anime anime)
    {
        var names = anime.Details?.Names;
        foreach (var text in new[] { anime.Slug, names?.Name, names?.NameNative, names?.NameEnglish })
            if (int.TryParse(SeasonPattern().Match(text ?? "").Groups[1].Value, out var season) && season > 0)
                return season;
        return 1;
    }

    [GeneratedRegex(@"(?<!\d)(\d{1,2})\s*-?\s*(?:сезон|sezon|season)\b", RegexOptions.IgnoreCase)]
    private static partial Regex SeasonPattern();

    // https://github.com/lampac-nextgen/lampac/blob/main/Modules/OnlineUKR/Ashdi/Controller.cs (Vod)
    [GeneratedRegex("""\bfile["']?\s*:\s*["'](https?://[^"'\s]+\.m3u8(?:\?[^"'\s]*)?)["']""", RegexOptions.IgnoreCase)]
    private static partial Regex HlsFile();

    private sealed record Release(int Season, List<Track> Tracks);
    private sealed record Track(int Number, int Player, string Voice, string Url);
    private sealed record Locator(int Number, int Player, string Voice);
    private sealed record Response<T>(T? Result);
    private sealed record Anime(int Id, int Year, string? Slug, Details? Details, Media? Media, Player?[]? Players);
    private sealed record Details(Names? Names);
    private sealed record Names(string? Name, string? NameEnglish, string? NameNative);
    private sealed record Media(string? PosterUid);
    private sealed record Player(Team? Team, VideoProvider?[]? Providers);
    private sealed record Team(string? Name);
    private sealed record VideoProvider(string? Name, Episode?[]? Episodes);
    private sealed record Episode(int Number, string? PlayLink);
}
