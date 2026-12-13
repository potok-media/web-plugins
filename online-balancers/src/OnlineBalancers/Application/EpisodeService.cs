namespace OnlineBalancers;

public sealed class EpisodeService
{
    private readonly ProviderRegistry _registry;
    private readonly StickyProxyRouter _proxyRouter;

    public EpisodeService(ProviderRegistry registry)
        : this(registry, StickyProxyRouter.Direct) { }

    public EpisodeService(ProviderRegistry registry, StickyProxyRouter proxyRouter)
    {
        _registry = registry;
        _proxyRouter = proxyRouter;
    }

    public async Task<EpisodesResult> GetEpisodesAsync(
        EpisodesRequest request,
        string publicOrigin,
        CancellationToken cancellationToken) =>
        await GetEpisodesAsync(request, publicOrigin, null, cancellationToken);

    public async Task<EpisodesResult> GetEpisodesAsync(
        EpisodesRequest request,
        string publicOrigin,
        string? proxySessionId,
        CancellationToken cancellationToken)
    {
        var provider = _registry.Get(request.Provider);
        var context = ProviderRequestContext.For(provider, request.Account);
        using var route = _proxyRouter.Pin(provider.Id, proxySessionId);
        var result = await provider.GetEpisodesAsync(
            new SourceSelection(request.SourceId, request.Query),
            context,
            cancellationToken);
        var episodes = result.Episodes.Select(episode =>
            episode with
            {
                Url = null,
                Audios = episode.Audios.Select(audio => audio with { Url = null }).ToArray(),
            }).ToArray();
        return new EpisodesResult(episodes, result.SeasonsCount);
    }
}
