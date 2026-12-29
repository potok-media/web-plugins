using Microsoft.Extensions.Caching.Memory;
using System.Text.Json.Serialization;

namespace OnlineBalancers.Providers;

public sealed class CollapsProvider(HttpClient http, IMemoryCache? cache = null)
    : EmbedHlsProvider(http, cache, "collaps", "Collaps", "https://api.luxembd.ws")
{
    private const string SearchToken = "eedefb541aeba871dcfc756e6b31c02e";

    public override async Task<IReadOnlyList<SourceItem>> SearchAsync(MediaQuery query, CancellationToken cancellationToken)
    {
        var direct = await base.SearchAsync(query, cancellationToken);
        var title = query.Title ?? query.OriginalTitle;
        if (direct.Count > 0 || query.GetNumericIdentifier(MediaIdentifierTypes.Kinopoisk) is > 0 ||
            !string.IsNullOrWhiteSpace(query.GetIdentifier(MediaIdentifierTypes.Imdb)) ||
            string.IsNullOrWhiteSpace(title))
            return direct;

        var url = $"https://api.bhcesh.me/list?token={SearchToken}&name={Uri.EscapeDataString(title)}";
        var result = await GetJsonAsync<SearchResult>(Get(url), cancellationToken);
        return (result.Results ?? []).Where(x => x.Id > 0).Select(x => new SourceItem(
            Id, Name, $"movie:{x.Id}", x.Name ?? x.OriginName ?? title, x.OriginName,
            x.Year is > 0 ? x.Year : null, x.Poster, "", null, query.Type == "movie" ? "movie" : "tv")).ToArray();
    }

    private sealed record SearchResult(Movie[]? Results);
    private sealed record Movie(int Id, string? Name, [property: JsonPropertyName("origin_name")] string? OriginName,
        int? Year, string? Poster);
}
