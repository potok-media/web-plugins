using System.Security.Cryptography;
using Microsoft.Extensions.Caching.Memory;

namespace OnlineBalancers;

public sealed record LazyStreamTicket(
    string Provider,
    PlaybackSelection Selection,
    ProviderAccount? Account,
    string? ProxySessionId);

public sealed class LazyStreamTicketService(IMemoryCache cache)
{
    internal const int MaxBatchSize = 2048;
    private static readonly TimeSpan Lifetime = TimeSpan.FromHours(12);

    public string Issue(string publicOrigin, LazyStreamTicket ticket)
    {
        var token = Convert.ToBase64String(RandomNumberGenerator.GetBytes(24))
            .TrimEnd('=')
            .Replace('+', '-')
            .Replace('/', '_');
        cache.Set(CacheKey(token), ticket, Lifetime);
        return $"{publicOrigin.TrimEnd('/')}/stream/lazy/{token}";
    }

    public LazyStreamBatchResponse IssueBatch(
        PlaybackBatchRequest request,
        string publicOrigin,
        string? proxySessionId)
    {
        if (request.Items.Count > MaxBatchSize)
            throw new ProviderException($"Lazy stream batch cannot contain more than {MaxBatchSize} items.");
        if (request.Items.Any(item => string.IsNullOrWhiteSpace(item.Id)))
            throw new ProviderException("Every lazy stream item must have an id.");
        if (request.Items.Select(item => item.Id).Distinct(StringComparer.Ordinal).Count() != request.Items.Count)
            throw new ProviderException("Lazy stream item ids must be unique.");

        var items = new List<LazyStreamItemResponse>(request.Items.Count);
        foreach (var item in request.Items)
        {
            var account = request.Accounts is not null &&
                request.Accounts.TryGetValue(item.Provider, out var matched)
                ? matched
                : null;
            var selection = new PlaybackSelection(
                item.SourceId,
                item.Query,
                item.Season,
                item.Episode,
                item.Voice,
                item.Locator);
            var url = Issue(
                publicOrigin,
                new LazyStreamTicket(item.Provider, selection, account, proxySessionId));
            items.Add(new LazyStreamItemResponse(item.Id, url));
        }

        return new LazyStreamBatchResponse(items);
    }

    public bool TryGet(string token, out LazyStreamTicket? ticket) =>
        cache.TryGetValue(CacheKey(token), out ticket);

    private static string CacheKey(string token) => $"lazy-stream-ticket:{token}";
}
