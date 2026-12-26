using System.Net;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace OnlineBalancers.Providers;

internal static partial class AladinWsSession
{
    private const string ChromeUa =
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36";

    // The hash is only consumed while resolving playback. No session should outlive that call.
    public static async Task<string?> TryGetEdgeHashAsync(
        string? pnr, string? pnk, string origin, CancellationToken cancellationToken)
    {
        cancellationToken.ThrowIfCancellationRequested();
        if (string.IsNullOrWhiteSpace(pnk) || !Uri.TryCreate(pnr, UriKind.Absolute, out var uri)
            || uri.Scheme is not ("ws" or "wss"))
            return null;

        using var budget = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        budget.CancelAfter(TimeSpan.FromSeconds(3));
        using var ws = new ClientWebSocket();
        if (ProxyRouteScope.Current is { } proxy)
            ws.Options.Proxy = new WebProxy(proxy.ProxyUri) { Credentials = proxy.Credentials };
        ws.Options.SetRequestHeader("Origin", origin.TrimEnd('/'));
        ws.Options.SetRequestHeader("User-Agent", ChromeUa);
        try
        {
            var ts = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            await ws.ConnectAsync(new Uri($"{pnr}?sid={Uri.EscapeDataString(pnk)}&v=2.1&t={ts}"), budget.Token);
            foreach (var type in new[] { "playback_start", "init" })
            {
                var message = JsonSerializer.SerializeToUtf8Bytes(new
                {
                    type,
                    current_time = 0,
                    resolution = "1080",
                    track_id = "1",
                    speed = 1,
                    subtitle = -1,
                    ts = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),
                });
                await ws.SendAsync(message.AsMemory(), WebSocketMessageType.Text, true, budget.Token);
            }

            var buffer = new byte[8192];
            var count = 0;
            while (ws.State == WebSocketState.Open && count < buffer.Length)
            {
                var result = await ws.ReceiveAsync(buffer.AsMemory(count), budget.Token);
                if (result.MessageType == WebSocketMessageType.Close)
                    break;
                count += result.Count;
                if (!result.EndOfMessage)
                    continue;
                var match = EdgeHashRegex().Match(Encoding.UTF8.GetString(buffer, 0, count));
                if (match.Success)
                    return match.Groups[1].Value;
                count = 0;
            }
        }
        catch (Exception exception) when (exception is WebSocketException or OperationCanceledException or HttpRequestException)
        {
            cancellationToken.ThrowIfCancellationRequested();
            // The optional guard fallback timed out or the endpoint was unavailable.
        }
        return null;
    }

    [GeneratedRegex("\"edge_hash\"\\s*:\\s*\"([^\"]+)\"", RegexOptions.Compiled)]
    private static partial Regex EdgeHashRegex();
}
