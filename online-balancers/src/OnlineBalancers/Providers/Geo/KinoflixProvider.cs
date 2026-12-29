using Microsoft.Extensions.Caching.Memory;
using static OnlineBalancers.Providers.GeoParsing;

namespace OnlineBalancers.Providers;

public sealed class KinoflixProvider(HttpClient http, IMemoryCache? cache = null) : ProviderBase(http, cache), IOnlineProvider
{
    private const string Host = "https://kinoflix.tv";
    public string Id => "kinoflix";
    public string Name => "Kinoflix";

    public async Task<IReadOnlyList<SourceItem>> SearchAsync(MediaQuery query, CancellationToken cancellationToken)
    {
        var term = SearchTerm(query);
        if (term.Length == 0) return [];
        var html = await GetStringAsync(Get($"{Host}/filter-movies?type=search&search={term}", Host), cancellationToken);
        var results = new List<SourceItem>();
        foreach (var card in Cards(html, "filter_cols"))
        {
            var heading = Cards(card, "popular-card__title").FirstOrDefault();
            if (heading == null) continue;
            var path = GeoParsing.Path(Host, Text(heading, """href=["']([^"'#]+)"""));
            var title = Text(heading, @"<p>([^<]+)</p>");
            var original = Text(heading, @"<span>([^<]+)</span>");
            var year = Number(Text(card, """class=["']year["']>(\d{4})"""));
            var poster = Text(card, """<img\s+(?:data-)?src=["']([^"']+)""");
            if (path != null && title.Length > 0)
                results.Add(new(Id, Name, path, title, original, year, poster.Length > 0 ? poster : null,
                    "HLS", Voice, query.Type == "tv" ? "tv" : "movie"));
        }
        return results.DistinctBy(x => x.SourceId).ToArray();
    }

    public async Task<EpisodesResult> GetEpisodesAsync(SourceSelection selection, CancellationToken cancellationToken)
    {
        var (tracks, _) = await LoadAsync(selection.SourceId, cancellationToken);
        return Episodes(Id, selection.SourceId, tracks);
    }

    public async Task<ResolvedPlayback> ResolveAsync(PlaybackSelection selection, CancellationToken cancellationToken)
    {
        var (tracks, referer) = await LoadAsync(selection.SourceId, cancellationToken);
        var track = tracks.FirstOrDefault() is { Season: 0 } film && selection.Episode == null
            ? film : Select(tracks, selection);
        return new(track.Url, Quality(track.Url), Voice, new Dictionary<string, string> { ["Referer"] = referer });
    }

    private async Task<(List<Track>, string)> LoadAsync(string source, CancellationToken token)
    {
        var page = Page(Host, source);
        var html = await GetStringAsync(Get(page, Host), token);
        var frame = Url(Text(html, """<iframe\b[^>]*\bsrc=["']([^"']+)"""));
        var wrapper = await GetStringAsync(Get(frame, page), token);
        var embed = Url(Text(wrapper, """<iframe\b(?=[^>]*\bid=["'][a-z]+_embed["'])[^>]*\bsrc=["']([^"']+)"""));
        var player = await GetStringAsync(Get(embed, frame), token);
        var json = await GetStringAsync(Get(FileUrl(player), embed), token);
        var tracks = new List<Track>();
        foreach (var item in Playlist(json))
        {
            if (item.Folder == null)
            {
                if (!string.IsNullOrWhiteSpace(item.File))
                    tracks.Add(new(0, 0, item.Title ?? Name, Url(item.File)));
                continue;
            }
            if (Number(item.Title) is not int season) continue;
            foreach (var episode in item.Folder.OfType<Entry>())
                if (Number(episode.Title) is int number && !string.IsNullOrWhiteSpace(episode.File))
                    tracks.Add(new(season, number, episode.Title!, Url(episode.File)));
        }
        return (tracks, embed);
    }
}
