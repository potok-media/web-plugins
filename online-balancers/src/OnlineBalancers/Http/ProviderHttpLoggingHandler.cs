using Microsoft.Extensions.Logging;

namespace OnlineBalancers;

/// <summary>
/// Emits one concise record for each provider request and includes the complete
/// upstream response body or transport exception when the request fails.
/// </summary>
public sealed class ProviderHttpLoggingHandler(ILogger<ProviderHttpLoggingHandler> logger)
    : DelegatingHandler
{
    protected override async Task<HttpResponseMessage> SendAsync(
        HttpRequestMessage request,
        CancellationToken cancellationToken)
    {
        var method = request.Method.Method;
        var requestUri = Redact(request.RequestUri);
        logger.LogInformation("Provider HTTP request: {Method} {RequestUri}", method, requestUri);

        HttpResponseMessage response;
        try
        {
            response = await base.SendAsync(request, cancellationToken);
        }
        catch (Exception exception) when (!cancellationToken.IsCancellationRequested)
        {
            logger.LogError(
                exception,
                "Provider HTTP request failed: {Method} {RequestUri}",
                method,
                requestUri);
            throw;
        }

        if (response.IsSuccessStatusCode)
            return response;

        try
        {
            var responseBody = await response.Content.ReadAsStringAsync(cancellationToken);
            logger.LogError(
                """
                Provider HTTP response failed: {Method} {RequestUri}
                Status: {StatusCode} {ReasonPhrase}
                Body:
                {ResponseBody}
                """,
                method,
                requestUri,
                (int)response.StatusCode,
                response.ReasonPhrase,
                responseBody);
        }
        catch (Exception) when (cancellationToken.IsCancellationRequested)
        {
            response.Dispose();
            throw;
        }
        catch (Exception exception)
        {
            logger.LogError(
                exception,
                """
                Provider HTTP response failed: {Method} {RequestUri}
                Status: {StatusCode} {ReasonPhrase}
                Body: <failed to read response body>
                """,
                method,
                requestUri,
                (int)response.StatusCode,
                response.ReasonPhrase);
        }

        return response;
    }

    internal static string Redact(Uri? uri)
    {
        if (uri is null)
            return "(unknown URI)";

        if (!uri.IsAbsoluteUri)
        {
            var original = uri.OriginalString;
            var queryIndex = original.IndexOf('?');
            var fragmentIndex = original.IndexOf('#');
            var endIndex = new[] { queryIndex, fragmentIndex }
                .Where(index => index >= 0)
                .DefaultIfEmpty(original.Length)
                .Min();
            return original[..endIndex] + (queryIndex >= 0 ? "?<redacted>" : string.Empty);
        }

        var sanitized = new UriBuilder(uri)
        {
            UserName = string.Empty,
            Password = string.Empty,
            Query = string.Empty,
            Fragment = string.Empty,
        }.Uri.GetLeftPart(UriPartial.Path);

        return sanitized + (string.IsNullOrEmpty(uri.Query) ? string.Empty : "?<redacted>");
    }
}
