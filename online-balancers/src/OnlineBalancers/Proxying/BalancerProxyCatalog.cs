using System.Net;
using System.Security.Cryptography;
using System.Text;
using YamlDotNet.Serialization;
using YamlDotNet.Serialization.NamingConventions;

namespace OnlineBalancers;

public sealed record ProxyEndpoint(
    string Key,
    Uri ProxyUri,
    NetworkCredential? Credentials);

public sealed class BalancerProxyCatalog
{
    private readonly IReadOnlyDictionary<string, IReadOnlyList<ProxyEndpoint>> _endpoints;

    private BalancerProxyCatalog(IReadOnlyDictionary<string, IReadOnlyList<ProxyEndpoint>> endpoints)
    {
        _endpoints = endpoints;
    }

    public static BalancerProxyCatalog Empty { get; } = new(
        new Dictionary<string, IReadOnlyList<ProxyEndpoint>>(StringComparer.OrdinalIgnoreCase));

    public static BalancerProxyCatalog Load(string path) =>
        File.Exists(path) ? Parse(File.ReadAllText(path)) : Empty;

    public static BalancerProxyCatalog Parse(string yaml)
    {
        if (string.IsNullOrWhiteSpace(yaml))
            return Empty;

        var document = new DeserializerBuilder()
            .WithNamingConvention(CamelCaseNamingConvention.Instance)
            .WithDuplicateKeyChecking()
            .Build()
            .Deserialize<ProxyConfigurationDocument>(yaml) ?? new ProxyConfigurationDocument();
        var endpoints = new Dictionary<string, IReadOnlyList<ProxyEndpoint>>(StringComparer.OrdinalIgnoreCase);
        foreach (var (providerId, balancer) in document.Balancers ?? [])
        {
            if (string.IsNullOrWhiteSpace(providerId))
                throw new InvalidOperationException("Proxy balancer id cannot be empty.");
            var proxy = balancer.Proxy;
            if (proxy?.Enabled != true)
                continue;
            if (proxy.Urls is null || proxy.Urls.Count == 0)
                throw new InvalidOperationException(
                    $"Proxy is enabled for balancer '{providerId}', but no proxy URLs are configured.");
            var parsed = proxy.Urls.Select(url => ParseEndpoint(providerId, url)).ToArray();
            if (parsed.Select(endpoint => endpoint.Key).Distinct(StringComparer.Ordinal).Count() != parsed.Length)
                throw new InvalidOperationException(
                    $"Balancer '{providerId}' contains duplicate proxy URLs.");
            endpoints[providerId] = parsed;
        }
        return new BalancerProxyCatalog(endpoints);
    }

    public IReadOnlyList<ProxyEndpoint> Endpoints(string providerId) =>
        _endpoints.TryGetValue(providerId, out var endpoints) ? endpoints : [];

    public IReadOnlyList<ProxyEndpoint> AllEndpoints =>
        _endpoints.Values.SelectMany(endpoints => endpoints).DistinctBy(endpoint => endpoint.Key).ToArray();

    private static ProxyEndpoint ParseEndpoint(string providerId, string value)
    {
        if (!Uri.TryCreate(value, UriKind.Absolute, out var uri) ||
            !string.Equals(uri.Scheme, "socks5", StringComparison.OrdinalIgnoreCase) ||
            string.IsNullOrWhiteSpace(uri.Host) || uri.Port is <= 0 or > 65535 ||
            uri.AbsolutePath is not ("" or "/") ||
            !string.IsNullOrEmpty(uri.Query) || !string.IsNullOrEmpty(uri.Fragment))
            throw new InvalidOperationException(
                $"Balancer '{providerId}' contains an invalid SOCKS5 proxy URL.");

        NetworkCredential? credentials = null;
        if (!string.IsNullOrEmpty(uri.UserInfo))
        {
            var separator = uri.UserInfo.IndexOf(':');
            var username = separator < 0 ? uri.UserInfo : uri.UserInfo[..separator];
            var password = separator < 0 ? string.Empty : uri.UserInfo[(separator + 1)..];
            credentials = new NetworkCredential(
                Uri.UnescapeDataString(username),
                Uri.UnescapeDataString(password));
        }

        var proxyUri = new UriBuilder(uri)
        {
            UserName = string.Empty,
            Password = string.Empty,
            Path = string.Empty,
        }.Uri;
        var digest = SHA256.HashData(Encoding.UTF8.GetBytes(value));
        return new ProxyEndpoint(Convert.ToHexString(digest), proxyUri, credentials);
    }

    private sealed class ProxyConfigurationDocument
    {
        public Dictionary<string, BalancerDocument>? Balancers { get; init; } =
            new(StringComparer.OrdinalIgnoreCase);
    }

    private sealed class BalancerDocument
    {
        public ProxyDocument? Proxy { get; init; }
    }

    private sealed class ProxyDocument
    {
        public bool Enabled { get; init; }
        public List<string>? Urls { get; init; } = [];
    }
}
