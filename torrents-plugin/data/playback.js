import { PotokSDK } from 'potok-sdk';
import { TorrentParser } from '../utils/parser.js';
import { get, parseJson } from '../utils/http.js';
import { cleanHash, parseHashFromUrl, streamHash } from '../utils/hash.js';
import { selectedBackend } from '../backends/index.js';
import { issue } from '../utils/issues.js';
import { resolveFile, sourceForContext } from './backendFiles.js';
import { getEpisodes } from './episodes.js';
import { resolveTorrUrl } from '../utils/config.js';
import { logger } from '../utils/logger.js';
import { positiveId } from '../utils/media.js';

// --- subtitle labels --------------------------------------------------------
// Human language name from an ISO code via Intl.DisplayNames (dynamic locale).
function langName(code) {
  if (!code) return "";
  const c = String(code).trim().toLowerCase();
  try {
    const locale = PotokSDK.i18n.language || "en";
    const name = new Intl.DisplayNames([locale], { type: "language" }).of(c);
    return name ? name.charAt(0).toUpperCase() + name.slice(1) : c.toUpperCase();
  } catch (e) {
    return c.toUpperCase();
  }
}

// Display-ready subtitle label (plain string — the dumb player just renders it). Audio labels are NOT built
// here: audio renditions live in the HLS master (EXT-X-MEDIA NAME/LANGUAGE) and hls.js exposes them natively.
function buildSubtitleLabel(t, i) {
  const lang = langName(t.language || t.languageCode);
  const codec = (t.codec || "").toUpperCase();
  const title = (t.title || t.name || t.label || "").trim();
  const generic = /^(subtitle|sub|субтитры|саб)\s*#?\d*$/i;
  const rel = (typeof t.relIndex === "number") ? t.relIndex : i;
  const subText = PotokSDK.i18n.t("potok-torrents:ui.subtitles");
  const primary = (title && !generic.test(title)) ? title : (lang || `${subText} #${rel}`);
  return codec ? `${primary} (${codec})` : primary;
}

// extractExternalQuery pulls the external-track params (xa=/xs=) off an episode's HLS url. getEpisodes bakes
// them there; resolvePlaybackBase re-attaches xa to the rebuilt stream url (it survives the player's resume /
// autoplay round-trip verbatim), and getPlaybackMetadata reads xs to fetch external subtitle tracks.
function extractExternalQuery(url) {
  const out = { xa: "", xs: "", raw: "" };
  if (!url) return out;
  const qi = url.indexOf("?");
  if (qi < 0) return out;
  const keep = [];
  for (const kv of url.slice(qi + 1).split("&")) {
    if (!/^x[as]=\d+(?:,\d+)*$/.test(kv)) continue;
    if (kv.startsWith("xa=")) { out.xa = kv.slice(3); keep.push(kv); }
    else if (kv.startsWith("xs=")) { out.xs = kv.slice(3); keep.push(kv); }
  }
  out.raw = keep.join("&");
  return out;
}

