using System.Globalization;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using System.Xml;
using System.Xml.Linq;
using Microsoft.Extensions.Caching.Memory;

namespace OnlineBalancers.Providers;

public abstract partial class EmbedHlsProvider : ProviderBase, IOnlineProvider
{
    private readonly string _host;
    public string Id { get; }
    public string Name { get; }
    public ProviderDescriptor Descriptor => new(Id, Name, "general");

    private protected EmbedHlsProvider(HttpClient http, IMemoryCache? cache, string id, string name, string host)
        : base(http, cache) => (Id, Name, _host) = (id, name, host);

    public virtual async Task<IReadOnlyList<SourceItem>> SearchAsync(MediaQuery query, CancellationToken cancellationToken)
    {
        var sourceId = long.TryParse(query.GetIdentifier(MediaIdentifierTypes.Kinopoisk), out var kp) && kp > 0
            ? $"kp:{kp}"
            : query.GetIdentifier(MediaIdentifierTypes.Imdb) is { Length: > 0 } imdb ? $"imdb:{imdb.Trim()}" : null;
        if (sourceId is null)
            return [];

        var streams = await LoadAsync(sourceId, cancellationToken);
        if (streams.Length == 0)
            return [];
        var first = streams[0];
        var playback = await PlaybackAsync(first, cancellationToken);
        return [new SourceItem(Id, Name, sourceId, query.Title ?? query.OriginalTitle ?? Name, query.OriginalTitle,
            query.Year, null, playback.Quality!, first.Movie ? first.Voice : null, first.Movie ? "movie" : "tv")];
    }

    public async Task<EpisodesResult> GetEpisodesAsync(SourceSelection selection, CancellationToken cancellationToken)
    {
        var streams = await LoadAsync(selection.SourceId, cancellationToken);
        var episodes = streams.Select(stream =>
        {
            var number = stream.Number.ToString(CultureInfo.InvariantCulture);
            var suffix = stream.Movie ? "movie" : $"{stream.Season}:{number}";
            var id = $"{Id}:{selection.SourceId}:{suffix}";
            var locator = LocatorCodec.Encode(new Locator(stream.Url, stream.Voice));
            return new EpisodeItem(id, stream.Season, stream.Number, stream.Movie ? "Фильм" : $"{number} серия",
                stream.Voice, null, [new AudioItem($"{id}:0", stream.Voice, locator)], locator);
        }).ToArray();
        return new EpisodesResult(episodes, episodes.LastOrDefault()?.Season ?? 0);
    }

    public async Task<ResolvedPlayback> ResolveAsync(PlaybackSelection selection, CancellationToken cancellationToken)
    {
        var streams = await LoadAsync(selection.SourceId, cancellationToken);
        // Only fetch URLs from the current embed, never from a caller-supplied locator.
        var url = string.IsNullOrWhiteSpace(selection.Locator) ? null : LocatorCodec.Decode<Locator>(selection.Locator).Url;
        var stream = streams.FirstOrDefault(item =>
            (selection.Season is null || item.Season == selection.Season) &&
            (selection.Episode is null || Math.Abs(item.Number - selection.Episode.Value) < 0.001) &&
            (url is null || item.Url == url || (selection.Season.HasValue && selection.Episode.HasValue)))
            ?? throw new ProviderException($"{Name} did not return the requested stream.");
        var playback = await PlaybackAsync(stream, cancellationToken);
        if (ProxyRouteScope.Current != null || stream.Dash.Length == 0) return playback;
        var alternatives = await Task.WhenAll(stream.Dash.Select(url => DashVariantAsync(url, cancellationToken)));
        var dash = alternatives.OfType<PlaybackVariant>().ToArray();
        if (dash.Length == 0) return playback;
        var variants = playback.Variants is { Count: > 0 } ? playback.Variants : [new PlaybackVariant(playback.Url, "HLS")];
        return playback with { Variants = [..variants, ..dash] };
    }

    private Task<StreamItem[]> LoadAsync(string sourceId, CancellationToken token)
    {
        var parts = sourceId.Split(':', 2);
        var kind = parts.Length == 2 ? parts[0].ToLowerInvariant() : "movie";
        var value = parts[^1];
        if (kind is not ("kp" or "imdb") && !(kind == "movie" && Id == "collaps" && long.TryParse(value, out _)))
            return Task.FromResult<StreamItem[]>([]);
        return CachedAsync($"{Id}:embed:{sourceId}", TimeSpan.FromMinutes(20), async () =>
        {
            var html = await GetStringAsync(Get($"{_host}/embed/{kind}/{Uri.EscapeDataString(value)}"), token);
            return ParseEmbed(html);
        });
    }

