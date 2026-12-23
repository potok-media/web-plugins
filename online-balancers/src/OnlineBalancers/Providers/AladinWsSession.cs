using System.Collections.Concurrent;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace OnlineBalancers.Providers;

internal sealed partial class AladinWsSession : IDisposable
{
    private const string ChromeUa =
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36";

    private readonly string _wsUrl;
    private readonly string _sid;
    private readonly string _origin;
    private readonly CancellationTokenSource _cts = new();

    private ClientWebSocket? _ws;
    private Task? _workerTask;
    private DateTime _lastActiveAt = DateTime.UtcNow;
    private bool _disposed;

    public string? EdgeHash { get; private set; }
    public string Sid => _sid;

    public AladinWsSession(string wsUrl, string sid, string origin)
    {
        _wsUrl = wsUrl;
        _sid = sid;
        _origin = origin.TrimEnd('/');
    }

    public void Start()
    {
        if (_workerTask is null && !_disposed)
            _workerTask = Task.Run(RunLoopAsync);
    }

    public void Touch() => _lastActiveAt = DateTime.UtcNow;

    private async Task RunLoopAsync()
    {
        const int maxAttempts = 20;
        var attempt = 0;

        while (!_cts.IsCancellationRequested && attempt < maxAttempts)
        {
            if (DateTime.UtcNow - _lastActiveAt > TimeSpan.FromMinutes(15))
                break;

            if (attempt > 0)
            {
                var delaySec = Math.Min((int)Math.Pow(2, attempt - 1), 30);
                try
                {
                    await Task.Delay(TimeSpan.FromSeconds(delaySec), _cts.Token);
                }
                catch (OperationCanceledException)
                {
                    break;
                }
            }

            attempt++;

            try
            {
                await ConnectAndStreamAsync();
            }
            catch (OperationCanceledException)
            {
                break;
            }
            catch
            {
                // Reconnect on connection failure.
            }
        }
    }

    private async Task ConnectAndStreamAsync()
    {
        var ts = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var wsEndpoint = $"{_wsUrl}?sid={Uri.EscapeDataString(_sid)}&v=2.1&t={ts}";

        using var ws = new ClientWebSocket();
        _ws = ws;
        ws.Options.SetRequestHeader("Origin", _origin);
        ws.Options.SetRequestHeader("User-Agent", ChromeUa);
        ws.Options.KeepAliveInterval = TimeSpan.FromSeconds(20);

        using var linkedCts = CancellationTokenSource.CreateLinkedTokenSource(_cts.Token);
        linkedCts.CancelAfter(TimeSpan.FromHours(4));

        await ws.ConnectAsync(new Uri(wsEndpoint), linkedCts.Token);

        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var playbackStartMsg = JsonSerializer.Serialize(new
        {
            type = "playback_start",
            current_time = 0,
            resolution = "1080",
            track_id = "1",
            speed = 1,
            subtitle = -1,
            ts = now,
        });
        await SendTextAsync(ws, playbackStartMsg, linkedCts.Token);

        var initMsg = JsonSerializer.Serialize(new
        {
            type = "init",
            current_time = 0,
            resolution = "1080",
            track_id = "1",
            speed = 1,
            subtitle = -1,
            ts = now + 1,
        });
        await SendTextAsync(ws, initMsg, linkedCts.Token);

        using var heartbeatCts = new CancellationTokenSource();
        var heartbeatTask = Task.Run(async () =>
        {
            while (!heartbeatCts.IsCancellationRequested && ws.State == WebSocketState.Open)
            {
                try
                {
                    await Task.Delay(TimeSpan.FromSeconds(30), heartbeatCts.Token);
                    if (ws.State != WebSocketState.Open)
                        break;

                    var curTs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
                    var playingMsg = JsonSerializer.Serialize(new
                    {
                        type = "playing",
                        current_time = 0,
                        resolution = "1080",
                        track_id = "1",
                        speed = 1,
                        subtitle = -1,
                        ts = curTs,
                    });
                    await SendTextAsync(ws, playingMsg, heartbeatCts.Token);
                }
                catch
                {
                    break;
                }
            }
        });

        var buffer = new byte[8192];
        try
        {
            while (!linkedCts.IsCancellationRequested && ws.State == WebSocketState.Open)
            {
                var result = await ws.ReceiveAsync(new ArraySegment<byte>(buffer), linkedCts.Token);
                if (result.MessageType == WebSocketMessageType.Close)
                    break;

                var text = Encoding.UTF8.GetString(buffer, 0, result.Count);
                var match = EdgeHashRegex().Match(text);
                if (match.Success)
                {
                    EdgeHash = match.Groups[1].Value;
                    AladinSessionManager.SetGlobalEdgeHash(EdgeHash);
                }
            }
        }
        finally
        {
            heartbeatCts.Cancel();
            try { await heartbeatTask; } catch { }
            if (ws.State == WebSocketState.Open)
            {
                try
                {
                    await ws.CloseOutputAsync(WebSocketCloseStatus.NormalClosure, "Closing", CancellationToken.None);
                }
                catch { }
            }
        }
    }

    private static async Task SendTextAsync(ClientWebSocket ws, string message, CancellationToken ct)
    {
        if (ws.State != WebSocketState.Open)
            return;
        var bytes = Encoding.UTF8.GetBytes(message);
        await ws.SendAsync(new ArraySegment<byte>(bytes), WebSocketMessageType.Text, true, ct);
    }

    public void Dispose()
    {
        if (_disposed)
            return;
        _disposed = true;
        _cts.Cancel();
        _cts.Dispose();
        _ws?.Dispose();
    }

    [GeneratedRegex("\"edge_hash\"\\s*:\\s*\"([^\"]+)\"", RegexOptions.Compiled)]
    private static partial Regex EdgeHashRegex();
}

internal static class AladinSessionManager
{
    private static readonly ConcurrentDictionary<string, AladinWsSession> Sessions = new(StringComparer.Ordinal);
    private static string? _globalEdgeHash;
    private static DateTime _globalEdgeHashTime = DateTime.MinValue;

    public static void SetGlobalEdgeHash(string? hash)
    {
        if (!string.IsNullOrEmpty(hash))
        {
            _globalEdgeHash = hash;
            _globalEdgeHashTime = DateTime.UtcNow;
        }
    }

    public static string? GetGlobalEdgeHash()
    {
        if (!string.IsNullOrEmpty(_globalEdgeHash) && DateTime.UtcNow - _globalEdgeHashTime < TimeSpan.FromMinutes(3))
            return _globalEdgeHash;
        return null;
    }

    public static AladinWsSession? GetOrCreate(string? pnr, string? pnk, string origin)
    {
        if (string.IsNullOrWhiteSpace(pnr) || string.IsNullOrWhiteSpace(pnk))
            return null;
        if (!Uri.TryCreate(pnr, UriKind.Absolute, out var uri) ||
            uri.Scheme is not ("ws" or "wss"))
            return null;

        var session = Sessions.GetOrAdd(pnk, sid =>
        {
            var created = new AladinWsSession(pnr, sid, origin);
            created.Start();
            return created;
        });

        session.Touch();
        return session;
    }

    public static string? GetLiveEdgeHash(string? pnk)
    {
        if (!string.IsNullOrEmpty(pnk) && Sessions.TryGetValue(pnk, out var sess) && !string.IsNullOrEmpty(sess.EdgeHash))
            return sess.EdgeHash;

        foreach (var session in Sessions.Values)
        {
            if (!string.IsNullOrEmpty(session.EdgeHash))
                return session.EdgeHash;
        }

        return GetGlobalEdgeHash();
    }
}
