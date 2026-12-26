using System.Net;
using System.Text;
using System.Text.RegularExpressions;

namespace OnlineBalancers;

public sealed partial class StreamRelayService(
    IHttpClientFactory clients,
    StreamTicketService tickets)
{
    public async Task RelayAsync(
        string token,
        HttpRequest incoming,
        HttpResponse outgoing,
        CancellationToken cancellationToken)
    {
        var aborted = incoming.HttpContext.RequestAborted;
        using var linked = aborted.CanBeCanceled && aborted != cancellationToken
            ? CancellationTokenSource.CreateLinkedTokenSource(aborted, cancellationToken)
            : null;
        cancellationToken = linked?.Token ?? cancellationToken;
        if (cancellationToken.IsCancellationRequested)
            return;

        if (!tickets.TryGet(token, out var ticket) || ticket is null)
        {
            outgoing.StatusCode = StatusCodes.Status404NotFound;
            return;
        }

        using var route = ProxyRouteScope.Pin(ticket.Proxy);
        using var request = new HttpRequestMessage(HttpMethod.Get, ticket.Target);
        CopyRequestHeader(incoming, request, "Range");
        CopyRequestHeader(incoming, request, "If-None-Match");
        CopyRequestHeader(incoming, request, "If-Modified-Since");
        foreach (var (name, value) in ticket.Headers)
            request.Headers.TryAddWithoutValidation(name, value);

        HttpResponseMessage response;
        try
        {
            response = await clients.CreateClient("stream").SendAsync(
                request,
                HttpCompletionOption.ResponseHeadersRead,
                cancellationToken);
        }
        catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
        {
            return;
        }
        catch (TaskCanceledException)
        {
            if (!outgoing.HasStarted)
                outgoing.StatusCode = StatusCodes.Status504GatewayTimeout;
            return;
        }
        catch (HttpRequestException)
        {
            if (!outgoing.HasStarted)
                outgoing.StatusCode = StatusCodes.Status502BadGateway;
            return;
        }

        using (response)
        {
            outgoing.StatusCode = (int)response.StatusCode;
            CopyResponseHeader(response, outgoing, "Accept-Ranges");
            CopyResponseHeader(response, outgoing, "Cache-Control");
            CopyResponseHeader(response, outgoing, "Content-Range");
            CopyResponseHeader(response, outgoing, "ETag");
            CopyResponseHeader(response, outgoing, "Last-Modified");

            var mediaType = response.Content.Headers.ContentType?.MediaType;
            var isManifest = response.IsSuccessStatusCode && IsManifest(ticket.Target, mediaType);
            try
            {
                if (!isManifest)
                {
                    if (response.Content.Headers.ContentType is not null)
                        outgoing.ContentType = response.Content.Headers.ContentType.ToString();
                    if (response.Content.Headers.ContentLength is { } contentLength)
                        outgoing.ContentLength = contentLength;
                    await response.Content.CopyToAsync(outgoing.Body, cancellationToken);
                    return;
                }

                var manifest = await response.Content.ReadAsStringAsync(cancellationToken);
                var rewritten = RewriteManifest(
                    manifest,
                    response.RequestMessage?.RequestUri ?? ticket.Target,
                    ticket.Headers,
                    PublicUrl.Origin(incoming),
                    ticket.Proxy,
                    ticket.DirectRutubeVariants,
                    cancellationToken);
                outgoing.ContentType = "application/vnd.apple.mpegurl";
                var bytes = Encoding.UTF8.GetBytes(rewritten);
                outgoing.ContentLength = bytes.Length;
                await outgoing.Body.WriteAsync(bytes, cancellationToken);
            }
            catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
            {
                return;
            }
            catch (Exception exception) when (exception is HttpRequestException or TaskCanceledException or IOException)
            {
                if (!outgoing.HasStarted)
                    outgoing.StatusCode = StatusCodes.Status502BadGateway;
            }
        }
    }

    internal string RewriteManifest(
        string manifest,
        Uri manifestUrl,
        IReadOnlyDictionary<string, string> headers,
        string publicOrigin,
        ProxyEndpoint? proxy = null,
        bool directRutubeVariants = false,
        CancellationToken cancellationToken = default)
    {
        var lines = manifest.Replace("\r\n", "\n", StringComparison.Ordinal).Split('\n');
        for (var index = 0; index < lines.Length; index++)
        {
            cancellationToken.ThrowIfCancellationRequested();
            var line = lines[index];
            if (line.Length == 0)
                continue;

            if (!line.StartsWith('#'))
            {
                // Only variant playlists following EXT-X-STREAM-INF are public.
                // Keys, URI attributes and unknown hosts keep their relay tickets.
                if (directRutubeVariants && index > 0 &&
                    lines[index - 1].StartsWith("#EXT-X-STREAM-INF:", StringComparison.Ordinal) &&
                    Uri.TryCreate(manifestUrl, line.Trim(), out var variant) &&
                    variant.Scheme == "https" && variant.UserInfo.Length == 0 &&
                    (variant.Host.EndsWith(".rtbcdn.ru", StringComparison.OrdinalIgnoreCase) ||
                     variant.Host.EndsWith(".rutube.ru", StringComparison.OrdinalIgnoreCase)))
                {
                    lines[index] = variant.AbsoluteUri;
                    continue;
                }
                lines[index] = RelayUrl(line.Trim(), manifestUrl, headers, publicOrigin, proxy);
                continue;
            }

            lines[index] = UriAttributeRegex().Replace(line, match =>
                $"URI=\"{RelayUrl(match.Groups[1].Value, manifestUrl, headers, publicOrigin, proxy)}\"");
        }
        return string.Join('\n', lines);
    }

    private string RelayUrl(
        string value,
        Uri manifestUrl,
        IReadOnlyDictionary<string, string> headers,
        string publicOrigin,
        ProxyEndpoint? proxy)
    {
        if (!Uri.TryCreate(manifestUrl, value, out var absolute) ||
            absolute.Scheme is not ("http" or "https"))
            return value;
        return tickets.Issue(publicOrigin, absolute.AbsoluteUri, headers, proxy);
    }

    private static bool IsManifest(Uri uri, string? mediaType) =>
        uri.AbsolutePath.Contains(".m3u8", StringComparison.OrdinalIgnoreCase) ||
        mediaType?.Contains("mpegurl", StringComparison.OrdinalIgnoreCase) == true;

    private static void CopyRequestHeader(
        HttpRequest incoming,
        HttpRequestMessage outgoing,
        string name)
    {
        if (incoming.Headers.TryGetValue(name, out var value))
            outgoing.Headers.TryAddWithoutValidation(name, value.ToArray());
    }

    private static void CopyResponseHeader(
        HttpResponseMessage incoming,
        HttpResponse outgoing,
        string name)
    {
        if (incoming.Headers.TryGetValues(name, out var values) ||
            incoming.Content.Headers.TryGetValues(name, out values))
            outgoing.Headers[name] = values.ToArray();
    }

    [GeneratedRegex("URI=\"([^\"]+)\"", RegexOptions.IgnoreCase)]
    private static partial Regex UriAttributeRegex();
}
