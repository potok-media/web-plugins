using System.Text.RegularExpressions;
using Microsoft.Extensions.Caching.Memory;
using static OnlineBalancers.Providers.GeoParsing;

namespace OnlineBalancers.Providers;

public sealed class AsiaGeProvider(HttpClient http, IMemoryCache? cache = null) : ProviderBase(http, cache), IOnlineProvider
{
    private const string Host = "https://asia.com.ge";
    public string Id => "asiage";
    public string Name => "AsiaGe";

    public async Task<IReadOnlyList<SourceItem>> SearchAsync(MediaQuery query, CancellationToken cancellationToken)
    {
        var term = SearchTerm(query);
        if (query.Type != "tv" || term.Length == 0) return [];
        var html = await GetStringAsync(Get(DleSearch(Host, term), Host), cancellationToken);
        var results = new List<SourceItem>();
        foreach (var card in Cards(html, "movie-item"))
        {
            var path = GeoParsing.Path(Host, Text(card, """href=["']([^"']+\.html)["']"""));
            var title = Text(card, """class=["']mob-titl-3["']>\s*([^<]+)""");
            if (title.Length == 0)
                title = Text(card, """class=["']gb-filmisvidi-3["']>\s*([^<]+?)(?:\(<a|\(\s*\)|</div>)""");
            if (path != null && title.Length > 0)
                results.Add(new(Id, Name, path, title, null, Number(Text(card, @"/year/(\d{4})/")), null, "", Voice, "tv"));
        }
        return results.DistinctBy(x => x.SourceId).ToArray();
    }

    public async Task<EpisodesResult> GetEpisodesAsync(SourceSelection selection, CancellationToken cancellationToken) =>
        Episodes(Id, selection.SourceId, await LoadAsync(selection.SourceId, cancellationToken));

    public async Task<ResolvedPlayback> ResolveAsync(PlaybackSelection selection, CancellationToken cancellationToken)
    {
        var track = Select(await LoadAsync(selection.SourceId, cancellationToken), selection);
        return new(track.Url, Quality(track.Url), Voice);
    }

    private async Task<List<Track>> LoadAsync(string source, CancellationToken token)
    {
        var html = await GetStringAsync(Get(Page(Host, source), Host), token);
        var start = Regex.Match(html, @"\bfile\s*:\s*(?=\[)");
        if (!start.Success) throw new ProviderException("AsiaGe playlist missing.");
        var season = Number(Text(html, @"სეზონების რაოდენობა:</b>\s*(\d+)")) ?? 1;
        var tracks = new List<Track>();
        foreach (var item in Playlist(html[(start.Index + start.Length)..]))
        {
            if (Number(item.Title) is not int number) continue;
            var link = item.Download;
            if (string.IsNullOrWhiteSpace(link))
                link = Text(item.File ?? "", @"\{[^}]+\}([^;,]+)");
            if (!string.IsNullOrWhiteSpace(link))
                tracks.Add(new(season, number, item.Title!, Url(link)));
        }
        return tracks;
    }
}
