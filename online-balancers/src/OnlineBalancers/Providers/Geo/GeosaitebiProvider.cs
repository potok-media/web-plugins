using Microsoft.Extensions.Caching.Memory;
using static OnlineBalancers.Providers.GeoParsing;

namespace OnlineBalancers.Providers;

public sealed class GeosaitebiProvider(HttpClient http, IMemoryCache? cache = null) : ProviderBase(http, cache), IOnlineProvider
{
    private const string Host = "https://geosaitebi.tv";
    public string Id => "geosaitebi";
    public string Name => "Geosaitebi";
    public ProviderDescriptor Descriptor => new(Id, Name, "movies");

    public async Task<IReadOnlyList<SourceItem>> SearchAsync(MediaQuery query, CancellationToken cancellationToken)
    {
        var term = SearchTerm(query);
        if (query.Type == "tv" || term.Length == 0) return [];
        var html = await ReadPageAsync(DleSearch(Host, term), cancellationToken);
        var results = new List<SourceItem>();
        foreach (var card in Cards(html, "tu-cat-6"))
        {
            var heading = Text(card, """class=["']tu-cat-16["']>\s*(<a\b[^>]*>[^<]+)""");
            var path = GeoParsing.Path(Host, Text(heading, """href=["']([^"']+)"""));
            var title = Text(heading, @">([^<]+)");
            if (path != null && title.Length > 0)
                results.Add(new(Id, Name, path, title, null, Number(Text(card, """class=["']w-v-d-2["']>(\d{4})""")),
                    null, "HLS", Voice, "movie"));
        }
        return results.DistinctBy(x => x.SourceId).ToArray();
    }

    public Task<EpisodesResult> GetEpisodesAsync(SourceSelection selection, CancellationToken cancellationToken) =>
        Task.FromResult(new EpisodesResult([], 0));

    public async Task<ResolvedPlayback> ResolveAsync(PlaybackSelection selection, CancellationToken cancellationToken)
    {
        var url = FileUrl(await ReadPageAsync(Page(Host, selection.SourceId), cancellationToken));
        return new(url, Quality(url), Voice, new Dictionary<string, string> { ["Origin"] = Host, ["Referer"] = Host + "/" });
    }

    private async Task<string> ReadPageAsync(string url, CancellationToken token)
    {
        using var request = Get(url, Host);
        using var response = await Http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, token);
        response.EnsureSuccessStatusCode();
        if (response.RequestMessage?.RequestUri is { } final && final.GetLeftPart(UriPartial.Authority) != Host)
            throw new ProviderException("Geosaitebi redirected to another site.");
        return await response.Content.ReadAsStringAsync(token);
    }
}
