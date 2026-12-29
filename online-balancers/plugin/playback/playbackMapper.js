import { isPlayableUrl, sourceId } from '../search/searchController.js';
import { PotokSDK } from 'potok-sdk';
import { episodeSource, sdkMedia } from '../search/mediaParts.js';
import { restoreEpisode } from '../episodes/mediaEpisodes.js';
import {
  createPlaybackSettings,
  mergePlaybackPlayers,
  playbackAudios,
  playbackVariants,
  selectionForResponses,
  selectionSource,
} from './playbackOptions.js';

function catalogIdentity({ mediaId, videoId, tmdbId, tmdbSeason, tmdbEpisode }) {
  return { mediaId, videoId, tmdbId, tmdbSeason, tmdbEpisode };
}

function episodeMetadata(ep) {
  if (!ep) return {};
  const { segments, episodeKind, isFiller, isMixedFiller, isRecap, fillerSources, fillerConflict } = ep;
  return { ...catalogIdentity(ep), segments, episodeKind, isFiller, isMixedFiller, isRecap, fillerSources, fillerConflict, filler: ep.filler ?? null,
    stillPath: ep.stillPath, overview: ep.overview, airDate: ep.airDate };
}

export function withAudioIndex(url, index) {
  if (!url) return url;
  const separator = url.includes('?') ? '&' : '?';
  return `${url}${separator}audio=${index}`;
}

export function resolvedAudioUrl(client, response, index) {
  return withAudioIndex(response?.streamUrl, index);
}

export function playbackSource(stream, primary, candidates) {
  const sources = new Map();
  const activeSourceId = primary.target?.sourceId || sourceId(stream);
  for (const candidate of candidates || []) {
    const providerId = candidate.providerId || primary.providerId;
    const id = candidate.sourceId || (providerId === primary.providerId && activeSourceId);
    if (!providerId || !id) continue;
    sources.set(JSON.stringify([providerId, id]), {
      providerId, sourceId: id, provider: candidate.provider || (providerId === primary.providerId ? stream.provider : undefined),
    });
  }
  return {
    id: stream.id,
    mediaId: stream.mediaId,
    ...(stream.releaseSeason ? {releaseSeason:stream.releaseSeason} : {}),
    ...(stream.sharedSeasons ? {sharedSeasons:true} : {}),
    ...(stream.episodeSource ? {episodeSource:stream.episodeSource} : {}),
    titleId: stream.titleId,
    title: stream.title,
    originalTitle: stream.originalTitle,
    year: stream.year,
    mediaType: stream.mediaType,
    providerId: primary.providerId,
    sourceId: activeSourceId,
    query: primary.target?.query ?? stream.query ?? null,
    voice: primary.target?.voice || stream.voice || null,
    ...(sources.size > 1 ? { sources: [...sources.values()].slice(0, 32) } : {}),
  };
}

