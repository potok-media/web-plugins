export function rawCompatibilityProjection({ mediaType, parsed, titleSeason }) {
  return {
    season: parsed.season !== undefined ? parsed.season
      : mediaType === "tv" ? (titleSeason > 0 ? titleSeason : undefined) : 0,
    episode: parsed.episode,
  };
}
