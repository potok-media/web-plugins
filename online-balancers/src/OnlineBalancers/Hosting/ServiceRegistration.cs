using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Caching.Hybrid;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using OnlineBalancers.Providers;

namespace OnlineBalancers;

public static class ServiceRegistration
{
    public static IServiceCollection AddOnlineBalancers(
        this IServiceCollection services,
        IConfiguration? configuration = null)
    {
        services.AddMemoryCache();
        services.AddHybridCache();
        services.AddCors(options => options.AddDefaultPolicy(policy => policy
            .SetIsOriginAllowed(_ => true)
            .AllowAnyMethod()
            .AllowAnyHeader()
            .AllowCredentials()));
        var proxyCatalog = BalancerProxyCatalog.Load(Path.Combine(AppContext.BaseDirectory, "cfg.yaml"));
        services.AddSingleton(proxyCatalog);
        services.AddSingleton<StickyProxyRouter>();
        services.AddTransient<ProviderHttpLoggingHandler>();
        services.AddHttpClient("upstream", client =>
        {
            client.Timeout = TimeSpan.FromSeconds(20);
            client.DefaultRequestHeaders.UserAgent.ParseAdd(
                "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131 Safari/537.36");
        })
            .AddHttpMessageHandler<ProviderHttpLoggingHandler>()
            .ConfigurePrimaryHttpMessageHandler(serviceProvider => new SessionRoutingHandler(
                serviceProvider.GetRequiredService<BalancerProxyCatalog>().AllEndpoints));
        // A manually supplied Cookie header would follow automatic redirects.
        services.AddHttpClient("fancdn", client => client.Timeout = TimeSpan.FromSeconds(20))
            .ConfigurePrimaryHttpMessageHandler(sp => new SessionRoutingHandler(
                sp.GetRequiredService<BalancerProxyCatalog>().AllEndpoints, allowRedirects: false));
        services.AddHttpClient("stream", client =>
        {
            client.Timeout = Timeout.InfiniteTimeSpan;
            client.DefaultRequestHeaders.UserAgent.ParseAdd(
                "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131 Safari/537.36");
        }).ConfigurePrimaryHttpMessageHandler(serviceProvider => new SessionRoutingHandler(
            serviceProvider.GetRequiredService<BalancerProxyCatalog>().AllEndpoints));

        services.AddSingleton(new FilmixOptions(
            FilmixProvider.NormalizeApiHost(
                configuration?["FILMIX_HOST"] ?? configuration?["Filmix:Host"] ?? proxyCatalog.Host("filmix"))));

        services.AddSingleton<IMediaResolverService>(serviceProvider => new MediaResolverService(
            serviceProvider.GetRequiredService<IHttpClientFactory>().CreateClient("upstream"),
            serviceProvider.GetRequiredService<IMemoryCache>(),
            configuration?["ALLOHA_TOKEN"] ?? configuration?["MediaResolver:AllohaToken"]));

        foreach (var providerType in DiscoverProviderTypes())
        {
            var implementationType = providerType;
            services.AddSingleton(typeof(IOnlineProvider), serviceProvider =>
            {
                var http = serviceProvider
                    .GetRequiredService<IHttpClientFactory>()
                    .CreateClient(implementationType == typeof(FanCdnProvider) ? "fancdn" : "upstream");
                var inner = (IOnlineProvider)ActivatorUtilities.CreateInstance(
                    serviceProvider,
                    implementationType,
                    http,
                    serviceProvider.GetRequiredService<IMemoryCache>());
                // Failure-only structured logging around every provider call (see the
                // decorator): diagnostics in docker logs without changing API behavior.
                return new LoggingOnlineProvider(
                    inner,
                    inner.Id,
                    serviceProvider.GetRequiredService<ILogger<LoggingOnlineProvider>>());
            });
        }

        services.AddSingleton<ProviderRegistry>();
        services.AddSingleton(serviceProvider => new ProviderSearchCoordinator(
            serviceProvider.GetRequiredService<ProviderRegistry>(),
            serviceProvider.GetRequiredService<HybridCache>(),
            serviceProvider.GetRequiredService<StickyProxyRouter>()));
        services.AddSingleton(serviceProvider => new EpisodeService(
            serviceProvider.GetRequiredService<ProviderRegistry>(),
            serviceProvider.GetRequiredService<StickyProxyRouter>()));
        services.AddSingleton<StreamTicketService>();
        services.AddSingleton<LazyStreamTicketService>();
        services.AddSingleton<StreamRelayService>();
        services.AddSingleton(serviceProvider => new PlaybackService(
            serviceProvider.GetRequiredService<ProviderRegistry>(),
            serviceProvider.GetRequiredService<StreamTicketService>(),
            serviceProvider.GetRequiredService<HybridCache>(),
            serviceProvider.GetRequiredService<StickyProxyRouter>()));
        services.AddSingleton<AccountConnectionService>();
        return services;
    }

    private static IReadOnlyList<Type> DiscoverProviderTypes() => typeof(IOnlineProvider).Assembly
        .GetTypes()
        .Where(type => typeof(IOnlineProvider).IsAssignableFrom(type) && type is { IsClass: true, IsAbstract: false })
        // The logging decorator is applied by the registration loop itself — it must never
        // be discovered as a provider implementation.
        .Where(type => type != typeof(LoggingOnlineProvider))
        .OrderBy(type => type.FullName, StringComparer.Ordinal)
        .ToArray();
}
