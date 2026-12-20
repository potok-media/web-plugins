import { matchPart, partById, sdkMedia } from '../search/mediaParts.js';

// Saved playlist rows may retain just the two catalog keys.
export function restoreEpisode(row, context) {
  if (!row?.mediaId || !row.videoId || (row.tmdbId && row.tmdbSeason != null && row.tmdbEpisode != null)) return row;
  const part = partById(sdkMedia(context), row.mediaId);
  const video = part?.videos?.find(v => v.id === row.videoId);
  return video ? { ...row, ...tmdbProjection(part, video) } : row;
}

function tmdbProjection(part, video) {
  const tmdbId = Number(part.externalIds?.tmdb);
  return {
    tmdbId: Number.isSafeInteger(tmdbId) && tmdbId > 0 ? tmdbId : undefined,
    tmdbSeason: video.tmdbSeason, tmdbEpisode: video.tmdbEpisode,
  };
}

function attachVideo(row, part, video) {
  const status = video.isRecap ? 'recap' : video.isMixedFiller ? 'mixed' : video.isFiller ? 'filler' : null;
  return {
    ...row, mediaId: part.id, videoId: video.id,
    title: video.title || row.title, groupTitle: part.title,
    overview: video.overview, stillPath: video.thumbnail, airDate: video.released?.slice(0, 10),
    ...tmdbProjection(part, video),
    episodeKind: video.episodeKind, isFiller: video.isFiller, isMixedFiller: video.isMixedFiller,
    isRecap: video.isRecap, segments: video.segments,
    fillerSources: video.fillerSources, fillerConflict: video.fillerConflict,
    filler: status ? { status, disputed: video.fillerConflict === true, confidence: null } : null,
  };
}

export function releaseRows(rows, stream, context) {
  const media = sdkMedia(context);
  const part = matchPart(stream, media);
  let season = stream.releaseSeason;
  if (part?.id.startsWith('mal:')) {
    if (part.providerSeason) season = part.providerSeason;
    else if (part.id === media.titleId && media.parts.some(p => p.providerSeason > 1)) season = 1;
  }
  if (!Number.isInteger(season) || season < 1) return rows;
  const seasons = new Set(rows.map(row => row.season).filter(n => n > 0));
  if (stream.sharedSeasons && (!seasons.has(1) || !seasons.has(season))) return [];
  // A standalone sequel often restarts its native numbering at S01.
  if (seasons.size === 1 && seasons.has(1)) return rows;
  return rows.filter(row => row.season === season || (!stream.sharedSeasons && row.season === 0));
}

export function identifyEpisodes(rows, stream, context) {
  const media = sdkMedia(context);
  const part = matchPart(stream, media);
  if (!part) return rows;
  const videos = (part.videos || []).filter(video => typeof video?.id === 'string' && video.id);
  if (part.mediaType === 'movie') {
    if (rows.length !== 1) return rows;
    const video = videos.length === 1 ? videos[0]
      : videos.find(v => part.id === media.mediaId && v.id === media.videoId);
    return [video ? attachVideo(rows[0], part, video) : { ...rows[0], mediaId: part.id }];
  }

  // Both numbering systems are evidence, not precedence. Conflicts stay provider-native.
  const coordinates = new Map();
  function add(season, number, video) {
    if (!Number.isInteger(season) || !Number.isFinite(number)) return;
    const key = `${season}:${number}`;
    if (!coordinates.has(key)) coordinates.set(key, video);
    else if (coordinates.get(key) !== video) coordinates.set(key, null);
  }
  // Apply the Core alias per source, before merging voices across providers.
  const alias = part.providerSeason;
  const multi = alias > 1 && rows.some(row => row.season === 1) && rows.some(row => row.season === alias);
  const useAlias = Number.isInteger(alias) && alias > 1
    && rows.every(row => row.season === alias || row.season === 0);
  for (const video of videos) {
    add(video.season, video.episode, video);
    add(video.tmdbSeason, video.tmdbEpisode, video);
    if (useAlias && video.season === 1) add(alias, video.episode, video);
  }
  return rows.map(row => {
    if (multi && row.season !== 0) return row;
    const video = coordinates.get(`${row.season}:${row.episode}`);
    return video ? attachVideo(row, part, video) : row;
  });
}