    private static StreamItem[] ParseEmbed(string html)
    {
        var seasons = SeasonsRegex().Match(html);
        if (!seasons.Success)
        {
            var player = html.IndexOf("makePlayer({", StringComparison.Ordinal);
            if (player < 0) return [];
            var url = MovieHlsRegex().Match(html, player).Groups[1].Value
                .Replace("\\u0026", "&", StringComparison.Ordinal).Replace("\\/", "/", StringComparison.Ordinal);
            var voice = MovieAudioRegex().Match(html, player).Groups[1].Value;
            var dash = MovieDashRegex().Matches(html, player).Select(m =>
                m.Groups[1].Value.Replace("\\u0026", "&").Replace("\\/", "/")).Where(IsDash).Distinct().Take(2).ToArray();
            return IsHls(url) ? [new StreamItem(1, 1, url, Voice([voice]), true, dash)] : [];
        }

        try
        {
            var reader = new Utf8JsonReader(Encoding.UTF8.GetBytes(html[(seasons.Index + seasons.Length)..]),
                new JsonReaderOptions { AllowTrailingCommas = true });
            using var document = JsonDocument.ParseValue(ref reader);
            var streams = new List<StreamItem>();
            foreach (var season in document.RootElement.EnumerateArray())
            {
                if (Blocked(season) || !season.TryGetProperty("episodes", out var episodes) ||
                    episodes.ValueKind != JsonValueKind.Array)
                    continue;
                var seasonNumber = season.TryGetProperty("season", out var s) && int.TryParse(s.ToString(), out var n)
                    ? Math.Max(1, n) : 1;
                foreach (var episode in episodes.EnumerateArray())
                {
                    if (Blocked(episode) || !episode.TryGetProperty("episode", out var index) ||
                        !double.TryParse(index.ToString(), NumberStyles.Float, CultureInfo.InvariantCulture, out var number) ||
                        !double.IsFinite(number) || number <= 0 ||
                        !episode.TryGetProperty("hls", out var hls) || !IsHls(hls.ToString()))
                        continue;
                    var voice = episode.TryGetProperty("audio", out var audio) && audio.ValueKind == JsonValueKind.Object &&
                        audio.TryGetProperty("names", out var names) && names.ValueKind == JsonValueKind.Array
                        ? Voice(names.EnumerateArray().Select(name => name.ToString())) : DefaultVoice;
                    var dash = new[] { "dash", "dasha" }
                        .Select(key => episode.TryGetProperty(key, out var value) ? value.ToString() : "")
                        .Where(IsDash).Distinct().ToArray();
                    streams.Add(new StreamItem(seasonNumber, number, hls.ToString(), voice, false, dash));
                }
            }
            return streams.OrderBy(item => item.Season).ThenBy(item => item.Number).ToArray();
        }
        catch (JsonException)
        {
            return [];
        }
    }

    private Task<ResolvedPlayback> PlaybackAsync(StreamItem stream, CancellationToken token) =>
        CachedAsync($"{Id}:hls:{stream.Url}:{stream.Voice}", TimeSpan.FromMinutes(5), async () =>
        {
            var manifest = await GetStringAsync(Get(stream.Url), token);
            if (!manifest.StartsWith("#EXTM3U", StringComparison.Ordinal))
                throw new ProviderException($"{Name} returned an invalid HLS playlist.");

            // VenomPlayer's hlsNativeQuality=resolutionFilter keeps EXT-X-MEDIA audio and failover tracks.
            // Direct video rendition URLs from these masters contain no audio.
            var separator = stream.Url.Contains('?') ? '&' : '?';
            var variants = ResolutionRegex().Matches(manifest)
                .Select(match => match.Groups[1].Value)
                .Distinct()
                .Select(size => (Size: size, Height: int.TryParse(size.Split('x')[1], out var h) ? h : 0))
                .Where(item => item.Height > 0)
                .OrderByDescending(item => item.Height)
                .Select(item => new PlaybackVariant($"{stream.Url}{separator}resolutionFilter={item.Size}", $"{item.Height}p"))
                .ToArray();
            return new ResolvedPlayback(stream.Url, variants.FirstOrDefault()?.Quality ?? "HLS", stream.Voice,
                Variants: variants);
        });

