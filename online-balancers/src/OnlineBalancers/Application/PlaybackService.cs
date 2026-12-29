using Microsoft.Extensions.Caching.Hybrid;

namespace OnlineBalancers;

public sealed class PlaybackService
{
    internal static readonly TimeSpan CacheLifetime = TimeSpan.FromMinutes(30);
    internal const int DefaultMaxConcurrency = 8;
    internal const int MaxBatchSize = 512;

    private static readonly HybridCacheEntryOptions CacheOptions = new()
    {
        Expiration = CacheLifetime,
        LocalCacheExpiration = CacheLifetime,
    };

    private readonly ProviderRegistry _registry;
    private readonly StreamTicketService _streamTickets;
    private readonly HybridCache? _cache;
    private readonly int _maxConcurrency;
    private readonly StickyProxyRouter _proxyRouter;

    public PlaybackService(ProviderRegistry registry, StreamTicketService streamTickets)
        : this(registry, streamTickets, null, DefaultMaxConcurrency, StickyProxyRouter.Direct) { }

    public PlaybackService(
        ProviderRegistry registry,
        StreamTicketService streamTickets,
        StickyProxyRouter proxyRouter)
        : this(registry, streamTickets, null, DefaultMaxConcurrency, proxyRouter) { }

    public PlaybackService(
        ProviderRegistry registry,
        StreamTicketService streamTickets,
        HybridCache cache)
        : this(registry, streamTickets, cache, DefaultMaxConcurrency, StickyProxyRouter.Direct) { }

    public PlaybackService(
        ProviderRegistry registry,
        StreamTicketService streamTickets,
        HybridCache cache,
        StickyProxyRouter proxyRouter)
        : this(registry, streamTickets, cache, DefaultMaxConcurrency, proxyRouter) { }

    internal PlaybackService(
        ProviderRegistry registry,
        StreamTicketService streamTickets,
        HybridCache? cache,
        int maxConcurrency,
        StickyProxyRouter? proxyRouter = null)
    {
        _registry = registry;
        _streamTickets = streamTickets;
        _cache = cache;
        _maxConcurrency = Math.Max(1, maxConcurrency);
        _proxyRouter = proxyRouter ?? StickyProxyRouter.Direct;
    }

    public async Task<PlaybackResponse> ResolveAsync(
        PlaybackRequest request,
        string publicOrigin,
        CancellationToken cancellationToken) =>
        await ResolveAsync(request, publicOrigin, null, cancellationToken);

    public async Task<PlaybackResponse> ResolveAsync(
        PlaybackRequest request,
        string publicOrigin,
        string? proxySessionId,
        CancellationToken cancellationToken)
    {
        var (resolved, proxy) = await ResolveProviderAsync(
            request.Provider,
            Selection(request),
            request.Account,
            proxySessionId,
            cancellationToken);
        return ToResponse(resolved, request.Provider, publicOrigin, proxy);
    }

    public async Task<PlaybackBatchResponse> ResolveBatchAsync(
        PlaybackBatchRequest request,
        string publicOrigin,
        CancellationToken cancellationToken) =>
        await ResolveBatchAsync(request, publicOrigin, null, cancellationToken);

    public async Task<PlaybackBatchResponse> ResolveBatchAsync(
        PlaybackBatchRequest request,
        string publicOrigin,
        string? proxySessionId,
        CancellationToken cancellationToken)
    {
        if (request.Items.Count > MaxBatchSize)
            throw new ProviderException($"Playback batch cannot contain more than {MaxBatchSize} items.");
        if (request.Items.Any(item => string.IsNullOrWhiteSpace(item.Id)))
            throw new ProviderException("Every playback batch item must have an id.");
        if (request.Items.Select(item => item.Id).Distinct(StringComparer.Ordinal).Count() != request.Items.Count)
            throw new ProviderException("Playback batch item ids must be unique.");

        using var semaphore = new SemaphoreSlim(_maxConcurrency, _maxConcurrency);
        var tasks = request.Items.Select(async item =>
        {
            await semaphore.WaitAsync(cancellationToken);
            try
            {
                var account = request.Accounts is not null
                    && request.Accounts.TryGetValue(item.Provider, out var matched)
                    ? matched
                    : null;
                var (resolved, proxy) = await ResolveProviderAsync(
                    item.Provider,
                    Selection(item),
                    account,
                    proxySessionId,
                    cancellationToken);
                return new PlaybackBatchItemResponse(
                    item.Id,
                    ToResponse(resolved, item.Provider, publicOrigin, proxy));
            }
            catch (Exception exception)
            {
                cancellationToken.ThrowIfCancellationRequested();
                return new PlaybackBatchItemResponse(item.Id, Error: exception.Message);
            }
            finally
            {
                semaphore.Release();
            }
        });

        return new PlaybackBatchResponse(await Task.WhenAll(tasks));
    }

