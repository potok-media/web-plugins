using System.Text.Json.Serialization;

namespace OnlineBalancers;

public sealed record ProviderDescriptor(
    string Id,
    string Name,
    string Category = "general",
    string Access = "free",
    string? AuthMode = null,
    bool Adult = false,
    bool Slow = false)
{
    public bool RequiresAccount => string.Equals(Access, "account", StringComparison.OrdinalIgnoreCase);
}

public sealed record SourceItem(
    string Provider,
    string ProviderName,
    string SourceId,
    string Title,
    string? OriginalTitle,
    int? Year,
    string? Poster,
    string Quality,
    string? Voice,
    string MediaType,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? MediaId = null);

public sealed record AudioItem(string Id, string Name, string Locator, string? Url = null);

public sealed record EpisodeItem(
    string Id,
    int Season,
    double Number,
    string Title,
    string? Voice,
    string? Url,
    IReadOnlyList<AudioItem> Audios,
    [property: JsonIgnore]
    string? Locator);

public sealed record EpisodesResult(IReadOnlyList<EpisodeItem> Episodes, int SeasonsCount);

public sealed record PlaybackVariant(
    string Url,
    string? Quality = null);

public sealed record ResolvedPlaybackVoice(
    string Id,
    string? Name,
    IReadOnlyList<PlaybackVariant> Qualities,
    IReadOnlyDictionary<string, string>? Headers = null);

public sealed record ResolvedPlaybackPlayer(
    string Id,
    string Name,
    IReadOnlyList<ResolvedPlaybackVoice> Voices);

public sealed record ResolvedPlayback(
    string Url,
    string? Quality = null,
    string? Voice = null,
    IReadOnlyDictionary<string, string>? Headers = null,
    IReadOnlyList<PlaybackVariant>? Variants = null,
    string? Player = null,
    IReadOnlyList<ResolvedPlaybackPlayer>? Players = null);

public sealed record SearchResponse(IReadOnlyList<SourceItem> Items, IReadOnlyDictionary<string, string> Errors);

/// <summary>
/// One NDJSON line of the streaming search response: a provider's result (or soft error)
/// as soon as it finishes. The stream always ends with a "done" chunk carrying the full
/// ranked SearchResponse.
/// </summary>
public sealed record ProviderSearchChunk(
    string Type,
    string Provider,
    IReadOnlyList<SourceItem>? Items = null,
    string? Error = null);

public sealed record SearchDoneChunk(string Type, SearchResponse Response);

public sealed record PlaybackResponse(
    string StreamUrl,
    string StreamType,
    string? Quality = null,
    string? Voice = null,
    IReadOnlyDictionary<string, string>? Headers = null,
    IReadOnlyList<PlaybackVariant>? Variants = null,
    string? Player = null,
    IReadOnlyList<PlaybackPlayer>? Players = null);

public sealed record PlaybackPlayer(
    string Id,
    string Name,
    IReadOnlyList<PlaybackVoice> Voices);

public sealed record PlaybackVoice(
    string Id,
    string? Name,
    IReadOnlyList<PlaybackQuality> Qualities);

public sealed record PlaybackQuality(
    string Id,
    string? Name,
    string StreamUrl,
    string StreamType);

public sealed record PlaybackBatchItemResponse(
    string Id,
    PlaybackResponse? Playback = null,
    string? Error = null);

public sealed record PlaybackBatchResponse(IReadOnlyList<PlaybackBatchItemResponse> Items);

public sealed record LazyStreamItemResponse(string Id, string StreamUrl);

public sealed record LazyStreamBatchResponse(IReadOnlyList<LazyStreamItemResponse> Items);

public sealed record DeviceCodeResponse(
    string Code,
    string UserCode,
    string VerificationUri,
    int? ExpiresIn,
    int? Interval);

public sealed record AccountConnectionResponse(ProviderAccount Account);
