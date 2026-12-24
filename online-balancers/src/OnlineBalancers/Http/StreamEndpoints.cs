namespace OnlineBalancers;

public static class StreamEndpoints
{
    public static IEndpointRouteBuilder MapStreamRelay(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapGet("/stream/{token}", async (
            string token,
            HttpRequest request,
            HttpResponse response,
            StreamRelayService relay,
            CancellationToken cancellationToken) =>
        {
            await relay.RelayAsync(token, request, response, cancellationToken);
        });

        endpoints.MapMethods("/stream/lazy/{token}", ["GET", "HEAD"], async (
            string token,
            HttpRequest request,
            LazyStreamTicketService lazyTickets,
            PlaybackService playback,
            CancellationToken cancellationToken) =>
        {
            if (!lazyTickets.TryGet(token, out var ticket) || ticket is null)
                return Results.NotFound();

            try
            {
                var resolved = await playback.ResolveAsync(
                    new PlaybackRequest(
                        ticket.Provider,
                        ticket.Selection.SourceId,
                        ticket.Selection.Query,
                        ticket.Selection.Season,
                        ticket.Selection.Episode,
                        ticket.Selection.Voice,
                        ticket.Selection.Locator,
                        ticket.Account),
                    PublicUrl.Origin(request),
                    ticket.ProxySessionId,
                    cancellationToken);
                return Results.Redirect(resolved.StreamUrl, permanent: false);
            }
            catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
            {
                return Results.StatusCode(499);
            }
            catch (TaskCanceledException)
            {
                return Results.StatusCode(StatusCodes.Status504GatewayTimeout);
            }
            catch (Exception exception) when (exception is ProviderException or HttpRequestException)
            {
                return Results.Problem(exception.Message, statusCode: StatusCodes.Status502BadGateway);
            }
        });

        return endpoints;
    }
}
