using System.Text.RegularExpressions;

namespace OnlineBalancers.Providers;

internal sealed record CatalogTrack(int Season, int Episode, string Voice, string? File, string? Data = null)
{
    public string Locator => $"{Season}:{Episode}:{Voice}";
}

internal static class CatalogPlaylist
{
    public static EpisodesResult Episodes(IEnumerable<CatalogTrack> tracks)
    {
        var episodes = tracks.GroupBy(t => (t.Season, t.Episode)).OrderBy(g => g.Key)
            .Select(group =>
            {
                var (season, number) = group.Key;
                var voices = group.DistinctBy(t => t.Voice)
                    .Select(t => new AudioItem(t.Voice, t.Voice, t.Locator)).ToArray();
                return new EpisodeItem($"{season}:{number}", season, number, $"{number} серия",
                    voices[0].Name, null, voices, voices[0].Locator);
            }).ToArray();
        return new(episodes, episodes.LastOrDefault()?.Season ?? 0);
    }

    public static CatalogTrack Select(IEnumerable<CatalogTrack> tracks, PlaybackSelection selection) =>
        tracks.FirstOrDefault(t => (selection.Season == null || selection.Season == t.Season) &&
            (selection.Episode == null || selection.Episode == t.Episode) &&
            (string.IsNullOrEmpty(selection.Voice) || selection.Voice == t.Voice) &&
            (string.IsNullOrEmpty(selection.Locator) || selection.Locator == t.Locator))
        ?? throw new ProviderException("Selected catalog track is unavailable.");

    public static PlaybackVariant[] Variants(string? file)
    {
        var variants = new List<PlaybackVariant>();
        foreach (Match m in Regex.Matches(file?.Trim() ?? "",
                     @"(?:^|\[(\d{3,4})p?\]\s*)((?:https?:)?//[^\s,\[|]+)", RegexOptions.IgnoreCase))
        {
            var link = m.Groups[2].Value;
            if (link.StartsWith("//")) link = "https:" + link;
            if (!Uri.TryCreate(link, UriKind.Absolute, out var uri) || uri.IsLoopback ||
                uri.UserInfo.Length != 0 || uri.HostNameType != UriHostNameType.Dns ||
                !uri.Host.Contains('.') || !uri.IsDefaultPort) continue;
            variants.Add(new(uri.AbsoluteUri, m.Groups[1].Success ? m.Groups[1].Value + "p" : "auto"));
        }
        return variants.DistinctBy(v => v.Url)
            .OrderByDescending(v => int.TryParse(v.Quality?.TrimEnd('p'), out var q) ? q : 0).ToArray();
    }

    public static ResolvedPlayback Playback(CatalogTrack track)
    {
        var variants = Variants(track.File);
        if (variants.Length == 0) throw new ProviderException("No direct media link in playlist.");
        return new(variants[0].Url, variants[0].Quality, track.Voice, Variants: variants);
    }
}
