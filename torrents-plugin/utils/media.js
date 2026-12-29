import { resolveEntryHint } from './entryHint.js';
import { TorrentParser } from './parser.js';

export function positiveId(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : undefined;
}

export function mediaSearch(query) {
  const parts = query.media?.parts || [];
  const part = parts.find(p => p.id === query.media.mediaId);
  if (!part) return query;
  const names = parts.flatMap(p => [p.title, p.info?.originalTitle, p.info?.anime?.romaji,
    p.info?.anime?.english, ...(p.info?.anime?.synonyms || [])]);
  return { ...query, title: part.title || query.title,
    originalTitle: part.info?.originalTitle || query.originalTitle,
    englishTitle: part.info?.anime?.english || query.englishTitle,
    romajiTitle: part.info?.anime?.romaji || query.romajiTitle,
    searchAliases: [...new Set([query.title, ...(query.searchAliases || []), ...names].filter(Boolean))] };
}

function uniqueIds(items) {
  const seen = new Set(), repeated = new Set();
  for (const item of items) {
    if (seen.has(item.id)) repeated.add(item.id);
    seen.add(item.id);
  }
  return items.filter(item=>item.id && !repeated.has(item.id));
}

export function confirmedCoordinate({tmdbSeason:season,tmdbEpisode:episode}) {
  return Number.isSafeInteger(season) && season >= 0 && Number.isSafeInteger(episode) && episode > 0
    ? {season,episode} : undefined;
}

export function catalogFiller(video) {
  const disputed = video.fillerConflict === true || video.filler?.disputed === true;
  const status = video.isRecap ? 'recap' : video.isMixedFiller ? 'mixed' : video.isFiller ? 'filler'
    : video.filler?.status ?? video.episodeKind ?? (disputed ? 'unknown' : null);
  return status ? {status,disputed,confidence:video.filler?.confidence ?? null} : null;
}

export function mediaLayout(media) {
  if (!media?.parts?.length) return null;
  return {work:{id:media.titleId}, groups:uniqueIds(media.parts).map(part => ({
    id:part.id, mediaType:part.mediaType, title:part.title, titles:{original:part.info?.originalTitle,en:part.info?.anime?.english},
    tmdbShow:part.externalIds?.tmdb, tmdbSeason:part.tmdbSeason?.number,
    episodes:uniqueIds(part.videos || []),
  }))};
}

