using System.Net;

namespace OnlineBalancers;

internal sealed class SessionRoutingHandler : HttpMessageHandler
{
    private readonly HttpMessageInvoker _direct;
    private readonly IReadOnlyDictionary<string, HttpMessageInvoker> _proxied;

    public SessionRoutingHandler(IEnumerable<ProxyEndpoint> endpoints, bool allowRedirects = true)
    {
        _direct = new HttpMessageInvoker(CreateSocketsHandler(null, allowRedirects), disposeHandler: true);
        _proxied = endpoints
            .DistinctBy(endpoint => endpoint.Key)
            .ToDictionary(
                endpoint => endpoint.Key,
                endpoint => new HttpMessageInvoker(CreateSocketsHandler(endpoint, allowRedirects), disposeHandler: true),
                StringComparer.Ordinal);
    }

    protected override Task<HttpResponseMessage> SendAsync(
        HttpRequestMessage request,
        CancellationToken cancellationToken)
    {
        cancellationToken.ThrowIfCancellationRequested();
        var endpoint = ProxyRouteScope.Current;
        var invoker = endpoint is not null && _proxied.TryGetValue(endpoint.Key, out var proxied)
            ? proxied
            : _direct;
        return invoker.SendAsync(request, cancellationToken);
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            _direct.Dispose();
            foreach (var invoker in _proxied.Values)
                invoker.Dispose();
        }
        base.Dispose(disposing);
    }

    private static SocketsHttpHandler CreateSocketsHandler(ProxyEndpoint? endpoint, bool allowRedirects)
    {
        var handler = new SocketsHttpHandler
        {
            AutomaticDecompression = DecompressionMethods.All,
            AllowAutoRedirect = allowRedirects,
            UseCookies = false,
            // A discarded segment must not keep downloading for HTTP/1.1 connection reuse.
            MaxResponseDrainSize = 0,
            ConnectTimeout = TimeSpan.FromSeconds(8),
            PooledConnectionLifetime = TimeSpan.FromMinutes(10),
            UseProxy = endpoint is not null,
        };
        if (endpoint is not null)
        {
            // .NET 10 supports SOCKS5, but WebProxy does not derive credentials from URI
            // user-info. Set credentials explicitly and keep one handler/pool per endpoint.
            handler.Proxy = new WebProxy(endpoint.ProxyUri)
            {
                BypassProxyOnLocal = false,
                Credentials = endpoint.Credentials,
            };
        }
        return handler;
    }
}
