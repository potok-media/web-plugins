using System.Collections.Concurrent;
using System.Text;
using System.Text.Json;

namespace OnlineBalancers.Providers;

internal sealed class AladinGuard
{
    private const string ChromeUa =
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36";

    private static readonly TimeSpan Ttl = TimeSpan.FromSeconds(90);

    private readonly string _linkHost;
    private readonly ConcurrentDictionary<string, CachedGuardToken> _tokens = new(StringComparer.Ordinal);
    private readonly SemaphoreSlim _lock = new(1, 1);

    public AladinGuard(string linkHost)
    {
        _linkHost = linkHost.TrimEnd('/');
    }

    public async Task<string?> GetTokenAsync(HttpClient http, CancellationToken cancellationToken)
    {
        var scopeKey = ProxyRouteScope.Current?.Key ?? string.Empty;
        if (_tokens.TryGetValue(scopeKey, out var cached) && DateTime.UtcNow - cached.CreatedAt < Ttl)
            return cached.Token;

        await _lock.WaitAsync(cancellationToken);
        try
        {
            if (_tokens.TryGetValue(scopeKey, out cached) && DateTime.UtcNow - cached.CreatedAt < Ttl)
                return cached.Token;

            var fetched = await FetchTokenAsync(http, cancellationToken);
            if (!string.IsNullOrEmpty(fetched))
            {
                _tokens[scopeKey] = new CachedGuardToken(fetched, DateTime.UtcNow);
                return fetched;
            }

            if (cached is not null && DateTime.UtcNow - cached.CreatedAt < Ttl * 2)
                return cached.Token;

            return null;
        }
        finally
        {
            _lock.Release();
        }
    }

    private async Task<string?> FetchTokenAsync(HttpClient http, CancellationToken cancellationToken)
    {
        try
        {
            using var sarnReq = new HttpRequestMessage(HttpMethod.Get, $"{_linkHost}/sarn");
            sarnReq.Headers.TryAddWithoutValidation("User-Agent", ChromeUa);
            sarnReq.Headers.TryAddWithoutValidation("Referer", $"{_linkHost}/");

            using var sarnResp = await http.SendAsync(sarnReq, HttpCompletionOption.ResponseHeadersRead, cancellationToken);
            if (!sarnResp.IsSuccessStatusCode)
                return null;

            var sarnJson = await sarnResp.Content.ReadAsStringAsync(cancellationToken);
            using var sarnDoc = JsonDocument.Parse(sarnJson);
            var root = sarnDoc.RootElement;

            if (!root.TryGetProperty("challenge", out var challengeProp) ||
                !root.TryGetProperty("nonce", out var nonceProp))
                return null;

            var challenge = challengeProp.GetString();
            var nonce = nonceProp.GetString();
            var uap = root.TryGetProperty("uap", out var uapProp) ? uapProp.GetString() ?? string.Empty : string.Empty;

            if (string.IsNullOrEmpty(challenge) || string.IsNullOrEmpty(nonce))
                return null;

            var proof = AladinBorth.ComputeSha256Hex($"{nonce}||{uap}|||");
            var payload = JsonSerializer.Serialize(new
            {
                challenge,
                proof,
                parentOrigin = string.Empty,
                referrer = $"{_linkHost}/",
            });

            using var vorfReq = new HttpRequestMessage(HttpMethod.Post, $"{_linkHost}/vorf")
            {
                Content = new StringContent(payload, Encoding.UTF8, "application/json"),
            };
            vorfReq.Headers.TryAddWithoutValidation("User-Agent", ChromeUa);
            vorfReq.Headers.TryAddWithoutValidation("Referer", $"{_linkHost}/");

            using var vorfResp = await http.SendAsync(vorfReq, HttpCompletionOption.ResponseHeadersRead, cancellationToken);
            if (!vorfResp.IsSuccessStatusCode)
                return null;

            var vorfJson = await vorfResp.Content.ReadAsStringAsync(cancellationToken);
            using var vorfDoc = JsonDocument.Parse(vorfJson);
            var vRoot = vorfDoc.RootElement;

            if (vRoot.TryGetProperty("ok", out var okProp) && okProp.ValueKind == JsonValueKind.True &&
                vRoot.TryGetProperty("token", out var tokenProp))
            {
                var token = tokenProp.GetString();
                if (!string.IsNullOrEmpty(token))
                    return token;
            }
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            throw;
        }
        catch
        {
            // Ignore guard transport/parse failures and fall back to existing or WS token.
        }

        return null;
    }

    private sealed record CachedGuardToken(string Token, DateTime CreatedAt);
}
