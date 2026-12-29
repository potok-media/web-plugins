using Microsoft.Extensions.Caching.Memory;

namespace OnlineBalancers.Providers;

public sealed class LiftProvider(HttpClient http, IMemoryCache? cache = null)
    : EmbedHlsProvider(http, cache, "lift", "Lift", "https://api.zenithjs.ws");
