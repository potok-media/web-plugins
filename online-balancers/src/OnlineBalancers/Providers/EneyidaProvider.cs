using System.Globalization;
using System.Net;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using Microsoft.Extensions.Caching.Memory;

namespace OnlineBalancers.Providers;

/// <summary>
/// Eneyida (eneyida.tv) — Ukrainian movies and series via DLE search and Ashdi/Playerjs embeds.
/// </summary>
public sealed partial class EneyidaProvider(HttpClient http, IMemoryCache? cache = null)
    : ProviderBase(http, cache), IOnlineProvider
{
    private const string Host = "https://eneyida.tv";

    private static readonly JsonSerializerOptions SerializerOptions = new(JsonSerializerDefaults.Web)
    {
        AllowTrailingCommas = true,
        PropertyNameCaseInsensitive = true,
    };

    public string Id => "eneyida";
    public string Name => "Eneyida (UA)";
    public ProviderDescriptor Descriptor => new(Id, Name, "general");

    public Task<IReadOnlyList<SourceItem>> SearchAsync(MediaQuery query, CancellationToken cancellationToken)
    {
        var story = query.OriginalTitle ?? query.Title;
        if (string.IsNullOrWhiteSpace(story))
            return Task.FromResult<IReadOnlyList<SourceItem>>([]);

        return CachedAsync<IReadOnlyList<SourceItem>>(
            $"eneyida:search:{story}:{query.Year}",
            TimeSpan.FromHours(4),
            async () =>
            {
                var body = $"do=search&subaction=search&search_start=0&result_from=1&story={Uri.EscapeDataString(story)}";
                using var request = new HttpRequestMessage(HttpMethod.Post, $"{Host}/index.php?do=search")
                {
                    Content = new StringContent(body, Encoding.UTF8, "application/x-www-form-urlencoded"),
                };
                request.Headers.Referrer = new Uri(Host + "/");
                var html = await GetStringAsync(request, cancellationToken);
                var fallbackType = string.Equals(query.Type, "movie", StringComparison.OrdinalIgnoreCase) ? "movie" : "tv";
                var items = new List<SourceItem>();
                var parts = html.Split("<article ", StringSplitOptions.None);
                for (var i = 1; i < parts.Length; i++)
                {
                    var row = parts[i];
                    if (row.Contains(">Анонс</div>", StringComparison.OrdinalIgnoreCase) ||
                        row.Contains(">Трейлер</div>", StringComparison.OrdinalIgnoreCase))
                        continue;

                    var linkMatch = NewsLinkRegex().Match(row);
                    if (!linkMatch.Success)
                        continue;
                    var href = linkMatch.Groups[1].Value;

                    var subtitleMatch = SubtitleRegex().Match(row);
                    var yearStr = subtitleMatch.Success ? subtitleMatch.Groups[2].Value : string.Empty;
                    var original = subtitleMatch.Success
                        ? WebUtility.HtmlDecode(subtitleMatch.Groups[3].Value.Replace("&bull;", string.Empty, StringComparison.Ordinal)).Trim()
                        : null;
                    var uaMatch = TitleRegex().Match(row);
                    var uaTitle = uaMatch.Success ? WebUtility.HtmlDecode(uaMatch.Groups[1].Value).Trim() : null;
                    if (string.IsNullOrWhiteSpace(uaTitle) && string.IsNullOrWhiteSpace(original))
                        continue;

                    var imgMatch = PosterRegex().Match(row);
                    var poster = imgMatch.Success ? $"{Host}/{imgMatch.Groups[1].Value.TrimStart('/')}" : null;
                    int? year = int.TryParse(yearStr, out var parsedYear) ? parsedYear : null;

                    items.Add(new SourceItem(
                        Id,
                        Name,
                        href,
                        JoinTitles(uaTitle, original),
                        original,
                        year,
                        poster,
                        "1080p",
                        "UA",
                        fallbackType));
                }

                return items.ToArray();
            });
    }

    public async Task<EpisodesResult> GetEpisodesAsync(SourceSelection selection, CancellationToken cancellationToken)
    {
        var embed = await LoadEmbedAsync(selection.SourceId, cancellationToken)
            ?? throw new ProviderException("Eneyida did not return player data.");

        if (!string.IsNullOrWhiteSpace(embed.MovieHls))
        {
            var locator = LocatorCodec.Encode(new EneyidaLocator(embed.MovieHls, "UA"));
            var audio = new AudioItem($"{Id}:{selection.SourceId}:movie:0", "UA", locator);
            return new EpisodesResult(
                [new EpisodeItem($"{Id}:{selection.SourceId}:movie", 1, 1, "Фильм", "UA", null, [audio], locator)],
                1);
        }

        if (embed.Voices is not { Length: > 0 })
            return new EpisodesResult([], 0);

        var episodes = new Dictionary<(int Season, double Number), (EpisodeItem Template, List<AudioItem> Audios)>();
        foreach (var voice in embed.Voices)
        {
            var voiceName = string.IsNullOrWhiteSpace(voice.Title) ? "UA" : voice.Title.Trim();
            foreach (var season in voice.Folder ?? [])
            {
                var seasonNumber = ParseLeadingInt(season.Title) ?? 1;
                var episodeIndex = 0;
                foreach (var ep in season.Folder ?? [])
                {
                    if (string.IsNullOrWhiteSpace(ep.File))
                        continue;
                    episodeIndex++;
                    var number = ParseLeadingInt(ep.Title) ?? episodeIndex;
                    var locator = LocatorCodec.Encode(new EneyidaLocator(ep.File.Trim(), voiceName));
                    if (!episodes.TryGetValue((seasonNumber, number), out var entry))
                    {
                        var episodeId = $"{Id}:{selection.SourceId}:{seasonNumber}:{number.ToString(CultureInfo.InvariantCulture)}";
                        entry = (
                            new EpisodeItem(
                                episodeId,
                                seasonNumber,
                                number,
                                string.IsNullOrWhiteSpace(ep.Title) ? $"{number} серия" : ep.Title.Trim(),
                                voiceName,
                                null,
                                [],
                                locator),
                            []);
                        episodes.Add((seasonNumber, number), entry);
                    }
                    entry.Audios.Add(new AudioItem($"{entry.Template.Id}:{entry.Audios.Count}", voiceName, locator));
                }
            }
        }

        var ordered = episodes.Values
            .Select(entry => entry.Template with { Audios = entry.Audios })
            .OrderBy(episode => episode.Season)
            .ThenBy(episode => episode.Number)
            .ToArray();
        return new EpisodesResult(ordered, ordered.Length == 0 ? 0 : ordered.Max(episode => episode.Season));
    }

    public async Task<ResolvedPlayback> ResolveAsync(PlaybackSelection selection, CancellationToken cancellationToken)
    {
        EneyidaLocator locator;
        if (!string.IsNullOrWhiteSpace(selection.Locator))
        {
            locator = LocatorCodec.Decode<EneyidaLocator>(selection.Locator);
        }
        else
        {
            var embed = await LoadEmbedAsync(selection.SourceId, cancellationToken)
                ?? throw new ProviderException("Eneyida did not return player data.");
            if (!string.IsNullOrWhiteSpace(embed.MovieHls))
            {
                locator = new EneyidaLocator(embed.MovieHls, "UA");
            }
            else
            {
                var first = embed.Voices?.SelectMany(v => v.Folder ?? []).SelectMany(s => s.Folder ?? [])
                    .FirstOrDefault(e => !string.IsNullOrWhiteSpace(e.File))
                    ?? throw new ProviderException("Eneyida did not return a playable stream.");
                locator = new EneyidaLocator(first.File!, "UA");
            }
        }

        if (string.IsNullOrWhiteSpace(locator.Url))
            throw new ProviderException("Eneyida did not return a playable stream.");

        return new ResolvedPlayback(locator.Url, "1080p", locator.Voice);
    }

    private Task<EneyidaEmbed?> LoadEmbedAsync(string href, CancellationToken cancellationToken)
    {
        var pageUrl = href.StartsWith("http", StringComparison.OrdinalIgnoreCase)
            ? href
            : $"{Host}/{href.TrimStart('/')}";

        return CachedAsync(
            $"eneyida:embed:{href}",
            TimeSpan.FromMinutes(20),
            async () =>
            {
                var pageHtml = await GetStringAsync(Get(pageUrl, Host + "/"), cancellationToken);
                var iframeMatch = IframeRegex().Match(pageHtml);
                if (!iframeMatch.Success)
                    return null;
                var iframeUrl = iframeMatch.Groups[1].Value;
                var playerHtml = await GetStringAsync(Get(iframeUrl, pageUrl), cancellationToken);
                return ParsePlayerjs(playerHtml);
            });
    }

    internal static EneyidaEmbed? ParsePlayerjs(string html)
    {
        if (string.IsNullOrWhiteSpace(html) || !html.Contains("Playerjs", StringComparison.OrdinalIgnoreCase))
            return null;

        var serialMatch = SerialFileRegex().Match(html);
        if (serialMatch.Success)
        {
            try
            {
                var voices = JsonSerializer.Deserialize<AshdiVoice[]>(serialMatch.Groups[1].Value, SerializerOptions);
                if (voices is { Length: > 0 })
                    return new EneyidaEmbed(null, voices);
            }
            catch (JsonException)
            {
                return null;
            }
        }

        var movieMatch = MovieHlsRegex().Match(html);
        return movieMatch.Success ? new EneyidaEmbed(movieMatch.Groups[1].Value, null) : null;
    }

    private static int? ParseLeadingInt(string? value)
    {
        if (string.IsNullOrWhiteSpace(value))
            return null;
        var match = DigitsRegex().Match(value);
        return match.Success && int.TryParse(match.Groups[1].Value, out var number) && number > 0
            ? number
            : null;
    }

    private static string JoinTitles(string? ua, string? original) =>
        !string.IsNullOrWhiteSpace(ua) && !string.IsNullOrWhiteSpace(original) && ua != original
            ? $"{ua} / {original}"
            : ua ?? original ?? "Eneyida";

    [GeneratedRegex(@"href=""https?://[^/]+/([^""]+\.html)""", RegexOptions.Compiled)]
    private static partial Regex NewsLinkRegex();

    [GeneratedRegex(@"class=""short_subtitle"">(<a [^>]+>([0-9]{4})</a>)?([^<]+)</div>", RegexOptions.Compiled)]
    private static partial Regex SubtitleRegex();

    [GeneratedRegex(@"id=""short_title""[^>]+>([^<]+)<", RegexOptions.Compiled)]
    private static partial Regex TitleRegex();

    [GeneratedRegex(@"data-src=""/([^""]+)""", RegexOptions.Compiled)]
    private static partial Regex PosterRegex();

    [GeneratedRegex(@"<iframe[^>]+src=""(https?://[^/]+/[^""]+/[0-9]+[^""]*)""", RegexOptions.IgnoreCase | RegexOptions.Compiled)]
    private static partial Regex IframeRegex();

    [GeneratedRegex(@"file:\s*'(\[\{.*?\}\])'\s*,", RegexOptions.Singleline | RegexOptions.Compiled)]
    private static partial Regex SerialFileRegex();

    [GeneratedRegex(@"file:\s*[""'](https?://[^""'\s]+\.m3u8[^""'\s]*)[""']", RegexOptions.IgnoreCase | RegexOptions.Compiled)]
    private static partial Regex MovieHlsRegex();

    [GeneratedRegex(@"(\d+)", RegexOptions.Compiled)]
    private static partial Regex DigitsRegex();

    internal sealed record EneyidaEmbed(string? MovieHls, AshdiVoice[]? Voices);

    internal sealed record AshdiVoice(
        [property: JsonPropertyName("title")] string? Title,
        [property: JsonPropertyName("folder")] AshdiSeason[]? Folder);

    internal sealed record AshdiSeason(
        [property: JsonPropertyName("title")] string? Title,
        [property: JsonPropertyName("folder")] AshdiEpisode[]? Folder);

    internal sealed record AshdiEpisode(
        [property: JsonPropertyName("title")] string? Title,
        [property: JsonPropertyName("file")] string? File);

    private sealed record EneyidaLocator(string Url, string? Voice);
}
