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
    private readonly IReadOnlyList<ProxyEndpoint> _defaultEndpoints;
    private readonly IReadOnlyDictionary<string, IReadOnlyList<ProxyEndpoint>> _overrides;
    private readonly IReadOnlyDictionary<string, string> _hosts;

    private BalancerProxyCatalog(
        IReadOnlyList<ProxyEndpoint> defaultEndpoints,
        IReadOnlyDictionary<string, IReadOnlyList<ProxyEndpoint>> overrides,
        IReadOnlyDictionary<string, string> hosts)
    {
        _defaultEndpoints = defaultEndpoints;
        _overrides = overrides;
        _hosts = hosts;
    }

    public static BalancerProxyCatalog Empty { get; } = new(
        [],
        new Dictionary<string, IReadOnlyList<ProxyEndpoint>>(StringComparer.OrdinalIgnoreCase),
        new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase));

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

        var pools = new Dictionary<string, IReadOnlyList<ProxyEndpoint>>(StringComparer.OrdinalIgnoreCase);
        foreach (var (poolName, urls) in document.Proxies ?? [])
        {
            if (string.IsNullOrWhiteSpace(poolName))
                throw new InvalidOperationException("Proxy pool name cannot be empty.");
            if (IsDirectLiteral(poolName) || string.Equals(poolName, "true", StringComparison.OrdinalIgnoreCase))
                throw new InvalidOperationException($"Proxy pool name '{poolName}' is reserved.");
            if (urls is null || urls.Count == 0)
                throw new InvalidOperationException($"Proxy pool '{poolName}' must contain at least one URL.");
            pools[poolName] = ParseUrlList($"pool '{poolName}'", urls);
        }

        IReadOnlyList<ProxyEndpoint> defaultEndpoints = [];
        if (!string.IsNullOrWhiteSpace(document.DefaultProxy) && !IsDirectLiteral(document.DefaultProxy))
        {
            if (!pools.TryGetValue(document.DefaultProxy.Trim(), out var resolvedDefault))
                throw new InvalidOperationException(
                    $"Default proxy pool '{document.DefaultProxy}' is not defined under 'proxies'.");
            defaultEndpoints = resolvedDefault;
        }

        var overrides = new Dictionary<string, IReadOnlyList<ProxyEndpoint>>(StringComparer.OrdinalIgnoreCase);
        var hosts = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var (providerId, balancer) in document.Balancers ?? [])
        {
            if (string.IsNullOrWhiteSpace(providerId))
                throw new InvalidOperationException("Proxy balancer id cannot be empty.");
            if (balancer is null)
                continue;

            if (!string.IsNullOrWhiteSpace(balancer.Host))
                hosts[providerId] = balancer.Host.Trim();

            if (balancer.Proxy is not null)
                overrides[providerId] = ParseBalancerProxy(providerId, balancer.Proxy, pools);
        }

        return new BalancerProxyCatalog(defaultEndpoints, overrides, hosts);
    }

    public IReadOnlyList<ProxyEndpoint> Endpoints(string providerId) =>
        _overrides.TryGetValue(providerId, out var endpoints) ? endpoints : _defaultEndpoints;

    public string? Host(string providerId) =>
        _hosts.TryGetValue(providerId, out var host) ? host : null;

    public IReadOnlyList<ProxyEndpoint> AllEndpoints =>
        _defaultEndpoints
            .Concat(_overrides.Values.SelectMany(endpoints => endpoints))
            .DistinctBy(endpoint => endpoint.Key)
            .ToArray();

    private static IReadOnlyList<ProxyEndpoint> ParseBalancerProxy(
        string providerId,
        object rawProxy,
        IReadOnlyDictionary<string, IReadOnlyList<ProxyEndpoint>> pools)
    {
        if (rawProxy is bool flag)
        {
            if (!flag)
                return [];
            throw new InvalidOperationException(
                $"Balancer '{providerId}' sets proxy to true without specifying a pool name or URLs.");
        }

        if (rawProxy is string text)
        {
            var trimmed = text.Trim();
            if (string.IsNullOrEmpty(trimmed) || IsDirectLiteral(trimmed))
                return [];
            if (string.Equals(trimmed, "true", StringComparison.OrdinalIgnoreCase))
                throw new InvalidOperationException(
                    $"Balancer '{providerId}' sets proxy to true without specifying a pool name or URLs.");
            if (!pools.TryGetValue(trimmed, out var pool))
                throw new InvalidOperationException(
                    $"Balancer '{providerId}' references unknown proxy pool '{trimmed}'.");
            return pool;
        }

        if (rawProxy is IDictionary<object, object> map)
        {
            var enabled = false;
            var urls = new List<string>();
            foreach (var (rawKey, rawValue) in map)
            {
                var key = rawKey?.ToString()?.Trim();
                if (string.Equals(key, "enabled", StringComparison.OrdinalIgnoreCase))
                {
                    enabled = rawValue switch
                    {
                        bool b => b,
                        string s when bool.TryParse(s, out var parsed) => parsed,
                        null => false,
                        _ => throw new InvalidOperationException(
                            $"Balancer '{providerId}' has an invalid 'proxy.enabled' value."),
                    };
                }
                else if (string.Equals(key, "urls", StringComparison.OrdinalIgnoreCase))
                {
                    if (rawValue is IEnumerable<object> list)
                    {
                        foreach (var item in list)
                        {
                            if (item is not null)
                                urls.Add(item.ToString() ?? string.Empty);
                        }
                    }
                    else if (rawValue is not null)
                    {
                        throw new InvalidOperationException(
                            $"Balancer '{providerId}' has an invalid 'proxy.urls' value.");
                    }
                }
                else
                {
                    throw new InvalidOperationException(
                        $"Balancer '{providerId}' contains unknown proxy property '{key}'.");
                }
            }

            if (!enabled)
                return [];
            if (urls.Count == 0)
                throw new InvalidOperationException(
                    $"Proxy is enabled for balancer '{providerId}', but no proxy URLs are configured.");
            return ParseUrlList($"balancer '{providerId}'", urls);
        }

        throw new InvalidOperationException($"Balancer '{providerId}' has an invalid proxy configuration.");
    }

    private static IReadOnlyList<ProxyEndpoint> ParseUrlList(string owner, IReadOnlyList<string> urls)
    {
        var parsed = urls.Select(url => ParseEndpoint(owner, url)).ToArray();
        if (parsed.Select(endpoint => endpoint.Key).Distinct(StringComparer.Ordinal).Count() != parsed.Length)
            throw new InvalidOperationException($"Duplicate proxy URLs configured for {owner}.");
        return parsed;
    }

    private static bool IsDirectLiteral(string value) =>
        value.Trim().ToLowerInvariant() is "false" or "none" or "direct";

    private static ProxyEndpoint ParseEndpoint(string owner, string value)
    {
        if (!Uri.TryCreate(value, UriKind.Absolute, out var uri) ||
            !string.Equals(uri.Scheme, "socks5", StringComparison.OrdinalIgnoreCase) ||
            string.IsNullOrWhiteSpace(uri.Host) || uri.Port is <= 0 or > 65535 ||
            uri.AbsolutePath is not ("" or "/") ||
            !string.IsNullOrEmpty(uri.Query) || !string.IsNullOrEmpty(uri.Fragment))
            throw new InvalidOperationException(
                $"Invalid SOCKS5 proxy URL configured for {owner}.");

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
        public Dictionary<string, List<string>>? Proxies { get; init; } =
            new(StringComparer.OrdinalIgnoreCase);

        public string? DefaultProxy { get; init; }

        public Dictionary<string, BalancerDocument>? Balancers { get; init; } =
            new(StringComparer.OrdinalIgnoreCase);
    }

    private sealed class BalancerDocument
    {
        public object? Proxy { get; init; }
        public string? Host { get; init; }
    }
}