// --- descriptor resolution --------------------------------------------------
// The SYNCHRONOUS half of a playback descriptor (no I/O): hash, fileIndex, HLS url, session/thumbnails — all
// derivable from the stream/episode alone. getPlaybackInfo returns this instantly so the player opens with its
// waiting overlay; the slow /metadata probe is deferred.
function resolvePlaybackBase(stream, episode, cleanTorrUrl) {
  const fileIndex = String(episode?.id ?? '');
  const sourceHash = streamHash(stream);
  const hash = cleanHash(episode?.torrentHash) || parseHashFromUrl(episode?.url) || sourceHash;
  if (!cleanTorrUrl) throw issue('torrentgo','unconfigured');
  if ((sourceHash && hash !== sourceHash) || !hash || !/^[1-9]\d*$/.test(fileIndex)) throw issue('torrentgo','invalid');
  const external = extractExternalQuery(episode && episode.url);
  let hlsUrl = TorrentParser.buildHlsUrl(cleanTorrUrl, hash, fileIndex);
  // The rebuilt url drops the query — re-attach the sidecar params so external dubs (?xa=) reach the HLS master
  // even on the resume / autoplay paths that reconstruct from episode.url.
  if (external.raw && cleanTorrUrl && fileIndex) {
    hlsUrl += (hlsUrl.includes("?") ? "&" : "?") + external.raw;
  }
  const hasBackend = !!(cleanTorrUrl && fileIndex && hash);
  const session = hasBackend
    ? {
        keepaliveUrl: `${cleanTorrUrl}/api/playback/keepalive`,
        stopUrl: `${cleanTorrUrl}/api/playback/stop`,
        // Generic status endpoint the dumb player polls for warm-up progress (backend peers/speed → generic).
        statusUrl: `${cleanTorrUrl}/api/torrents/${hash}`,
        statusIntervalSec: 2,
        intervalSec: 7,
        hash,
        file: fileIndex,
      }
    : undefined;
  // Generic scrub-preview template ({time} → rounded seconds). The player never learns it's a torrent.
  const thumbnails = hasBackend
    ? { urlTemplate: `${TorrentParser.buildThumbnailBaseUrl(cleanTorrUrl, hash, fileIndex)}?time={time}`, intervalSec: 5 }
    : undefined;
  return { cleanTorrUrl, fileIndex, hash, hlsUrl, hasBackend, session, thumbnails, externalSubs: external.xs };
}

// The DEFERRED slow half: probe TorrentGo /metadata for subtitle tracks + duration (needs the container header
// resident, so cold-start slow). `xs` (external subtitle FILE indices) is passed through so /metadata also
// returns those sidecar tracks. Returns {} on any failure (degraded: player keeps playing, no menus).
async function fetchPlaybackMetadata(cleanTorrUrl, hash, fileIndex, xs) {
  if (!cleanTorrUrl || !fileIndex) return {};
  try {
    let metadataUrl = `${cleanTorrUrl}/api/torrents/${hash}/files/${fileIndex}/metadata`;
    if (xs) metadataUrl += `?xs=${xs}`;
    const metadataResponse = await get(metadataUrl);
    const metadata = (metadataResponse && metadataResponse.status === 200) ? parseJson(metadataResponse) : null;
    if (!metadata) return {};

    const duration = (typeof metadata.duration === 'number') ? metadata.duration : undefined;
    let subtitles = undefined;
    if (Array.isArray(metadata.tracks)) {
      // Audio tracks are NOT listed here (HLS master carries them). Subtitle tracks are either embedded
      // (windowed extraction) or EXTERNAL files (sourceFile>0 → the whole-file endpoint).
      subtitles = metadata.tracks
        .filter(t => t.type === 'subtitle')
        .map((t, i) => {
          const rel = (typeof t.relIndex === 'number') ? t.relIndex : i;
          const codec = (t.codec || '').toLowerCase();
          const format = (codec === 'ass' || codec === 'ssa') ? 'ass' : 'vtt';
          const external = typeof t.sourceFile === 'number' && t.sourceFile > 0;
          return {
            id: external ? `x${t.sourceFile}` : String(rel),
            // Embedded: base URL, player appends `?format=&start=<bucket>` per window. External: whole-file
            // endpoint keyed by the sidecar's torrent index (it ignores ?start=, returns the full doc).
            src: external
              ? TorrentParser.buildExternalSubtitleUrl(cleanTorrUrl, hash, t.sourceFile)
              : TorrentParser.buildSubtitleBaseUrl(cleanTorrUrl, hash, fileIndex, rel),
            label: buildSubtitleLabel(t, i),
            language: t.language || t.languageCode || '',
            format,
          };
        });
    }
    return { duration, subtitles };
  } catch {
    logger.error("TorrentGo metadata unavailable, degrading to default track");
    return {};
  }
}

