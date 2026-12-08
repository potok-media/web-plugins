namespace OnlineBalancers;

internal static class ProxyRouteScope
{
    private static readonly AsyncLocal<ProxyEndpoint?> Selected = new();

    public static ProxyEndpoint? Current => Selected.Value;

    public static IDisposable Pin(ProxyEndpoint? endpoint)
    {
        var previous = Selected.Value;
        Selected.Value = endpoint;
        return new Restore(previous);
    }

    private sealed class Restore(ProxyEndpoint? previous) : IDisposable
    {
        private bool _disposed;

        public void Dispose()
        {
            if (_disposed)
                return;
            _disposed = true;
            Selected.Value = previous;
        }
    }
}
