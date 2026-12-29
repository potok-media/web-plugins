using System.Net;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using Microsoft.Extensions.Caching.Memory;

namespace OnlineBalancers.Providers;

/// <summary>
/// LordFilm (gv.lordfilm5.pro) — RU movies/series via the Datavex or Nextembed player, ported from
/// the lampac LordFilm module. DLE search on /search-result/, the embed id from the title
/// page, and the player's JS config: <c>source:</c> for movies or <c>playlist:</c>
/// for series. Keep the HLS master intact for adaptive video and separate audio.
/// </summary>
public sealed class LordFilmProvider(HttpClient http, IMemoryCache? cache = null, BalancerProxyCatalog? routes = null)
    : ProviderBase(http, cache), IOnlineProvider
{
    private const string Host = "https://gv.lordfilm5.pro";
    private const string LegacyReferer = "https://api.nextembed.ws/";
    private const string DatavexReferer = "https://api.datavex.ws/";

    public string Id => "lordfilm";
    public string Name => "LordFilm";
    public ProviderDescriptor Descriptor => new(Id, Name, "movies", Slow: true);

    public Task<IReadOnlyList<SourceItem>> SearchAsync(MediaQuery query, CancellationToken cancellationToken)
    {
        var title = query.Title ?? query.OriginalTitle;
        if (string.IsNullOrWhiteSpace(title))
            return Task.FromResult<IReadOnlyList<SourceItem>>([]);

        return CachedAsync<IReadOnlyList<SourceItem>>(
            $"lordfilm:search:{query.Type}:{title}",
            TimeSpan.FromHours(4),
            async () =>
            {
                var html = await SiteAsync($"{Host}/search-result/", title, cancellationToken);
                if (string.IsNullOrEmpty(html))
                    return [];

                var mediaType = string.Equals(query.Type, "movie", StringComparison.OrdinalIgnoreCase) ? "movie" : "tv";
                var items = new List<SourceItem>();
                foreach (var block in Regex.Split(html, "<div class=\"th-item\">").Skip(1))
                {
                    var href = Regex.Match(block, "class=\"th-in[^\"]*\"\\s+href=\"(https?://[^\"]+)\"");
                    if (!href.Success)
                        continue;
                    var name = Regex.Match(block, "class=\"th-title\">([^<]*)</div>");
                    var year = Regex.Match(block, "class=\"th-series\">([^<]*)</div>");
                    var poster = Regex.Match(block, "<img[^>]+src=\"([^\"]+)\"");
                    items.Add(new SourceItem(
                        Id,
                        Name,
                        href.Groups[1].Value,
                        Decode(name.Groups[1].Value),
                        null,
                        int.TryParse(Regex.Match(year.Groups[1].Value, "(\\d{4})").Groups[1].Value, out var y) && y > 0 ? y : null,
                        poster.Success ? poster.Groups[1].Value : null,
                        string.Empty,
                        null,
                        mediaType));
                }
                return (IReadOnlyList<SourceItem>)items;
            });
    }

    public async Task<EpisodesResult> GetEpisodesAsync(SourceSelection selection, CancellationToken cancellationToken)
    {
        var embed = await LoadEmbedAsync(selection.SourceId, cancellationToken)
            ?? throw new ProviderException("LordFilm did not return the title's embed data.");

        if (embed.Movie is not null)
        {
            var locator = LocatorCodec.Encode(new LordFilmLocator(embed.Movie.Hls, embed.Movie.Dash, embed.Datavex));
            return new EpisodesResult(
                [new EpisodeItem(
                    $"{Id}:{selection.SourceId}:movie",
                    1,
                    1,
                    "Фильм",
                    null,
                    null,
                    [new AudioItem($"{Id}:movie:0", "Основной поток", locator)],
                    locator)],
                1);
        }

        var episodes = new List<EpisodeItem>();
        foreach (var season in embed.Seasons)
        {
            if (season.Blocked)
                continue;
            foreach (var episode in season.Episodes)
            {
                var number = double.TryParse(episode.Episode, System.Globalization.CultureInfo.InvariantCulture, out var parsed)
                    ? parsed
                    : episodes.Count + 1;
                var locator = LocatorCodec.Encode(new LordFilmLocator(episode.Hls, episode.Dasha ?? episode.Dash, embed.Datavex));
                episodes.Add(new EpisodeItem(
                    $"{Id}:{selection.SourceId}:{season.Season}:{number:g}",
                    season.Season,
                    number,
                    $"{number:g} серия",
                    episode.Audio?.Name,
                    null,
                    [new AudioItem($"{Id}:{season.Season}:{number:g}:0", episode.Audio?.Name ?? "Основной поток", locator)],
                    locator));
            }
        }
        return new EpisodesResult(
            episodes,
            embed.Seasons.Select(season => season.Season).DefaultIfEmpty(1).Max());
    }

    public async Task<ResolvedPlayback> ResolveAsync(PlaybackSelection selection, CancellationToken cancellationToken)
    {
        LordFilmLocator locator;
        if (!string.IsNullOrWhiteSpace(selection.Locator))
        {
            locator = LocatorCodec.Decode<LordFilmLocator>(selection.Locator);
        }
        else
        {
            var embed = await LoadEmbedAsync(selection.SourceId, cancellationToken)
                ?? throw new ProviderException("LordFilm did not return the title's embed data.");
            var movie = embed.Movie
                ?? throw new ProviderException("LordFilm playback locator is missing for a series.");
            locator = new LordFilmLocator(movie.Hls, movie.Dash, embed.Datavex);
        }
        var referer = locator.Datavex ? DatavexReferer : LegacyReferer;
        // The relay cannot forward the embed Referer to DASH segment templates.
        if (!string.IsNullOrWhiteSpace(locator.Hls))
            return new ResolvedPlayback(locator.Hls, "HLS", selection.Voice,
                new Dictionary<string, string> { ["Referer"] = referer },
                [new PlaybackVariant(locator.Hls, "HLS")]);
        if (!string.IsNullOrWhiteSpace(locator.Dash))
            throw new ProviderException("LordFilm returned only DASH requiring an embed Referer.");
        throw new ProviderException("LordFilm did not return a playable stream.");
    }

    private async Task<string> SiteAsync(string url, string? title, CancellationToken token)
    {
        // The site moves search to another subdomain with a 302 (losing POST),
        // and redirects a card to itself once to establish a cookie.
        using var routed = routes is null ? null : new HttpClient(new SessionRoutingHandler(
            routes.AllEndpoints, allowRedirects: false)) { Timeout = Http.Timeout };
        var cookies = new CookieContainer();
        var uri = new Uri(url);
        for (var hop = 0; hop < 4; hop++)
        {
            if (uri.Scheme != "https" || !uri.IsDefaultPort || uri.UserInfo.Length != 0 ||
                !uri.Host.EndsWith(".lordfilm5.pro", StringComparison.Ordinal))
                throw new ProviderException("Unexpected LordFilm site.");
            using var request = new HttpRequestMessage(title is null ? HttpMethod.Get : HttpMethod.Post, uri);
            if (routed != null)
                foreach (var product in Http.DefaultRequestHeaders.UserAgent) request.Headers.UserAgent.Add(product);
            if (title != null)
                request.Content = new FormUrlEncodedContent(new Dictionary<string, string>
                {
                    ["do"] = "search", ["subaction"] = "search", ["story"] = title,
                });
            if (cookies.GetCookieHeader(uri) is { Length: > 0 } cookie)
                request.Headers.Add("Cookie", cookie);
            using var response = await (routed ?? Http).SendAsync(request, HttpCompletionOption.ResponseHeadersRead, token);
            if (response.StatusCode is HttpStatusCode.Found or HttpStatusCode.MovedPermanently &&
                response.Headers.Location is { } location)
            {
                if (response.Headers.TryGetValues("Set-Cookie", out var values))
                    foreach (var value in values) cookies.SetCookies(uri, value);
                uri = new Uri(uri, location);
                continue;
            }
            response.EnsureSuccessStatusCode();
            return await response.Content.ReadAsStringAsync(token);
        }
        throw new ProviderException("Too many LordFilm redirects.");
    }

    private Task<LordFilmEmbed?> LoadEmbedAsync(string pageUri, CancellationToken cancellationToken) =>
        CachedAsync(
            $"lordfilm:view:{pageUri}",
            TimeSpan.FromMinutes(20),
            async () =>
            {
                var page = await SiteAsync(pageUri, null, cancellationToken);
                var id = Regex.Match(page, @"//api\.(nextembed|datavex)\.ws/embed/(?:movie|serial|embed)/([0-9]+)", RegexOptions.IgnoreCase);
                if (!id.Success)
                    return null;
                var datavex = id.Groups[1].Value.Equals("datavex", StringComparison.OrdinalIgnoreCase);
                var origin = datavex ? DatavexReferer : LegacyReferer;
                var embed = await GetStringAsync(Get($"{origin}embed/movie/{id.Groups[2].Value}", pageUri), cancellationToken);
                return ParseEmbed(embed, datavex);
            });

    private static LordFilmEmbed? ParseEmbed(string html, bool datavex)
    {
        if (html.Contains("playlist:", StringComparison.Ordinal))
        {
            var seasons = ParseSeasons(html);
            return seasons is { Count: > 0 } ? new LordFilmEmbed(null, seasons, datavex) : null;
        }
        if (html.Contains("source:", StringComparison.Ordinal))
        {
            var movie = ParseMovieSource(html);
            return movie is null ? null : new LordFilmEmbed(movie, [], datavex);
        }
        return null;
    }

    private static LordFilmMovie? ParseMovieSource(string html)
    {
        var start = html.IndexOf("source:", StringComparison.Ordinal);
        if (start < 0)
            return null;
        var open = html.IndexOf('{', start);
        var block = open < 0 ? html[start..] : Balanced(html, open, '{', '}');
        if (block is null) return null;
        return new LordFilmMovie(Url(block, "hls"), Url(block, "dasha") ?? Url(block, "dash"));
    }

    private static IReadOnlyList<LordFilmSeason>? ParseSeasons(string html)
    {
        var start = html.IndexOf("playlist:", StringComparison.Ordinal);
        var marker = start < 0 ? -1 : html.IndexOf("seasons:", start, StringComparison.Ordinal);
        if (marker < 0)
            return null;
        var open = html.IndexOf('[', marker);
        if (open < 0)
            return null;
        var json = Balanced(html, open, '[', ']');
        if (json is null)
            return null;
        try
        {
            return JsonSerializer.Deserialize<IReadOnlyList<LordFilmSeason>>(json, SerializerOptions);
        }
        catch (JsonException)
        {
            return null;
        }
    }

    private static string? Balanced(string text, int openIndex, char open, char close)
    {
        var depth = 0;
        for (var i = openIndex; i < text.Length; i++)
        {
            if (text[i] == open) depth++;
            else if (text[i] == close && --depth == 0)
                return text.Substring(openIndex, i - openIndex + 1);
        }
        return null;
    }

    private static string? Url(string block, string key)
    {
        var match = Regex.Match(block, $"{key}:\\s*\"([^\"]+)\"");
        return match.Success ? match.Groups[1].Value : null;
    }

    private static string Decode(string value) =>
        value.Replace("&amp;", "&").Replace("&quot;", "\"").Replace("&#039;", "'").Replace("&nbsp;", " ");

    private static readonly JsonSerializerOptions SerializerOptions = new(JsonSerializerDefaults.Web);

    private sealed record LordFilmLocator(string? Hls, string? Dash, bool Datavex = false);

    private sealed record LordFilmEmbed(LordFilmMovie? Movie, IReadOnlyList<LordFilmSeason> Seasons, bool Datavex);

    private sealed record LordFilmMovie([property: JsonPropertyName("hls")] string? Hls, [property: JsonPropertyName("dash")] string? Dash);

    private sealed record LordFilmSeason(
        [property: JsonPropertyName("season")] int Season,
        [property: JsonPropertyName("blocked")] bool Blocked,
        [property: JsonPropertyName("episodes")] LordFilmEpisode[] Episodes);

    private sealed record LordFilmEpisode(
        [property: JsonPropertyName("episode")] string Episode,
        [property: JsonPropertyName("hls")] string? Hls,
        [property: JsonPropertyName("dasha")] string? Dasha,
        [property: JsonPropertyName("dash")] string? Dash,
        [property: JsonPropertyName("audio")] LordFilmAudio? Audio);

    private sealed record LordFilmAudio([property: JsonPropertyName("name")] string? Name);
}