// --- provider methods -------------------------------------------------------
// SDK declarative interface: receives a single payload object { stream, episode, context, episodes, activeEpisodeId }.
// Returns INSTANTLY: everything is derived synchronously from the stream/episode (no /metadata probe), so the
// player opens immediately with its waiting overlay. Subtitles + duration are DEFERRED to getPlaybackMetadata.
function describe(stream, episode, context, hash, fileIndex, name) {
  const fileOnly = !episode?.videoId && ['ambiguous','unresolved'].includes(episode?.resolutionState);
  const base = {
    videoId: episode?.videoId,
    mediaId: episode?.mediaId,
    tmdbId: positiveId(episode?.tmdbId),
    tmdbSeason: episode?.tmdbSeason,
    tmdbEpisode: episode?.tmdbEpisode,
    episodeKind: episode?.episodeKind,
    isFiller: episode?.isFiller,
    isMixedFiller: episode?.isMixedFiller,
    isRecap: episode?.isRecap,
    filler: episode?.filler,
    fillerSources: episode?.fillerSources,
    fillerConflict: episode?.fillerConflict,
    segments: episode?.segments,
    mediaType: context?.type || "tv",
    id: positiveId(episode?.tmdbId) ?? positiveId(context?.tmdbId),
    workId: episode?.workId || context?.workId || null,
    episodeId: episode?.episodeId || null,
    episodeIds: episode?.episodeIds || [],
    targets: episode?.targets || [],
    entryId: episode?.entryId || null,
    torrentHash: hash,
    streamHash: hash,
    fileIndex,
    progressId: `${name === 'torrentgo' ? '' : `${name}:`}${hash}:${fileIndex}`,
  };

  if (context?.type === "tv") {
    const showTitle = context?.title || stream?.title || PotokSDK.i18n.t("potok-torrents:ui.serial");
    const seasonNum = fileOnly ? undefined : episode?.season;
    const episodeNum = fileOnly ? undefined : episode?.episode;
    const coordinate = episode?.displayOrdinal
      ? [episode.groupTitle, episode.displayOrdinal].filter(Boolean).join(" · ")
      : seasonNum != null && episodeNum != null ? `S${seasonNum}E${episodeNum}` : "";
    const episodeTitle = episode?.title || episode?.fileName || "";
    return {
      ...base,
      title: [showTitle, coordinate, episodeTitle].filter(Boolean).join(" - "),
      season: seasonNum,
      episode: episodeNum,
    };
  }
  return {
    ...base,
    title: context?.title || stream?.title || PotokSDK.i18n.t("potok-torrents:ui.video"),
  };
}