export function createPlaybackPayload({
  client,
  primary,
  primaryIndex,
  resolved,
  candidates,
  stream,
  sourceStream = playbackSource(stream, primary, candidates),
  selected,
  context,
  pluginId,
  translate,
  episodes,
  activeEpisodeId,
  resolvedUrlMap,
  candidateUrls,
  candidatePlaybacks,
  switchCurrentItemSource,
  lazySettings,
  preloadPrompt,
  externalStreamMap,
}) {
  const title = context?.title || stream?.sourceTitle || stream?.title
    || translate('playback.fallbackMediaTitle');
  const urlMap = resolvedUrlMap ?? new Map();

  // The full cross-provider candidate list belongs to the ACTIVE episode's item (R2): the host's
  // voice menu reads only playlist[playlistIndex].audios and switches by a local url swap — never
  // by re-resolving. Candidates KEEP their provider identity — a merged list may span providers.
  // `name` is the FULL "Voice · Quality · Provider" label: the balancer identity in it is useful
  // info and one canonical naming everywhere keeps voice matching and session memory consistent
  // across open paths.
  const activeAudios = candidates?.length
    ? candidates.map((candidate, index) => ({
        name: candidate?.name || candidate?.voice
          || resolved.find(item => item.candidateIndex === index)?.target?.voice
          || selected?.voice || stream?.voice || primary.response.voice
          || translate('playback.voiceNumber', { number: index + 1 }),
        label: candidate?.name || null,
        voice: candidate?.voice || null,
        providerId: candidate?.providerId || null,
        sourceId: candidate?.sourceId || null,
        query: candidate?.query || null,
        url: isPlayableUrl(candidate?.url) ? candidate.url : candidateUrls?.get(index)?.url ?? '',
      }))
    : resolved.map((item, index) => ({
        name: item.target.voice || item.response.voice
          || translate('playback.voiceNumber', { number: index + 1 }),
        url: resolvedAudioUrl(client, item.response, index),
      }));

  const withPlaybackOptions = (item, responses) => {
    const availableResponses = (responses || []).filter(response => response?.streamUrl);
    if (
      typeof switchCurrentItemSource !== 'function'
      || !availableResponses.some(response => response.players?.length || (stream.playerId && response.variants?.length))
    ) {
      return item;
    }
    const players = mergePlaybackPlayers(availableResponses);
    // A provider may expose its dubs only inside players, without episode.audios.
    const selection = primary.selection || selectionForResponses(players, availableResponses,
      primary.target.voice || primary.response.voice || item.voice);
    if (!selection) return item;
    return {
      ...item,
      sourceStream: selectionSource(sourceStream, selection),
      streamUrl: selection.quality.streamUrl,
      streamType: selection.quality.streamType,
      voice: selection.voice.name || selection.voice.id,
      quality: selection.quality.name || selection.quality.id,
      variants: playbackVariants(selection.voice),
      audios: playbackAudios(
        selection.player,
        selection.quality.name || selection.quality.id,
      ),
      settings: createPlaybackSettings({
        sourceStream,
        players,
        selection,
        itemId: item.id,
        identity: catalogIdentity(item),
        switchCurrentItemSource,
        translate,
      }),
    };
  };

  const playlist = (episodes || []).map((ep) => {
    const resolved = urlMap.get(ep.id);
    const epAudios = ep?.audios || [];
    const resolvedAudios = resolved?.audios ?? null;
    const isActive = String(ep.id) === String(activeEpisodeId);
    const external = externalStreamMap?.get(String(ep.id ?? ''));
    const preferredIndex = external?.preferredIndex;
    const preferred = epAudios[preferredIndex];
    const ticket = !isActive && external?.audioUrls?.[preferredIndex];
    const item = {
      id: ep.id,
      season: ep.season,
      episode: ep.episode,
      title: ep.title,
      ...episodeMetadata(restoreEpisode(ep, context)),
      // R3: every item carries its OWN ready content — the host plays items verbatim and never
      // resolves. The streamUrl is used verbatim: the backend bakes the voice into it (libria even
      // carries its own native `audio` param). Appending the plugin's `?audio=N` convention here
      // used to create a duplicate/conflicting param — CDNs ignore it anyway (proven: segments
      // keep `-a1` names).
      streamUrl: resolved?.streamUrl ?? external?.streamUrl ?? ep?.streamUrl ?? ep?.url,
      streamType: resolved?.streamType ?? ep?.streamType ?? (ticket ? primary.response.streamType : null) ?? 'm3u8',
      headers: resolved?.headers ?? ep?.headers,
      quality: isActive ? primary.response.quality : (resolved?.quality ?? ep?.quality),
      variants: isActive ? primary.response.variants : (resolved?.variants ?? ep?.variants),
      // Voice variants travel with ready urls — the player switches voices by a local swap.
      // The ACTIVE item gets the full cross-provider candidate menu; other items keep their own
      // per-episode lists.
      audios: isActive
        ? activeAudios
        : epAudios.map((audio, audioIndex) => ({
            name: audio?.name || audio?.voice || undefined,
            label: audio?.name || null,
            voice: audio?.voice || null,
            providerId: audio?.providerId || null,
            sourceId: audio?.sourceId || null,
            query: audio?.query || null,
            url: isPlayableUrl(audio?.url) ? audio.url : resolvedAudios?.[audioIndex]?.url ?? external?.audioUrls?.[audioIndex] ?? '',
          })),
      voice: (isActive ? primary.target.voice || primary.response.voice : resolved?.voice)
        || preferred?.voice || preferred?.name || ep.voice || epAudios[0]?.voice || epAudios[0]?.name || undefined,
    };
    // The host falls back to the first ready audio when it has no saved voice.
    if (!isActive && preferredIndex > 0 && item.audios[preferredIndex]?.url) {
      item.audios.unshift(...item.audios.splice(preferredIndex, 1));
    }
    const playbackResponses = resolved?.playbacks
      || (isActive ? [...(candidatePlaybacks?.values() || [])] : []);
    const built = withPlaybackOptions(item, playbackResponses);
    const withExternal = external
      ? {
          ...built,
          ...(external.streamUrl ? { externalStreamUrl: external.streamUrl } : {}),
          ...(external.voices?.length ? { externalVoices: external.voices } : {}),
        }
      : built;
    if (isActive && (preloadPrompt || (Array.isArray(lazySettings) && lazySettings.length > 0))) {
      return {
        ...withExternal,
        ...(Array.isArray(lazySettings) && lazySettings.length > 0 ? { settings: lazySettings } : {}),
        ...(preloadPrompt ? { preloadPrompt } : {}),
      };
    }
    return withExternal;
  });
  const playlistIndex = playlist.length > 0
    ? playlist.findIndex((item) => String(item.id) === String(activeEpisodeId))
    : 0;

  // Single-file / movie flow: no episode list at all → the playlist is exactly ONE item built
  // from the primary response (R3: a movie is a one-item playlist).
  if (playlist.length === 0) {
    const singleItem = withPlaybackOptions({
      id: selected?.id,
      season: selected?.season ?? context?.season,
      episode: selected?.episode ?? context?.episode,
      title: selected?.title,
      ...episodeMetadata(restoreEpisode(selected, context)),
      streamUrl: primary.response.streamUrl,
      streamType: primary.response.streamType || 'm3u8',
      headers: primary.response.headers ?? undefined,
      audios: activeAudios,
      voice: primary.target.voice || primary.response.voice || undefined,
      quality: primary.response.quality,
      variants: primary.response.variants || undefined,
    }, [...(candidatePlaybacks?.values() || [primary.response])]);
    const singleExternal = externalStreamMap?.get(String(selected?.id ?? ''));
    const singleWithExternal = singleExternal
      ? {
          ...singleItem,
          ...(singleExternal.streamUrl ? { externalStreamUrl: singleExternal.streamUrl } : {}),
          ...(singleExternal.voices?.length ? { externalVoices: singleExternal.voices } : {}),
        }
      : singleItem;
    playlist.push(preloadPrompt || (Array.isArray(lazySettings) && lazySettings.length > 0)
      ? {
          ...singleWithExternal,
          ...(Array.isArray(lazySettings) && lazySettings.length > 0 ? { settings: lazySettings } : {}),
          ...(preloadPrompt ? { preloadPrompt } : {}),
        }
      : singleWithExternal);
  }
  const resolvedPlaylistIndex = playlistIndex !== -1 ? playlistIndex : 0;
  const active = playlist[resolvedPlaylistIndex];
  const titleId = active.mediaId && (sdkMedia(context)?.titleId || stream.titleId);

  // R3: NO top-level streamUrl/streamType/headers/audios — playlist[] is the only content carrier.
  const payload = {
    ...(stream?.mediaType === 'tv' ? { episodeSource: episodeSource(stream, context) } : {}),
    title,
    mediaType: stream?.mediaType || context?.type,
    id: active.tmdbId || context?.tmdbId || 0,
    titleId,
    ...catalogIdentity(active),
    providerId: pluginId,
    onlineProviderId: primary.providerId,
    voice: active.voice || primary.target.voice || primary.response.voice || stream?.voice
      || translate('playback.fallbackVoice'),
    quality: active.quality,
    variants: active.variants || undefined,
    playlist,
    playlistIndex: resolvedPlaylistIndex,
    sourceStream: active.sourceStream || { ...sourceStream, quality: active.quality },
  };
  PotokSDK.logging.log('[PlaybackMapper] createPlaybackPayload RETURN', {
    title: payload.title,
    playlistLength: payload.playlist?.length,
    playlistIndex: payload.playlistIndex,
    hasSourceStream: !!payload.sourceStream,
    providerId: payload.providerId,
    onlineProviderId: payload.onlineProviderId,
    voice: payload.voice,
  });
  return payload;
}
