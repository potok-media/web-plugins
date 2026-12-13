using System.Buffers.Binary;
using System.Security.Cryptography;
using System.Text;

namespace OnlineBalancers;

public sealed class StickyProxyRouter(BalancerProxyCatalog catalog)
{
    public static StickyProxyRouter Direct { get; } = new(BalancerProxyCatalog.Empty);

    public ProxyEndpoint? Select(string providerId, string sessionId)
    {
        var endpoints = catalog.Endpoints(providerId);
        if (endpoints.Count == 0)
            return null;
        if (string.IsNullOrWhiteSpace(sessionId))
            throw new ProviderException("Proxy-enabled requests require an online session id.");

        ProxyEndpoint? selected = null;
        ulong selectedScore = 0;
        foreach (var endpoint in endpoints)
        {
            var input = Encoding.UTF8.GetBytes($"{sessionId}\u001f{providerId}\u001f{endpoint.Key}");
            var score = BinaryPrimitives.ReadUInt64BigEndian(SHA256.HashData(input));
            if (selected is null || score > selectedScore)
            {
                selected = endpoint;
                selectedScore = score;
            }
        }
        return selected;
    }

    public IReadOnlyList<ProxyEndpoint> Endpoints(string providerId) => catalog.Endpoints(providerId);

    public IDisposable Pin(string providerId, string? sessionId) =>
        ProxyRouteScope.Pin(Select(providerId, sessionId ?? string.Empty));
}