// Never serialize the raw search result or adapter context. Only an explicit
// play/refresh may mint a URL; adjacent rows contain public identifiers only.
export async function getPlaybackInfo({ stream, episode, context, episodes = [], activeEpisodeId }) {
  stream = sourceForContext(stream,context);
  const name = await selectedBackend(stream);
  const id = String(activeEpisodeId ?? episode?.id ?? (episodes.length === 1 ? episodes[0].id : ''));
  if (!id || (episode && String(episode.id) !== id)) throw issue(name,'invalid');
  const index = episodes.findIndex(row => String(row.id) === id);
  if (index < 0 && (episodes.length || !episode)) throw issue(name,'invalid');
  if (index >= 0 && episodes.some((row,i)=>i !== index && String(row.id) === id)) throw issue(name,'invalid');
  const current = index < 0 ? episode : { ...episodes[index], ...episode };
  const local = name === 'torrentgo';
  const torrServer = name === 'torrserver';
  const hash = local ? cleanHash(current.torrentHash) || parseHashFromUrl(current.url) || streamHash(stream) : streamHash(stream);
  if (!current || !hash || (current.torrentHash && current.torrentHash !== hash)) throw issue(name,'invalid');
  const sourceStream = { backend: name, hash };
  // Local/TorrServer URLs are constructed without extra network calls, so pass the full playlist
  // (external players like Just+ Player and DDD Video Player need every episode ready).
  // Cloud debrid backends keep a bounded window and resolve only the active item on demand.
  const useFullPlaylist = local || torrServer;
  const start = useFullPlaylist ? 0 : Math.max(0, index - 3);
  const rows = index < 0 ? [current] : (useFullPlaylist ? episodes.slice() : episodes.slice(start, index + 6));
  const playlistIndex = Math.max(0, index - start);
  rows[playlistIndex] = current;
  const baseUrl = local ? await resolveTorrUrl() : '';
  const playlist = rows.map(row => {
    const fileIndex = String(row.id);
    if ((!local && !fileIndex.startsWith(`${name}.`)) || (row.torrentHash && row.torrentHash !== hash)) throw issue(name,'invalid');
    let playback = {streamUrl:''};
    if (local) {
      const base = resolvePlaybackBase(stream,row,baseUrl);
      if (base.hash !== hash) throw issue(name,'invalid');
      playback = {streamUrl:base.hlsUrl,streamType:'m3u8',session:base.session,
        thumbnails:base.thumbnails,requiresBuffering:base.hasBackend};
    }
    return {
      ...describe(stream, row, context, hash, fileIndex, name),
      id: fileIndex, title: row.title, overview: row.overview, stillPath: row.stillPath,
      airDate: row.airDate, ...playback,
    };
  });
  if (local) {
    const {streamUrl,streamType,session,thumbnails,requiresBuffering} = playlist[playlistIndex];
    return {...describe(stream,current,context,hash,id,name),streamUrl,streamType,session,thumbnails,
      requiresBuffering,playlist,playlistIndex,sourceStream,playbackPolicy:{coWatch:'gateway',numericQueryKeys:['xa','xs']}};
  }
  const { subtitles, ...resolved } = await resolveFile(name, stream, id);
  Object.assign(playlist[playlistIndex], resolved);
  if (torrServer && playlist.length > 1) {
    await Promise.all(playlist.map(async (item, i) => {
      if (i === playlistIndex) return;
      try {
        const sibling = await resolveFile(name, stream, item.id);
        // Keep Basic Auth headers only on the active item (external players inherit playlist headers).
        item.streamUrl = sibling.streamUrl;
        if (sibling.streamType) item.streamType = sibling.streamType;
      } catch {
        // Leave unresolved if a single sibling file disappeared.
      }
    }));
  }
  return {
    ...describe(stream, current, context, hash, id, name),
    playlist, playlistIndex, sourceStream, subtitles,
    playbackPolicy:{refresh:torrServer ? 'same-origin' : 'https',coWatch:'disabled'},
  };
}

// Only an explicit resume re-inspects the release. Never fall back to a
// different file when the stored selection disappeared.
export async function resumePlayback({sourceStream, fileIndex, context}) {
  const hash = cleanHash(sourceStream?.hash);
  if (!hash || fileIndex == null) throw issue('','invalid');
  const backend = await selectedBackend(sourceStream);
  const id = String(fileIndex);
  if (backend === 'torrentgo' ? !/^[1-9]\d*$/.test(id) : !id.startsWith(`${backend}.`)) throw issue(backend,'invalid');
  const stream = {backend,hash};
  const {episodes} = await getEpisodes(stream,context);
  if (!episodes.some(row=>row.id === id && row.torrentHash === hash)) throw issue(backend,'invalid');
  return getPlaybackInfo({stream,episodes,context,activeEpisodeId:id});
}

export async function refreshStreamUrl({ sourceStream, fileIndex }) {
  const hash = cleanHash(sourceStream?.hash);
  if (!sourceStream?.backend || !hash) throw issue('','invalid');
  const name = await selectedBackend(sourceStream);
  if (name === 'torrentgo') throw issue(name,'invalid');
  const resolved = await resolveFile(name, { hash }, fileIndex);
  return {...resolved, streamHash:hash, fileIndex};
}

// Deferred slow half of the descriptor: probe TorrentGo /metadata for subtitle tracks + duration. The host
// calls this right after opening the player, then merges the result into the live playback.
export async function getPlaybackMetadata(stream, episode, context) {
  stream = sourceForContext(stream,context);
  if (await selectedBackend(stream) !== 'torrentgo') return {};
  const { cleanTorrUrl, fileIndex, hash, externalSubs } = resolvePlaybackBase(stream, episode, await resolveTorrUrl());
  return fetchPlaybackMetadata(cleanTorrUrl, hash, fileIndex, externalSubs);
}