    private async Task<(ResolvedPlayback Playback, ProxyEndpoint? Proxy)> ResolveProviderAsync(
        string providerId,
        PlaybackSelection selection,
        ProviderAccount? account,
        string? proxySessionId,
        CancellationToken cancellationToken)
    {
        cancellationToken.ThrowIfCancellationRequested();
        var provider = _registry.Get(providerId);
        var context = ProviderRequestContext.For(provider, account);
        var proxy = _proxyRouter.Select(providerId, proxySessionId ?? string.Empty);
        using var route = ProxyRouteScope.Pin(proxy);
        // AiLiberty signs short-lived links on each playback request.
        var playback = _cache is null || provider.Id == "ailiberty"
            ? await provider.ResolveAsync(selection, context, cancellationToken)
            : await _cache.GetOrCreateAsync(
                ProviderCacheKeys.Playback(providerId, selection, account, proxy?.Key),
                async sharedCancellationToken =>
                {
                    using var sharedRoute = ProxyRouteScope.Pin(proxy);
                    sharedCancellationToken.ThrowIfCancellationRequested();
                    var result = await provider.ResolveAsync(selection, context, sharedCancellationToken);
                    sharedCancellationToken.ThrowIfCancellationRequested();
                    return result;
                },
                CacheOptions,
                cancellationToken: cancellationToken);
        cancellationToken.ThrowIfCancellationRequested();
        return (playback, proxy);
    }

    private PlaybackResponse ToResponse(
        ResolvedPlayback resolved,
        string providerId,
        string publicOrigin,
        ProxyEndpoint? proxy)
    {
        var provider = providerId.ToLowerInvariant();
        Uri? DashManifest(string url)
        {
            if (provider is not ("lift" or "collaps"))
                return null;
            var target = StreamTicketService.ValidateTarget(url);
            return target.AbsolutePath.EndsWith(".mpd", StringComparison.OrdinalIgnoreCase) ? target : null;
        }

        string StreamType(string url) =>
            DashManifest(url) is not null ? "dash" :
            url.Contains(".m3u8", StringComparison.OrdinalIgnoreCase) ? "m3u8" : "mp4";

        var routedUrls = new Dictionary<(string Url, string? Player, IReadOnlyDictionary<string, string>? Headers), string>();
        string Route(string url, string? player, IReadOnlyDictionary<string, string>? headers)
        {
            var routeKey = (url, player, headers);
            if (routedUrls.TryGetValue(routeKey, out var existing))
                return existing;

            // The HLS relay cannot preserve relative DASH segment templates under /stream/{token}.
            if (DashManifest(url) is { } manifest)
            {
                // DASH requires a CDN reachable by the player.
                if (manifest.Scheme != "https" || manifest.HostNameType != UriHostNameType.Dns ||
                    manifest.IsLoopback || !manifest.Host.Contains('.') ||
                    manifest.Host.EndsWith(".local", StringComparison.OrdinalIgnoreCase) ||
                    proxy is not null || headers is { Count: > 0 })
                    throw new ProviderException("DASH requires a public HTTPS manifest without headers or proxy.");
                return url;
            }

            string routed;
            // Only streams verified in a browser can leave the pinned server route.
            if (proxy is null && (headers is null || headers.Keys.All(key =>
                    key.Equals("Referer", StringComparison.OrdinalIgnoreCase))))
            {
                var target = StreamTicketService.ValidateTarget(url);
                if (target.Scheme == "https")
                {
                    if (provider is "aniliberty" or "kodik" || (provider == "animego" && player == "kodik"))
                    {
                        routed = url;
                        routedUrls[routeKey] = routed;
                        return routed;
                    }
                }
            }
            routed = _streamTickets.Issue(publicOrigin, url, headers, proxy);
            routedUrls[routeKey] = routed;
            return routed;
        }

        var streamType = StreamType(resolved.Url);
        var streamUrl = Route(resolved.Url, resolved.Player, resolved.Headers);
        var variants = resolved.Variants?
            .Select(variant => new PlaybackVariant(
                Route(variant.Url, resolved.Player, resolved.Headers),
                variant.Quality))
            .ToArray();
        var sourcePlayers = resolved.Players is { Count: > 0 }
            ? resolved.Players
            : DefaultPlayers(resolved, providerId);
        var players = sourcePlayers
            .Select(player => new PlaybackPlayer(
                player.Id,
                player.Name,
                player.Voices.Select(voice => new PlaybackVoice(
                    voice.Id,
                    voice.Name,
                    voice.Qualities.Select((quality, index) => new PlaybackQuality(
                        quality.Quality ?? $"quality-{index + 1}",
                        quality.Quality,
                        Route(quality.Url, player.Id, voice.Headers),
                        StreamType(quality.Url)))
                    .ToArray()))
                .ToArray()))
            .ToArray();
        return new PlaybackResponse(
            streamUrl,
            streamType,
            resolved.Quality,
            resolved.Voice,
            null,
            variants,
            resolved.Player ?? players.FirstOrDefault()?.Id,
            players);
    }

    private IReadOnlyList<ResolvedPlaybackPlayer> DefaultPlayers(
        ResolvedPlayback resolved,
        string providerId)
    {
        var provider = _registry.Get(providerId);
        var qualities = resolved.Variants is { Count: > 0 }
            ? resolved.Variants
            : [new PlaybackVariant(resolved.Url, resolved.Quality)];
        return
        [
            new ResolvedPlaybackPlayer(
                provider.Id,
                provider.Name,
                [
                    new ResolvedPlaybackVoice(
                        string.IsNullOrWhiteSpace(resolved.Voice) ? "default" : resolved.Voice,
                        resolved.Voice,
                        qualities,
                        resolved.Headers),
                ]),
        ];
    }

    private static PlaybackSelection Selection(PlaybackRequest request) => new(
        request.SourceId,
        request.Query,
        request.Season,
        request.Episode,
        request.Voice,
        request.Locator);

    private static PlaybackSelection Selection(PlaybackBatchItemRequest request) => new(
        request.SourceId,
        request.Query,
        request.Season,
        request.Episode,
        request.Voice,
        request.Locator);
}
