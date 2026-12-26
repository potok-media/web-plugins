import { PotokSDK } from 'potok-sdk';
import { TorrentParser } from '../utils/parser.js';
import { get, parseJson, post } from '../utils/http.js';
import { cleanHash, streamHash } from '../utils/hash.js';
import { resolveTorrUrl, resolveSearchEngineUrl } from '../utils/config.js';
import { bindFiles, mediaLayout, positiveId } from '../utils/media.js';
import { applyCanonicalOverrides } from '../utils/armOverrides.js';
import { rawCompatibilityProjection } from '../utils/releaseManifest.js';
import { attachExternalTracks } from './externalTracks.js';
import { selectedBackend } from '../backends/index.js';
import { issue, requestIssue, responseIssue } from '../utils/issues.js';
import { inspectFiles, sourceForContext } from './backendFiles.js';

const SENTINEL = "_"; // group key for files with no parseable season

// Only transport files and saved overrides require network requests.
async function fetchTorrentData(stream, context, cleanTorrUrl, hash, name) {
  const requestBody = {
    title: stream.title,
    link: stream.url || "",
    magnetUri: stream.magnet || (!stream.url && hash ? `magnet:?xt=urn:btih:${hash}` : ""),
    mediaType: context.type,
    tmdbId: positiveId(context.tmdbId)
  };
  const filesUrl = `${cleanTorrUrl.replace(/\/$/, "")}/api/torrents`;
  // Overrides live in the SearchEngine (moved out of the gateway); skip gracefully if it isn't configured.
  const searchEngineUrl = await resolveSearchEngineUrl();
  const overrides = async id => {
    if (!searchEngineUrl || !id) return null;
    try { return await get(`${searchEngineUrl}/api/v1/torrents/overrides/${id}`); }
    catch { return null; }
  };

  let resJson, overrideRes;
  if (name === 'torrentgo') {
    let filesResponse;
    try {
      [filesResponse, overrideRes] = await Promise.all([
        post(filesUrl, requestBody, undefined, 90_000), overrides(hash),
      ]);
    } catch (error) {
      throw requestIssue(name,error);
    }
    if (filesResponse?.status !== 200) throw responseIssue(name,filesResponse?.status);
    try {
      resJson = parseJson(filesResponse);
    } catch {
      throw issue(name,'invalid');
    }
    if (!Array.isArray(resJson?.items) || resJson.items.some(file =>
      !/^[1-9]\d*$/.test(file?.id) || typeof (file.path || file.title) !== 'string')) throw issue(name,'invalid');
  } else {
    // Keep the release title intact for season parsing; use the catalog title in TorrServer.
    const film = name === 'torrserver' && typeof context.title === 'string' && context.title.trim();
    resJson = await inspectFiles(name, film ? { ...stream, title: film } : stream);
    overrideRes = await overrides(resJson.hash);
  }
  const rawFiles = resJson.items || [];

  const authHash = cleanHash(resJson.hash) || hash;
  // External (sidecar) dub/subtitle files for "ext" releases — separate lists the backend returns alongside the
  // video items. Empty for normal releases.
  const audioFiles = resJson.audioFiles || [];
  const subtitleFiles = resJson.subtitleFiles || [];
  const saved = authHash === hash ? overrideRes : await overrides(authHash);
  let overrideJson = {};
  if (saved?.status === 200) {
    try { overrideJson = parseJson(saved) || {}; } catch { /* Optional bindings. */ }
  }
  const seasonMap = overrideJson.seasonMap || {};
  const fileMap = overrideJson.fileMap || {};
  return { rawFiles, audioFiles, subtitleFiles, authHash, seasonMap, fileMap };
}

// Remap files to (season, episode). Priority per file, walked in TORRENT ORDER so anchor runs can carry state:
//   1. file_map PIN     — this one file is fixed at (season, episode); does NOT advance the anchor run (specials).
//   2. file_map ANCHOR  — «from this file: SxEy»; starts a run, each following non-overridden file increments.
//   3. active anchor run — inherits the run's season, episode = base + count.
//   4. season_map        — coarse per-source-season offset (displayedEpisode = parsedEpisode + offset).
//   5. auto-parse        — the file's own parsed season/episode, with a release-title season fallback.
// Each file always keeps its RAW parsed season/episode (the override editor computes offsets against that raw).
function remapFiles(rawFiles, seasonMap, fileMap, context, stream, titleSeason) {
  let anchor = null; // active anchor run: { season, baseEp, seen }
  return rawFiles.map((file) => {
    let filePath = file.path || file.title || "";
    if (!filePath.includes("/")) {
      filePath = stream.title ? `${stream.title}/${filePath}` : filePath;
    }
    const evidence = TorrentParser.evidence(()=>TorrentParser.parseEpisode(filePath, context.type));
    const parsed = {
      ...evidence,
      season:Number.isSafeInteger(evidence.season) && evidence.season >= 0 ? evidence.season : undefined,
      episode:Number.isFinite(evidence.episode) && evidence.episode >= 0 ? evidence.episode : undefined,
    };
    const key = parsed.season !== undefined ? String(parsed.season) : SENTINEL;

    // Validate saved targets against the snapshot before using them.
    const saved = fileMap[String(file.id)];
    const fileOv = saved && !saved.armTarget && Number.isInteger(saved.season)
      && Number.isFinite(saved.episode) ? saved : null;
    const entry = seasonMap[key];
    let season, episode;
    if (fileOv && fileOv.mode === "pin") {
      // Point override — the run keeps counting AS IF this file weren't there (pulled-out special).
      season = fileOv.season;
      episode = fileOv.episode;
    } else if (fileOv && fileOv.mode === "anchor") {
      anchor = { season: fileOv.season, baseEp: fileOv.episode, seen: 1 };
      season = fileOv.season;
      episode = fileOv.episode;
    } else if (anchor) {
      season = anchor.season;
      episode = anchor.baseEp + anchor.seen;
      anchor.seen += 1;
    } else if (Number.isInteger(entry?.season) && Number.isFinite(entry.offset)) {
      season = entry.season;
      episode = Number.isFinite(parsed.episode) ? parsed.episode + entry.offset : undefined;
    } else {
      // A release-title season is evidence and may fill a missing file season. With no such evidence TV stays
      // unresolved: never fabricate season 1 merely because the legacy UI expects a numeric coordinate.
      ({ season, episode } = rawCompatibilityProjection({
        mediaType: context.type,
        parsed,
        titleSeason,
      }));
    }
    return {
      ...file,
      season,
      episode,
      rawSeason: parsed.season,
      rawEpisode: parsed.episode,
      rawEvidence: { kind: parsed.kind, season: parsed.season, episode: parsed.episode, episodeEnd: parsed.episodeEnd, ovaNumber: parsed.ovaNumber },
      // Preserve the file name separately from the catalog episode title.
      fileName: (file.path || file.title || '').split(/[\\/]/).pop(),
      isSerial: parsed.isSerial
    };
  });
}