export function bindFiles(files, context, layout, releaseTitle, fileMap, overrides) {
  const pinned = new Map(overrides.map(binding => [String(binding.fileId), binding]));
  const byCoordinate = new Map();
  const byEpisodeOnly = new Map();
  const byId = new Map();
  const hint = resolveEntryHint(releaseTitle, layout, context.tmdbId);
  const releaseSeasons = TorrentParser.evidence(() => TorrentParser.extractSeasonEpisode(releaseTitle || '')).seasons;
  const isMultiSeasonRelease = Array.isArray(releaseSeasons) && releaseSeasons.length > 1;
  const groups = layout?.groups || [];
  const episodeOnlyGroups = isMultiSeasonRelease
    ? []
    : hint
      ? groups.filter(group => group.id === hint)
      : groups.length === 1
        ? groups
        : [];

  for (const group of groups) {
    for (const video of group.episodes) {
      const placement = {group,video};
      byId.set(JSON.stringify([group.id,video.id]),placement);
      function add(s,e) {
        if (!Number.isInteger(s) || !Number.isFinite(e)) return;
        const key = `${s}:${e}`;
        if (!byCoordinate.has(key)) byCoordinate.set(key,placement);
        else if (byCoordinate.get(key) !== placement) byCoordinate.set(key,null);
      }
      if (group.tmdbShow && String(group.tmdbShow) === String(context.tmdbId)) {
        if (confirmedCoordinate(video)) {
          add(video.tmdbSeason, video.tmdbEpisode);
        } else if (Number.isInteger(group.tmdbSeason) && group.tmdbSeason > 0 && video.season !== 0) {
          add(group.tmdbSeason, video.episode);
        } else if (Number.isInteger(video.season) && video.season >= 0 && Number.isFinite(video.episode)) {
          add(video.season, video.episode);
        }
      }
      if (hint === group.id || groups.length === 1) {
        add(video.season, video.episode);
        if (Number.isInteger(group.tmdbSeason) && group.tmdbSeason > 0 && video.season !== 0) {
          add(group.tmdbSeason, video.episode);
        }
      }
    }
  }

  for (const group of episodeOnlyGroups) {
    const positiveSeasons = new Set(
      group.episodes.map(v => v.tmdbSeason ?? v.season).filter(s => Number.isInteger(s) && s > 0),
    );
    if (positiveSeasons.size > 1) continue;
    for (const video of group.episodes) {
      if (video.season === 0 || video.tmdbSeason === 0) continue;
      const ep = confirmedCoordinate(video) ? video.tmdbEpisode : video.episode;
      if (!Number.isFinite(ep)) continue;
      const epKey = String(ep);
      const placement = {group, video};
      if (!byEpisodeOnly.has(epKey)) byEpisodeOnly.set(epKey, placement);
      else if (byEpisodeOnly.get(epKey) !== placement) byEpisodeOnly.set(epKey, null);
    }
  }

  const only = groups.length === 1 ? groups[0] : null;
  const movie = context.type === 'movie' && files.length === 1 && only?.mediaType === 'movie'
    && only.episodes.length === 1 ? {group:only, video:only.episodes[0]} : null;
  return files.map(file => {
    const saved = fileMap[file.id];
    const pin = pinned.get(file.id);
    const key = `${file.season}:${file.episode}`;
    const seasonlessMatch = file.season == null && Number.isFinite(file.episode)
      ? byEpisodeOnly.get(String(file.episode))
      : undefined;
    const placement = pin ? byId.get(JSON.stringify([pin.entryId,pin.episodeId]))
      : saved?.armTarget || file.rawEvidence?.episodeEnd != null ? null : movie ?? byCoordinate.get(key) ?? seasonlessMatch;
    if (!placement) return {...file,title:file.fileName || file.title,episodeId:null,
      resolutionState:saved?.armTarget || byCoordinate.get(key) === null || seasonlessMatch === null ? 'ambiguous' : 'unresolved'};
    const {group,video} = placement;
    const tmdb = group.tmdbShow && String(group.tmdbShow) === String(context.tmdbId)
      && confirmedCoordinate(video);
    const resolvedSeason = tmdb ? video.tmdbSeason : (pin ? file.season : (file.season ?? video.season));
    const resolvedEpisode = tmdb ? video.tmdbEpisode : (pin ? file.episode : (file.episode ?? video.episode));
    return {...file, mediaId:group.id, videoId:video.id, entryId:group.id,
      tmdbId:positiveId(group.tmdbShow), tmdbSeason:video.tmdbSeason, tmdbEpisode:video.tmdbEpisode,
      season:resolvedSeason, episode:resolvedEpisode,
      title:video.title || file.title, overview:video.overview, runtime:video.runtime, stillPath:video.thumbnail,
      airDate:video.released?.slice(0,10), displayOrdinal:String(video.episode ?? ''),
      groupTitle:group.title,groupKind:video.season === 0 ? 'specials' : 'season',
      episodeKind:video.episodeKind,segments:video.segments,
      isFiller:video.isFiller,isMixedFiller:video.isMixedFiller,isRecap:video.isRecap,
      fillerSources:video.fillerSources,fillerConflict:video.fillerConflict,
      filler:catalogFiller(video),
      resolutionState:'resolved',bindingMethod:pin?.method || 'catalog-coordinate',
      ...(pin && {episodeId:pin.episodeId,entryId:pin.entryId,targets:pin.targets}),
    };
  });
}
