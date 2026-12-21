import { PotokSDK } from 'potok-sdk';
import { post } from '../utils/http.js';
import { streamHash } from '../utils/hash.js';
import { resolveSearchEngineUrl } from '../utils/config.js';
import { mediaLayout } from '../utils/media.js';

// TMDB seasons + episodes (used by the season-override editor to pick the correct mapping).
export async function getSeasonsMetadata(stream, context) {
  const seasons = new Map();
  for (const part of context.media?.parts || []) {
    if (String(part.externalIds?.tmdb) !== String(context.tmdbId)) continue;
    for (const video of part.videos || []) {
      const {tmdbSeason: seasonNumber, tmdbEpisode: episodeNumber} = video;
      if (!Number.isInteger(seasonNumber) || !Number.isInteger(episodeNumber)) continue;
      if (!seasons.has(seasonNumber)) seasons.set(seasonNumber, {seasonNumber, episodes:[]});
      seasons.get(seasonNumber).episodes.push({id:video.id, seasonNumber, episodeNumber,
        name:video.title, overview:video.overview, stillPath:video.thumbnail, airDate:video.released?.slice(0,10)});
    }
  }
  return [...seasons.values()].sort((a,b) => a.seasonNumber - b.seasonNumber);
}

// Upsert ONE source-season's mapping into the SearchEngine per-season override. sourceSeason may be null (the
// sentinel bucket for files with no parseable season). offset is computed by the UI on RAW parsed episodes.
export async function saveSeasonOverride(stream, context, sourceSeason, targetSeason, offset) {
  const searchEngineUrl = await resolveSearchEngineUrl();
  if (!searchEngineUrl) {
    throw new Error(PotokSDK.i18n.t("potok-torrents:errors.noSearchUrl"));
  }
  const hash = streamHash(stream);
  const res = await post(`${searchEngineUrl}/api/v1/torrents/overrides/${hash}/season`, {
    sourceSeason: sourceSeason === undefined ? null : sourceSeason,
    targetSeason,
    offset
  });
  if (res.status !== 200) {
    throw new Error(`Save override failed with status ${res.status}`);
  }
}

// Reset ONE source season's override (delete the entry → that season falls back to auto-parse).
export async function clearSeasonOverride(stream, context, sourceSeason) {
  const searchEngineUrl = await resolveSearchEngineUrl();
  if (!searchEngineUrl) {
    throw new Error(PotokSDK.i18n.t("potok-torrents:errors.noSearchUrl"));
  }
  const hash = streamHash(stream);
  const q = (sourceSeason === undefined || sourceSeason === null) ? "" : `?sourceSeason=${encodeURIComponent(sourceSeason)}`;
  const res = await post(`${searchEngineUrl}/api/v1/torrents/overrides/${hash}/season/remove${q}`, {});
  if (res.status !== 200) {
    throw new Error(`Reset override failed with status ${res.status}`);
  }
}

// Phase 2: upsert ONE file's override. mode "anchor" = renumber the run from this file; "pin" = fix just this
// file (specials) without shifting neighbours. Keyed by the torrent file id.
export async function saveFileOverride(stream, context, fileId, season, episode, mode) {
  const searchEngineUrl = await resolveSearchEngineUrl();
  if (!searchEngineUrl) {
    throw new Error(PotokSDK.i18n.t("potok-torrents:errors.noSearchUrl"));
  }
  const hash = streamHash(stream);
  const res = await post(`${searchEngineUrl}/api/v1/torrents/overrides/${hash}/file`, {
    fileId: String(fileId),
    season,
    episode,
    mode: mode === "pin" ? "pin" : "anchor"
  });
  if (res.status !== 200) {
    throw new Error(`Save file override failed with status ${res.status}`);
  }
}

// Reset ONE file's override (delete the entry → that file falls back to season_map / auto-parse).
export async function clearFileOverride(stream, context, fileId) {
  const searchEngineUrl = await resolveSearchEngineUrl();
  if (!searchEngineUrl) {
    throw new Error(PotokSDK.i18n.t("potok-torrents:errors.noSearchUrl"));
  }
  const hash = streamHash(stream);
  const res = await post(`${searchEngineUrl}/api/v1/torrents/overrides/${hash}/file/remove?fileId=${encodeURIComponent(fileId)}`, {});
  if (res.status !== 200) {
    throw new Error(`Reset file override failed with status ${res.status}`);
  }
}

// Canonical picker result. Raw file identity and the chosen ARM placement remain
// separate; a scoped anchor renumbers only the exact files the user selected.
export async function saveEpisodeBinding(stream, context, override) {
  const searchEngineUrl = await resolveSearchEngineUrl();
  if (!searchEngineUrl) throw new Error(PotokSDK.i18n.t("potok-torrents:errors.noSearchUrl"));
  const target = override?.armTarget;
  const layout = mediaLayout(context.media);
  if (override?.fileId == null || !String(override.fileId) || !streamHash(stream)
     || !target?.workId || !target.entryId || !target.episodeId
     || (context.workId && context.workId !== target.workId)
     || (context.media && (layout?.work.id !== target.workId || !layout.groups.some(group=>
       group.id === target.entryId && group.episodes.some(video=>video.id === target.episodeId))))) {
    throw new Error("Invalid ARM episode binding");
  }
  const scopeFileIds = override.scopeFileIds?.map(String);
  if (scopeFileIds && (scopeFileIds[0] !== String(override.fileId) || new Set(scopeFileIds).size !== scopeFileIds.length)) {
    throw new Error("The anchor file must belong to its selected scope");
  }
  const response = await post(`${searchEngineUrl}/api/v1/torrents/overrides/${streamHash(stream)}/file`, {
    fileId: String(override.fileId),
    season: null,
    episode: null,
    mode: override.mode === "pin" ? "pin" : "anchor",
    armTarget: { workId: target.workId, entryId: target.entryId, episodeId: target.episodeId },
    scopeFileIds,
  });
  if (response.status !== 200) throw new Error(`Save episode binding failed with status ${response.status}`);
}