// Human-readable file size. Specials are visually ~10× smaller than main episodes, so surfacing this in the
// row is a strong at-a-glance "this isn't a full episode" cue. Decimal units to match typical torrent UIs.
function formatSize(bytes) {
  if (!bytes || bytes <= 0) return undefined;
  const gb = bytes / 1e9;
  if (gb >= 1) return `${gb.toFixed(gb >= 10 ? 0 : 1)} GB`;
  return `${Math.round(bytes / 1e6)} MB`;
}

// Build the episode descriptors the host/player consume (each carries its authoritative HLS url). `f.externalTracks`
// ({audio,subs} torrent indices) is folded into the url as ?xa=/?xs= so the backend surfaces the sidecar dubs/subs.
function mapEpisodes(cleanedFiles, cleanTorrUrl, authHash, name) {
  const fileLabel = PotokSDK.i18n.t("potok-torrents:ui.file");
  // Opaque progress identity: the host stores/resumes per-file progress under this token verbatim and never
  // learns it is `<infohash>:<fileIndex>`. getPlaybackInfo echoes it back so read and write keys always match.
  const pid = name === 'torrentgo' ? authHash : `${name}:${authHash}`;
  return cleanedFiles.map((f) => ({
    id: String(f.id),
    season: f.season,
    episode: f.episode,
    rawSeason: f.rawSeason,
    rawEpisode: f.rawEpisode,
    rawEvidence: f.rawEvidence,
    title: f.title || `${fileLabel} ${f.id}`,
    fileName: f.fileName,
    sizeLabel: formatSize(f.sizeBytes),
    isWatched: false,
    torrentHash: authHash,
    workId: f.workId,
    episodeId: f.episodeId,
    entryId: f.entryId,
    resolutionState: f.resolutionState,
    confidence: f.confidence,
    bindingMethod: f.bindingMethod,
    alternatives: f.alternatives,
    progressId: pid ? `${pid}:${String(f.id)}` : undefined,
    url: name === 'torrentgo' ? TorrentParser.buildHlsUrl(cleanTorrUrl, authHash, String(f.id), f.externalTracks) : ''
  }));
}

export async function getEpisodes(stream, context) {
  stream = sourceForContext(stream,context);
  const name = await selectedBackend(stream);
  const cleanTorrUrl = name === 'torrentgo' ? await resolveTorrUrl() : '';
  if (name === 'torrentgo' && !cleanTorrUrl) {
    throw issue(name,'unconfigured');
  }
  const hash = streamHash(stream);
  const { rawFiles, audioFiles, subtitleFiles, authHash, seasonMap, fileMap } = await fetchTorrentData(stream, context, cleanTorrUrl, hash, name);
  if (rawFiles.length === 0) throw issue(name,'noVideo');
  const release = context.type === "tv"
    ? TorrentParser.evidence(()=>TorrentParser.extractSeasonEpisode(stream.title || "")) : {};
  const titleSeason = release.seasons?.length > 1 || !Number.isInteger(release.season) ? undefined : release.season;
  const refinedFiles = remapFiles(rawFiles, seasonMap, fileMap, context, stream, titleSeason);
  const cleaned = TorrentParser.evidence(()=>TorrentParser.cleanTitles(refinedFiles));
  // A partial title pass must never drop or reorder playable files.
  const cleanedFiles = refinedFiles.map((file,i)=>cleaned[i]?.id === file.id && cleaned[i].title
    ? {...file,title:cleaned[i].title} : file);
  const hasExternal = audioFiles.length > 0 || subtitleFiles.length > 0;
  const filesWithExternal = hasExternal
    ? attachExternalTracks(cleanedFiles, audioFiles, subtitleFiles, context, stream)
    : cleanedFiles;

  const layout = mediaLayout(context.media);
  const overrides = applyCanonicalOverrides([], refinedFiles, fileMap, layout, context.media?.titleId);
  const episodes = bindFiles(mapEpisodes(filesWithExternal, cleanTorrUrl, authHash, name),
    context, layout, stream.title || '', fileMap, overrides);

  return {
    episodes,
    seasonMap,
    fileMap,
    parsingSuspect: context.type === "tv" && episodes.some((episode) => episode.resolutionState !== "resolved"),
  };
}