    private static bool IsDash(string url) => Uri.TryCreate(url, UriKind.Absolute, out var uri)
        && uri.Scheme == "https" && uri.HostNameType == UriHostNameType.Dns && uri.Host.Contains('.')
        && !uri.IsLoopback && !uri.Host.EndsWith(".local", StringComparison.OrdinalIgnoreCase)
        && uri.UserInfo.Length == 0 && uri.AbsolutePath.EndsWith(".mpd", StringComparison.OrdinalIgnoreCase);

    // DASH stays adaptive: one URL per codec, never one fictitious URL per representation.
    private async Task<PlaybackVariant?> DashVariantAsync(string url, CancellationToken ct)
    {
        using var budget = CancellationTokenSource.CreateLinkedTokenSource(ct);
        budget.CancelAfter(TimeSpan.FromSeconds(4));
        try
        {
            using var request = Get(url);
            using var response = await Http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, budget.Token);
            if (!response.IsSuccessStatusCode || !response.Headers.TryGetValues("Access-Control-Allow-Origin", out var cors)
                || !cors.Contains("*")) return null;
            await response.Content.LoadIntoBufferAsync(2 * 1024 * 1024, budget.Token);
            using var reader = XmlReader.Create(await response.Content.ReadAsStreamAsync(budget.Token),
                new XmlReaderSettings { DtdProcessing = DtdProcessing.Prohibit, XmlResolver = null });
            var doc = XDocument.Load(reader);
            var best = doc.Descendants().Where(x => x.Name.LocalName == "Representation")
                .Select(x => new { Height = int.TryParse(x.Attribute("height")?.Value, out var h) ? h : 0,
                    Codec = x.Attribute("codecs")?.Value ?? x.Parent?.Attribute("codecs")?.Value })
                .MaxBy(x => x.Height);
            if (best is not { Height: > 0 }) return null;
            var codec = best.Codec?.Split('.')[0] switch { "vp09" => " VP9", "av01" => " AV1", _ => "" };
            return new PlaybackVariant(url, $"DASH{codec} ≤{best.Height}p");
        }
        catch (Exception ex) when (!ct.IsCancellationRequested &&
            ex is HttpRequestException or IOException or XmlException or OperationCanceledException)
        {
            return null;
        }
    }

    private static bool Blocked(JsonElement item) => item.ValueKind != JsonValueKind.Object ||
        item.TryGetProperty("blocked", out var blocked) && blocked.ToString() is "True" or "true" or "1";

    private static bool IsHls(string url) => Uri.TryCreate(url, UriKind.Absolute, out var uri) &&
        uri.Scheme is "http" or "https" && uri.AbsolutePath.EndsWith(".m3u8", StringComparison.OrdinalIgnoreCase);

    private const string DefaultVoice = "Основной поток";
    private static string Voice(IEnumerable<string> names)
    {
        var voice = string.Join(", ", names.Select(name => name.Trim()).Where(name => name is not ("" or "delete")));
        return voice.Length > 0 ? voice : DefaultVoice;
    }

    [GeneratedRegex(@"seasons:\s*(?=\[)")]
    private static partial Regex SeasonsRegex();

    [GeneratedRegex(@"hls:\s*""([^""]+)""")]
    private static partial Regex MovieHlsRegex();

    [GeneratedRegex(@"\bdasha?:\s*""([^""]+)""")]
    private static partial Regex MovieDashRegex();

    [GeneratedRegex(@"audio:\s*\{\s*""names""\s*:\s*\[""([^""]+)""")]
    private static partial Regex MovieAudioRegex();

    [GeneratedRegex(@"(?m)^#EXT-X-STREAM-INF:[^\r\n]*\bRESOLUTION=(\d+x\d+)\b[^\r\n]*\r?\n[ \t]*[^#\s]")]
    private static partial Regex ResolutionRegex();

    private sealed record StreamItem(int Season, double Number, string Url, string Voice, bool Movie, string[] Dash);
    private sealed record Locator(string Url, string Voice);
}
