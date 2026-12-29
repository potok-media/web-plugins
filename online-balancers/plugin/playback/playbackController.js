import { providerId, sourceId, sourceQuery, isPlayableUrl } from '../search/searchController.js';
import { createPlaybackPayload, playbackSource } from './playbackMapper.js';
import { createLazyPlaybackSettings, mergePlaybackPlayers, selectionForResponses } from './playbackOptions.js';
import { providerAccountEnvelope } from '../accounts/accountVault.js';
import { PLUGIN_ID } from '../constants.js';
import { PotokSDK } from 'potok-sdk';
import { identifyEpisodes } from '../episodes/mediaEpisodes.js';
import { sdkMedia } from '../search/mediaParts.js';

// Providers whose resolve REQUIRES a playback locator captured with the episode/audio metadata.
// Descriptors restored from a saved lastSource may not carry that locator, so resolving them is a
// guaranteed upstream failure — skip them instead of burning a request and a PROVIDER FAILED log
// line on every resume.
const LOCATOR_REQUIRED_PROVIDERS = new Set(['anidub', 'animelib', 'animeon', 'animevost']);

const isLocatorMissing = (candidate) =>
  candidate?.providerId != null
  && LOCATOR_REQUIRED_PROVIDERS.has(String(candidate.providerId).toLowerCase())
  && !candidate?.locator;

const canonicalValue = (value) => {
  if (Array.isArray(value)) return value.map(canonicalValue);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonicalValue(value[key])]));
  }
  return value ?? null;
};

const resolutionKey = ({ provider, sourceId: source, query, season, episode, locator }) =>
  JSON.stringify(canonicalValue({ provider, source, query, season, episode, locator }));

export function isPlaybackCancelled(error) {
  return error?.name === 'AbortError' || /(?:Effect|Playback) cancelled/i.test(error?.message ?? '');
}

export function selectAudio(episode, audioId) {
  const audios = episode?.audios || [];
  const audio = audios.find(item => item.id === audioId) || audios[0];
  if (!audio) return episode;
  return {
    ...episode,
    selectedAudioId: audio.id,
    season: audio.season ?? episode.season,
    episode: audio.episode ?? episode.episode,
    // `name` is a display label and may contain quality/provider metadata. Keep the
    // semantic voice field clean so cache keys and upstream requests never use that label.
    voice: audio.voice || episode.voice || '',
    url: audio.url || episode.url,
    provider: audio.provider,
    providerId: audio.providerId,
    sourceId: audio.sourceId,
    quality: audio.quality,
    query: audio.query,
    locator: audio.locator || episode.locator || null,
  };
}

export function createPlaybackService({
  client,
  episodeService,
  sessionStore,
  pluginId,
  translate,
  playVideo,
  switchCurrentItemSource = null,
  accountVault = null,
}) {

  const rememberedSelection = { providerId: null, voice: null };
  // The SDK may finish an effect after a stop, including while reading an account.
  // Check ownership before issuing more work or publishing the result.
  let generation = 0;
  function cancelPlayback() {
    generation++;
  }

  function checkCurrent(token, error) {
    if (token !== generation || isPlaybackCancelled(error)) throw new Error('Playback cancelled');
  }

  const normalizeVoiceKey = (value) =>
    (typeof value === 'string' && value.trim()) ? value.trim().toLowerCase() : null;

  function rememberCandidate(candidate, fallbackProviderId = null) {
    rememberedSelection.providerId = candidate?.providerId || fallbackProviderId || rememberedSelection.providerId;
    const voice = candidate?.voice || candidate?.name || null;
    if (voice) rememberedSelection.voice = voice;
  }

  function hasRememberedSelection() {
    return Boolean(rememberedSelection.providerId);
  }

  function clearRememberedSelection() {
    cancelPlayback();
    rememberedSelection.providerId = null;
    rememberedSelection.voice = null;
  }

  function findRememberedCandidate(episode) {
    if (!rememberedSelection.providerId) return null;
    const audios = Array.isArray(episode?.audios) ? episode.audios : [];
    const byProvider = audios.filter(audio => audio?.providerId === rememberedSelection.providerId);
    if (!byProvider.length) return null;
    if (rememberedSelection.voice) {
      const wanted = normalizeVoiceKey(rememberedSelection.voice);
      const exact = byProvider.find(audio =>
        normalizeVoiceKey(audio?.voice) === wanted || normalizeVoiceKey(audio?.name) === wanted);
      if (exact) return exact;
    }
    return byProvider[0];
  }

  async function resolveSingleDescriptor({ provider, source, query, season, episode, locator = null }, token) {
    checkCurrent(token);
    const cached = sessionStore.getResolution(provider, source, season, episode, locator);
    if (cached) return cached;

    const account = provider && accountVault
      ? await accountVault.getAccount(provider)
      : null;
    checkCurrent(token);
    const response = await client.resolvePlayback({
      provider,
      sourceId: source,
      query,
      season: season ?? null,
      episode: episode ?? null,
      locator: locator || null,
      ...(account ? { account: providerAccountEnvelope(provider, account) } : {}),
    });
    checkCurrent(token);
    if (response?.streamUrl) {
      sessionStore.setResolution(provider, source, season, episode, response, locator);
    }
    return response;
  }

  async function resolveProviderCandidates(providerKey, providerCandidates, stream, selected, context, token) {
    checkCurrent(token);
    // History contains public source IDs only. Reacquire episode-local locators when
    // the viewer actually picks an alternative, without resolving the whole menu.
    const restored = providerCandidates[0];
    if (restored?.fromHistory && episodeService?.fetchEpisodes) {
      const lookup = {
        ...stream, ...restored, id: `${providerKey}:${restored.sourceId}`,
        voice: undefined, playerId: undefined, quality: undefined,
      };
      const { episodes } = await episodeService.fetchEpisodes(lookup, context);
      checkCurrent(token);
      const row = stream.mediaType === 'movie' ? episodes[0] : episodes.find(ep =>
        selected.videoId && ep.videoId
          ? ep.videoId === selected.videoId && ep.mediaId === selected.mediaId
          : ep.season === selected.season && ep.episode === selected.episode);
      if (!row) return [];
      providerCandidates = (row.audios?.length ? row.audios : [row]).map(audio => ({
        ...restored, ...audio, locator: audio.locator || row.locator || null,
        season: row.season, episode: row.episode,
      }));
    }
    const entries = [];
    const uniqueByKey = new Map();
    for (const candidate of providerCandidates) {
      if (isLocatorMissing(candidate)) continue;
      const target = { ...selected, ...candidate };
      const provider = (typeof target?.providerId === 'string' && target.providerId
        ? target.providerId
        : null) || providerKey || providerId(stream);
      const source = (typeof target?.sourceId === 'string' && target.sourceId
        ? target.sourceId
        : null) || sourceId(stream);
      const season = target?.season ?? context?.season ?? null;
      const episode = target?.episode ?? context?.episode ?? null;
      const locator = target?.locator || null;
      const key = resolutionKey({ provider, sourceId: source, season, episode, locator });
      const descriptor = {
        provider,
        source,
        query: sourceQuery(target, context),
        season,
        episode,
        locator,
      };
      entries.push({ candidate, key, descriptor });
      if (!uniqueByKey.has(key)) {
        uniqueByKey.set(key, { key, descriptor });
      }
    }

    const results = new Map();
    const uncached = [];
    for (const entry of uniqueByKey.values()) {
      const { provider, source, season, episode, locator } = entry.descriptor;
      const cached = sessionStore.getResolution(provider, source, season, episode, locator);
      if (cached) {
        results.set(entry.key, cached);
      } else {
        uncached.push(entry);
      }
    }

    if (uncached.length === 1) {
      try {
        const response = await resolveSingleDescriptor(uncached[0].descriptor, token);
        if (response?.streamUrl) results.set(uncached[0].key, response);
      } catch (error) {
        checkCurrent(token, error);
        // Ignore individual voice failures when resolving sibling voices.
      }
    } else if (uncached.length > 1 && typeof client.resolvePlaybacks === 'function') {
      const account = providerKey && accountVault ? await accountVault.getAccount(providerKey) : null;
      const accounts = account ? { [providerKey]: providerAccountEnvelope(providerKey, account) } : null;
      const batchItems = uncached.map((entry, idx) => ({
        id: `voice-${idx}`,
        provider: entry.descriptor.provider,
        sourceId: entry.descriptor.source,
        query: entry.descriptor.query,
        season: entry.descriptor.season,
        episode: entry.descriptor.episode,
        locator: entry.descriptor.locator,
      }));
      checkCurrent(token);
      const batch = await client.resolvePlaybacks(batchItems, accounts);
      checkCurrent(token);
      const byId = new Map((batch?.items || []).map(item => [item.id, item]));
      for (let idx = 0; idx < uncached.length; idx += 1) {
        const entry = uncached[idx];
        const response = byId.get(`voice-${idx}`)?.playback;
        if (response?.streamUrl) {
          sessionStore.setResolution(
            entry.descriptor.provider,
            entry.descriptor.source,
            entry.descriptor.season,
            entry.descriptor.episode,
            response,
            entry.descriptor.locator,
          );
          results.set(entry.key, response);
        }
      }
    } else if (uncached.length > 1) {
      await Promise.all(uncached.map(async (entry) => {
        try {
          const response = await resolveSingleDescriptor(entry.descriptor, token);
          if (response?.streamUrl) results.set(entry.key, response);
        } catch (error) {
          checkCurrent(token, error);
          // Ignore individual voice failures.
        }
      }));
    }

    return entries
      .map(entry => ({ candidate: entry.candidate, response: results.get(entry.key) || null }))
      .filter(entry => Boolean(entry.response?.streamUrl));
  }

  async function resolvePlayback(stream, episode, context, episodes, activeEpisodeId) {
    const token = ++generation;
    let selected = episode || stream;
    // Host-side refs may carry the OWNING PLUGIN id in providerId (web uses that field to
    // address the sandbox). It is NOT a balancer slug — resolving with it makes the backend
    // reject the request ("Unknown online provider 'potok-online-balancers'"). Neutralize it;
    // the real slug comes from sourceStream (or the matched candidate).
    if (selected?.providerId === PLUGIN_ID) {
      selected = { ...selected, providerId: undefined };
    }
    if (!episode && selected?.episode == null && stream?.mediaType !== 'movie') {
      const episodeResponse = await episodeService.fetchEpisodes(stream, context);
      checkCurrent(token);
      const { mediaId, videoId } = sdkMedia(context) || {};
      const match = videoId && episodeResponse.episodes.find(row =>
        row.videoId === videoId && (!mediaId || row.mediaId === mediaId));
      if (match || episodeResponse.episodes[0]) selected = match || episodeResponse.episodes[0];
    } else if (!selected?.videoId && sdkMedia(context)) {
      [selected] = identifyEpisodes([selected], stream, context);
    }

    const candidates = selected?.audios?.length ? selected.audios : [selected];
    const saved = context?.lastSource?.sourceStream ?? (stream.playerId || context?.lastSource ? stream : null);
    const matchesSource = candidate => saved?.providerId && saved.sourceId &&
      (candidate?.providerId || providerId(stream)) === saved?.providerId
      && (candidate?.sourceId || sourceId(stream)) === saved?.sourceId;
    // An explicitly requested voice (the host sends episode.voice when the user switches the
    // dub) beats the stored selectedAudioId — an explicit user request outranks a stored
    // selection. Match case-insensitively against the candidate's plain voice label or its
    // display name; the host may send EITHER the plain label ("Studio Band") or the full
    // "Voice · Quality · Provider" form ("Studio Band · 720p · Kodik") depending on which
    // surface produced it (menu entry vs remembered HLS track), so both sides are reduced to
    // the plain segment before comparison.
    const normalizeVoice = (value) =>
      (typeof value === 'string' && value.trim()) ? value.trim().toLowerCase() : null;
    const plainVoice = (value) => {
      const normalized = normalizeVoice(value);
      return normalized ? normalized.split('·')[0].trim() : null;
    };
    // getEpisodes may fill voice with the provider default. A resume cursor carries
    // the user's native audio choice; an explicit episode selection still wins.
    const resumeVoice = selected?.selectedAudioId == null ? context?.lastSource?.voice : null;
    const voice = resumeVoice || selected?.voice || saved?.voice;
    const requestedVoice = normalizeVoice(voice);
    const requestedPlain = plainVoice(voice);
    const voicesMatch = (candidate) =>
      normalizeVoice(candidate?.voice) === requestedVoice
      || normalizeVoice(candidate?.name) === requestedVoice
      || (requestedPlain != null && (
        plainVoice(candidate?.voice) === requestedPlain
        || plainVoice(candidate?.name) === requestedPlain));
    const byId = candidates.findIndex(candidate =>
      candidate?.id != null && candidate?.id === selected?.selectedAudioId);
    const bySource = candidates.findIndex(matchesSource);
    let byRequestedVoice = -1;
    if (requestedVoice != null) {
      if (byId >= 0 && voicesMatch(candidates[byId])) {
        byRequestedVoice = byId;
      } else if (bySource >= 0) {
        byRequestedVoice = candidates.findIndex(candidate => matchesSource(candidate) && voicesMatch(candidate));
        // A native dub can exist only on the resolved player, outside the episode candidates.
        if (byRequestedVoice < 0 && saved.playerId) byRequestedVoice = bySource;
      }
      if (byRequestedVoice < 0) byRequestedVoice = candidates.findIndex(voicesMatch);
    }
    let selectedCandidateIndex;
    if (byRequestedVoice >= 0) {
      selectedCandidateIndex = byRequestedVoice;
    } else if (requestedVoice != null && selected?.voice && !context?.lastSource) {
      // The requested dub is not among this episode's candidates — fail loudly so the host
      // keeps the current audio instead of silently playing the wrong voice.
      throw new Error(translate('playback.voiceNotFound', {
        voice: selected.voice,
        available: candidates
          .map(candidate => candidate?.name || candidate?.voice)
          .filter(Boolean)
          .join(', '),
      }));
    } else {
      selectedCandidateIndex = byId >= 0 ? byId : Math.max(0, bySource);
    }
    const candidateOrder = [
      selectedCandidateIndex,
      ...candidates.map((_, index) => index).filter(index => index !== selectedCandidateIndex),
    ];
    // Resolve ONLY the selected candidate. Every extra candidate is a separate upstream
    // resolution of a stream the player will not open — that is the "million requests" trap.
    // Refresh path disabled — always do full resolution so episode params reach the API
    const useRefresh = false;
    if (useRefresh) {
      PotokSDK.logging.log('[Playback] resolvePlayback — using refresh (session exists, episode switch)');
      const refreshResult = await refresh({
        session: stored.session,
        onlineProviderId: stored.providerId,
      });
      const cachedResolution = sessionStore.getResolution(
        stored.providerId,
        sourceId(selected) || sourceId(stream),
        selected?.season,
        selected?.episode,
      );
      const response = refreshResult
        ? { ...cachedResolution, ...Object.fromEntries(Object.entries(refreshResult).filter(([, v]) => v != null)) }
        : cachedResolution;
      const primary = {
        candidateIndex: selectedCandidateIndex,
        target: selected,
        response,
        providerId: stored.providerId,
      };
      const resolved = [primary];
      const primaryIndex = 0;
      sessionStore.set(response.session ?? stored.session, stored.providerId);

      // Resolve playlist episodes — skip only when a real http(s) stream URL is present.
      // Plugin-internal `online-balancers://` handles must go through resolution.
      const playlistEpisodes = episodes || [];
      const primarySourceId = sourceId(primary.target) || sourceId(stream);
      const playlistResolverRequests = playlistEpisodes.map(async (ep) => {
        const existingUrl = ep?.streamUrl ?? ep?.url;
        if (isPlayableUrl(existingUrl)) {
          return { episodeId: ep.id, streamUrl: existingUrl, headers: ep.headers, skip: true };
        }
        const epProviderId = ep.providerId || primary.providerId;
        const epSourceId = ep.sourceId || primarySourceId;
        const epSeason = ep.season ?? context?.season;
        const epEpisode = ep.episode ?? context?.episode;
        const cached = sessionStore.getResolution(epProviderId, epSourceId, epSeason, epEpisode);
        if (isPlayableUrl(cached?.streamUrl)) {
          return { episodeId: ep.id, streamUrl: cached.streamUrl, headers: cached.headers, skip: true };
        }
        const account = epProviderId && accountVault
          ? await accountVault.getAccount(epProviderId)
          : null;
        const response = await client.resolvePlayback({
          provider: epProviderId,
          sourceId: epSourceId,
          query: sourceQuery(ep, context),
          season: epSeason ?? null,
          episode: epEpisode ?? null,
          ...(account ? { account: providerAccountEnvelope(epProviderId, account) } : {}),
        });
        if (response?.streamUrl) {
          sessionStore.setResolution(epProviderId, epSourceId, epSeason, epEpisode, response);
        }
        return {
          episodeId: ep.id,
          streamUrl: response?.streamUrl,
          streamType: response?.streamType,
          headers: response?.headers,
          quality: response?.quality,
          variants: response?.variants,
          playbacks: response?.streamUrl ? [response] : [],
        };
      });
      const playlistResolutions = await Promise.allSettled(playlistResolverRequests);
      const resolvedUrlMap = new Map();
      playlistResolutions.forEach((result, idx) => {
        if (result.status === 'fulfilled' && result.value?.streamUrl) {
          resolvedUrlMap.set(playlistEpisodes[idx].id, {
            streamUrl: result.value.streamUrl,
            streamType: result.value.streamType,
            headers: result.value.headers,
            quality: result.value.quality,
            variants: result.value.variants,
          });
        }
      });
      PotokSDK.logging.log('[Playback] playlist episodes resolved (refresh path)', {
        total: playlistEpisodes.length,
        resolved: resolvedUrlMap.size,
        urls: Object.fromEntries(resolvedUrlMap),
      });

      return createPlaybackPayload({
        client,
        primary,
        primaryIndex,
        resolved,
        candidates,
        stream,
        selected,
        context,
        pluginId,
        translate,
        episodes,
        activeEpisodeId,
        resolvedUrlMap,
        candidatePlaybacks: new Map([[primary.candidateIndex, primary.response]]),
        switchCurrentItemSource,
      });
    }

    // Resolve the current episode now; neighboring episodes use HTTP tickets below.
    const allPlaylistEpisodes = episodes || [];
    const selectedSeason = selected?.season ?? context?.season ?? null;
    const selectedEpisode = selected?.episode ?? context?.episode ?? null;
    let windowAnchor = activeEpisodeId != null
      ? allPlaylistEpisodes.findIndex(ep => String(ep.id) === String(activeEpisodeId))
      : -1;
    if (windowAnchor < 0 && selected?.id != null) {
      windowAnchor = allPlaylistEpisodes.findIndex(ep => ep.id === selected.id);
    }
    if (windowAnchor < 0 && selectedEpisode != null) {
      windowAnchor = allPlaylistEpisodes.findIndex(ep =>
        (ep.season ?? null) === selectedSeason && (ep.episode ?? null) === selectedEpisode);
    }
    if (windowAnchor < 0) windowAnchor = 0;
    const anchorEpisodeId = allPlaylistEpisodes[windowAnchor]?.id ?? null;

    const resolveCandidateStream = resolveSingleDescriptor;

    // Resolve the primary: the selected candidate first, then the remaining ones in order.
    // A saved/selected voice whose provider cannot resolve (AnimeLib without its playback
    // locator, a dead balancer) must not kill the whole playback — the first resolvable
    // candidate becomes the primary and the menus/session memory follow it.
    let primaryResponse = null;
    let primaryCandidateIndex = selectedCandidateIndex;
    let primaryTarget = null;
    let lastPrimaryError = null;
    for (const index of candidateOrder) {
      const candidate = candidates[index];
      if (isLocatorMissing(candidate)) {
        PotokSDK.logging.warn('[Playback] candidate skipped: provider requires a locator the descriptor does not carry', {
          providerId: candidate?.providerId,
          voice: candidate?.voice || candidate?.name || null,
        });
        continue;
      }
      const candidateTarget = {
        ...selected,
        ...candidate,
        // `candidate.name` is presentation-only and may contain quality/provider metadata.
        // Only a real provider voice may enter cache keys and backend resolution requests.
        voice: candidate?.voice || selected?.voice || stream?.voice || '',
      };
      try {
        const response = await resolveCandidateStream({
          provider: (typeof candidateTarget?.providerId === 'string' && candidateTarget.providerId
            ? candidateTarget.providerId
            : null) || providerId(stream),
          source: (typeof candidateTarget?.sourceId === 'string' && candidateTarget.sourceId
            ? candidateTarget.sourceId
            : null) || sourceId(stream),
          query: sourceQuery(candidateTarget, context),
          season: candidateTarget?.season ?? context?.season ?? null,
          episode: candidateTarget?.episode ?? context?.episode ?? null,
          locator: candidateTarget?.locator || null,
        }, token);
        checkCurrent(token);
        if (response?.streamUrl) {
          primaryResponse = response;
          primaryCandidateIndex = index;
          primaryTarget = candidateTarget;
          break;
        }
      } catch (error) {
        checkCurrent(token, error);
        lastPrimaryError = error;
        PotokSDK.logging.warn('[Playback] candidate resolve failed, trying the next one', {
          voice: candidateTarget?.voice,
          reason: error instanceof Error ? error.message : String(error),
        });
      }
    }
    if (!primaryResponse?.streamUrl || !primaryTarget) {
      throw new Error(translate('playback.failed'), { cause: lastPrimaryError ?? undefined });
    }
    const target = primaryTarget;
    // Provider for the resolve call: ONLY an explicit providerId on the target counts —
    // episode ids like "1:1" (season:episode) must never be id-derived into a bogus slug,
    // and the host may leave its own plugin id there (sanitized above). Fall back to the
    // sourceStream's provider — the stream the user actually clicked.
    const explicitTargetProvider =
      typeof target?.providerId === 'string' && target.providerId ? target.providerId : null;
    const explicitTargetSource =
      typeof target?.sourceId === 'string' && target.sourceId ? target.sourceId : null;
    const primaryProvider = explicitTargetProvider || providerId(stream);
    const primarySource = explicitTargetSource || sourceId(stream);
    const primarySeason = target?.season ?? context?.season ?? null;
    const primaryEpisode = target?.episode ?? context?.episode ?? null;
    const primaryVoice = target?.voice || null;

    const primary = {
      candidateIndex: primaryCandidateIndex,
      target,
      response: primaryResponse,
      providerId: primaryProvider,
    };
    const primaryIndex = 0;
    const resolved = [primary];
    // Explicit field only on the target — episode ids ("kodik:serial-16224:1:2") must not be
    // id-derived into polluted sourceIds; the stream's sourceId is the correct fallback.
    const primarySourceId =
      (typeof primary.target?.sourceId === 'string' && primary.target.sourceId
        ? primary.target.sourceId
        : null) || sourceId(stream);

    // Resolve the remaining voices of the SELECTED balancer ONLY (for the current episode),
    // so the player's native audio menu holds all ready voices of the chosen balancer
    // without touching any other balancers or neighboring episodes.
    const candidateUrls = new Map([[primaryCandidateIndex, {
      url: primaryResponse.streamUrl,
      headers: primaryResponse.headers,
    }]]);
    const candidatePlaybacks = new Map([[primaryCandidateIndex, primaryResponse]]);

    const sameProviderSiblings = candidates
      .map((candidate, index) => ({ candidate, index }))
      .filter(({ candidate, index }) =>
        index !== primaryCandidateIndex
        && !isLocatorMissing(candidate)
        && ((candidate?.providerId || primaryProvider) === primaryProvider));

    if (sameProviderSiblings.length > 0) {
      const siblingResolved = await resolveProviderCandidates(
        primaryProvider,
        sameProviderSiblings.map(item => item.candidate),
        stream,
        selected,
        context,
        token,
      );
      checkCurrent(token);
      for (const { candidate, response } of siblingResolved) {
        const match = sameProviderSiblings.find(item => item.candidate === candidate);
        if (match && response?.streamUrl) {
          candidateUrls.set(match.index, { url: response.streamUrl, headers: response.headers });
          candidatePlaybacks.set(match.index, response);
        }
      }
    }

    const activeProviderResponses = [{ ...primaryResponse, candidate: primaryTarget }, ...[...candidatePlaybacks.entries()]
      .filter(([idx]) => idx !== primaryCandidateIndex)
      .map(([idx, response]) => ({ ...response, candidate: candidates[idx] }))];
    const restoring = matchesSource(primaryTarget);
    primary.selection = selectionForResponses(
      mergePlaybackPlayers(activeProviderResponses), activeProviderResponses,
      (restoring && saved?.playerId && requestedPlain) || primaryTarget.voice || primaryResponse.voice,
      restoring ? saved : {},
    );

    const resolvedUrlMap = new Map();
    if (anchorEpisodeId != null) {
      resolvedUrlMap.set(anchorEpisodeId, {
        streamUrl: primaryResponse.streamUrl,
        streamType: primaryResponse.streamType,
        headers: primaryResponse.headers,
        audios: candidates.map((candidate, index) => candidateUrls.get(index) ?? null),
        playbacks: activeProviderResponses,
      });
    }

    const resolvedActiveId = activeEpisodeId ?? anchorEpisodeId ?? selected?.id ?? null;

    // Both inline and external players need HTTP URLs before advancing the playlist.
    const externalStreamMap = new Map();
    if (typeof client.createLazyStreams === 'function') {
      try {
        const batchSize = 600;
        const lazyRequests = [];
        const lazyMeta = [];
        const usedProviders = new Set();

        const makeVoiceLabel = (candidate, hasMultipleProviders) => {
          const providerName = (candidate?.provider || candidate?.providerId || stream?.provider || '').trim();
          const rawVoice = (candidate?.voice || candidate?.name || '').trim();
          const cleanVoice = rawVoice.includes(',') ? '' : rawVoice;
          if (!hasMultipleProviders) return cleanVoice || providerName;
          if (!cleanVoice || cleanVoice.toLowerCase() === providerName.toLowerCase()) return providerName;
          return providerName ? `${providerName} · ${cleanVoice}` : cleanVoice;
        };

        const episodeList = Array.isArray(episodes) && episodes.length > 0 ? episodes : [selected];
        const totalVoiceCount = episodeList.reduce(
          (sum, ep) => sum + (Array.isArray(ep?.audios) && ep.audios.length > 0 ? ep.audios.length : 1),
          0,
        );
        const includeAllVoicesPerEpisode = totalVoiceCount <= batchSize;

        const queueLazy = (epKey, candidate, baseEp, label, isSelected, isPrimaryChoice, audioIndex) => {
          if (isLocatorMissing(candidate)) return;
          const target = { ...baseEp, ...candidate };
          const provider = (typeof target?.providerId === 'string' && target.providerId ? target.providerId : null)
            || primaryProvider;
          const source = (typeof target?.sourceId === 'string' && target.sourceId ? target.sourceId : null)
            || sourceId(stream);
          if (!provider || !source) return;
          const reqId = `lazy-${lazyRequests.length}`;
          usedProviders.add(provider);
          lazyRequests.push({
            id: reqId,
            provider,
            sourceId: source,
            query: sourceQuery(target, context),
            season: target?.season ?? context?.season ?? null,
            episode: target?.episode ?? context?.episode ?? null,
            voice: target?.voice || null,
            locator: target?.locator || null,
          });
          lazyMeta.push({ reqId, epKey, label, isSelected, isPrimaryChoice, audioIndex });
        };

        const ensureEntry = (epKey) => {
          let entry = externalStreamMap.get(epKey);
          if (!entry) {
            entry = { streamUrl: null, voices: [] };
            externalStreamMap.set(epKey, entry);
          }
          return entry;
        };

        for (const ep of episodeList) {
          const epKey = String(ep?.id ?? '');
          const isActiveEp = epKey === String(resolvedActiveId ?? '');
          const epCandidates = isActiveEp
            ? candidates
            : (Array.isArray(ep?.audios) && ep.audios.length > 0 ? ep.audios : [ep]);
          const providerSet = new Set(epCandidates.map(c => c?.providerId || primaryProvider).filter(Boolean));
          const multiProvider = providerSet.size > 1;
          const entry = ensureEntry(epKey);

          if (isActiveEp) {
            entry.streamUrl = primaryResponse.streamUrl;
            epCandidates.forEach((candidate, idx) => {
              const label = makeVoiceLabel(candidate, multiProvider);
              const isSelected = idx === primaryCandidateIndex;
              const resolvedPlayback = candidatePlaybacks.get(idx);
              if (resolvedPlayback?.streamUrl) {
                entry.voices.push({
                  label,
                  url: resolvedPlayback.streamUrl,
                  selected: isSelected,
                  ...(Array.isArray(resolvedPlayback.variants) && resolvedPlayback.variants.length > 1
                    ? { variants: resolvedPlayback.variants }
                    : {}),
                });
              } else {
                queueLazy(epKey, candidate, selected, label, isSelected, false);
              }
            });
          } else {
            const available = epCandidates.filter(c => isPlayableUrl(c.url) || !isLocatorMissing(c));
            const sameProvider = available.filter(c => (c.providerId || primaryProvider) === primaryProvider);
            const preferred = (primaryVoice && sameProvider.find(c =>
              normalizeVoiceKey(c.voice) === normalizeVoiceKey(primaryVoice)))
              || sameProvider.find(c => c.sourceId === primarySource)
              || sameProvider[0] || available[0];
            if (!preferred) continue;
            entry.preferredIndex = epCandidates.indexOf(preferred);
            entry.audioUrls = [];
            for (const [index, candidate] of epCandidates.entries()) {
              const isPreferred = candidate === preferred;
              if (!includeAllVoicesPerEpisode && !isPreferred) continue;
              const label = makeVoiceLabel(candidate, multiProvider);
              const direct = isPlayableUrl(candidate.streamUrl) ? candidate.streamUrl : candidate.url;
              if (isPlayableUrl(direct)) {
                if (isPreferred) entry.streamUrl = direct;
                entry.voices.push({ label, url: direct, selected: isPreferred });
              } else {
                queueLazy(epKey, candidate, ep, label, isPreferred, isPreferred, index);
              }
            }
          }
        }

        if (lazyRequests.length > 0) {
          let lazyAccounts = null;
          if (accountVault && usedProviders.size > 0) {
            const entries = await Promise.all([...usedProviders].map(async (pid) => {
              const acc = await accountVault.getAccount(pid);
              return acc ? [pid, providerAccountEnvelope(pid, acc)] : null;
            }));
            const validAccounts = entries.filter(Boolean);
            if (validAccounts.length > 0) lazyAccounts = Object.fromEntries(validAccounts);
          }
          checkCurrent(token);
          for (let offset = 0; offset < lazyRequests.length; offset += batchSize) {
            const batch = lazyRequests.slice(offset, offset + batchSize);
            const lazyResponse = await client.createLazyStreams(batch, lazyAccounts);
            checkCurrent(token);
            const urlById = new Map((lazyResponse?.items || []).map(item => [item.id, item.streamUrl]));
            for (const meta of lazyMeta.slice(offset, offset + batchSize)) {
              const url = urlById.get(meta.reqId);
              if (!isPlayableUrl(url)) continue;
              const entry = ensureEntry(meta.epKey);
              if (meta.isPrimaryChoice) entry.streamUrl = url;
              if (meta.audioIndex != null) entry.audioUrls[meta.audioIndex] = url;
              entry.voices.push({ label: meta.label, url, selected: meta.isSelected });
            }
          }
        }
      } catch (error) {
        checkCurrent(token, error);
        // A ticket service outage must not prevent starting the resolved episode.
      }
    }

    checkCurrent(token);
    if (primaryResponse.session) sessionStore.set(primaryResponse.session, primaryProvider);
    rememberCandidate(primaryTarget, primaryProvider);
    const activeItemMeta = (episodes || []).find(ep => String(ep?.id) === String(resolvedActiveId)) || selected || {};
    // History retains public alternatives only. Never reuse another provider's locator.
    const menuCandidates = [...candidates];
    if (Array.isArray(saved?.sources)) {
      for (const entry of saved.sources.slice(0, 32)) {
        if (!entry?.providerId || !entry.sourceId || candidates.some(c => c.providerId === entry.providerId)) continue;
        menuCandidates.push({
          providerId: entry.providerId, sourceId: entry.sourceId, provider: entry.provider,
          query: stream.query, locator: null, fromHistory: true,
        });
      }
    }
    const sourceStream = playbackSource(stream, primary, menuCandidates);
    const distinctProviders = new Set(menuCandidates.map(c => c?.providerId || primaryProvider).filter(Boolean));
    const lazySettings = distinctProviders.size > 1 && typeof switchCurrentItemSource === 'function'
      ? createLazyPlaybackSettings({
          candidates: menuCandidates,
          sourceStream,
          selectedProviderId: primaryProvider,
          activeResponses: activeProviderResponses,
          activePlayerId: primary.selection?.player.id,
          activeVoice: primary.selection?.voice.name,
          defaultProviderId: primaryProvider,
          defaultProviderName: stream?.provider || primaryProvider,
          itemId: resolvedActiveId,
          identity: {
            mediaId: activeItemMeta.mediaId,
            videoId: activeItemMeta.videoId,
            tmdbId: activeItemMeta.tmdbId,
            tmdbSeason: activeItemMeta.tmdbSeason,
            tmdbEpisode: activeItemMeta.tmdbEpisode,
          },
          resolveProvider: async (nextProviderId) => {
            const matching = menuCandidates.filter(c => (c?.providerId || primaryProvider) === nextProviderId);
            const switchToken = ++generation;
            const entries = await resolveProviderCandidates(nextProviderId, matching, stream, selected, context, switchToken);
            checkCurrent(switchToken);
            if (entries.length > 0) rememberCandidate(entries[0].candidate, nextProviderId);
            return entries.map(({ candidate, response }) => ({ ...response, candidate }));
          },
          switchCurrentItemSource,
          translate,
        })
      : null;

    return createPlaybackPayload({
      client,
      primary,
      primaryIndex,
      resolved,
      candidates,
      sourceStream,
      stream,
      selected,
      context,
      pluginId,
      translate,
      episodes,
      // The payload index must anchor on the actually-resolved episode even when the caller
      // did not name it (older hosts) — otherwise the payload points at playlist[0] and the
      // player mounts the wrong, unresolved item.
      activeEpisodeId: resolvedActiveId,
      resolvedUrlMap,
      candidateUrls,
      candidatePlaybacks,
      switchCurrentItemSource,
      lazySettings,
      externalStreamMap,
    });
  }

  function openPending(stream, episode, context, episodes = undefined, activeEpisodeId = undefined) {
    cancelPlayback();
    if (typeof playVideo !== 'function') throw new Error(translate('playback.failed'));
    const selected = episode || {};
    const candidates = Array.isArray(selected?.audios) && selected.audios.length > 0
      ? selected.audios
      : [];
    const resolvedActiveId = activeEpisodeId ?? selected?.id ?? episodes?.[0]?.id ?? null;
    const activeItemMeta = (episodes || []).find(ep => String(ep?.id) === String(resolvedActiveId)) || selected;
    const lazySettings = createLazyPlaybackSettings({
      candidates,
      sourceStream: playbackSource(stream, { providerId: providerId(stream), target: selected }, candidates),
      selectedProviderId: null,
      activeResponses: null,
      defaultProviderId: providerId(stream),
      defaultProviderName: stream?.provider || providerId(stream),
      itemId: resolvedActiveId,
      identity: {
        mediaId: activeItemMeta.mediaId,
        videoId: activeItemMeta.videoId,
        tmdbId: activeItemMeta.tmdbId,
        tmdbSeason: activeItemMeta.tmdbSeason,
        tmdbEpisode: activeItemMeta.tmdbEpisode,
      },
      resolveProvider: async (nextProviderId) => {
        const matching = candidates.filter(c => (c?.providerId || providerId(stream)) === nextProviderId);
        const switchToken = ++generation;
        const entries = await resolveProviderCandidates(nextProviderId, matching, stream, selected, context, switchToken);
        checkCurrent(switchToken);
        if (entries.length > 0) rememberCandidate(entries[0].candidate, nextProviderId);
        return entries.map(({ candidate, response }) => ({ ...response, candidate }));
      },
      switchCurrentItemSource,
      translate,
    });

    const payload = createPlaybackPayload({
      client,
      primary: {
        candidateIndex: -1,
        target: selected,
        response: { streamUrl: '', streamType: 'm3u8' },
        providerId: providerId(stream),
      },
      primaryIndex: 0,
      resolved: [],
      candidates,
      stream,
      selected,
      context,
      pluginId,
      translate,
      episodes,
      activeEpisodeId: resolvedActiveId,
      resolvedUrlMap: new Map(resolvedActiveId != null
        ? [[resolvedActiveId, { streamUrl: '', streamType: 'm3u8', audios: [], playbacks: [] }]]
        : []),
      candidateUrls: new Map(),
      candidatePlaybacks: new Map(),
      switchCurrentItemSource,
      lazySettings,
      preloadPrompt: {
        message: translate('playback.pickPrompt'),
        actionLabel: translate('playback.chooseBalancer'),
        settingId: 'online-source',
      },
    });

    const inlinePayload = { ...payload, mount: 'inline' };
    playVideo(inlinePayload);
    return inlinePayload;
  }

  async function refresh(payload) {
    const token = generation;
    const stored = sessionStore.get();
    const session = payload?.session || payload?.playbackInfo?.session || stored?.session;
    const sourceProviderId = payload?.onlineProviderId || payload?.playbackInfo?.onlineProviderId
      || stored?.providerId;
    if (!session) throw new Error(translate('playback.missingSession'));
    const account = sourceProviderId && accountVault
      ? await accountVault.getAccount(sourceProviderId)
      : null;
    checkCurrent(token);
    const response = await client.refreshPlayback(
      session,
      account ? providerAccountEnvelope(sourceProviderId, account) : null,
    );
    checkCurrent(token);
    sessionStore.set(response.session || session, sourceProviderId);
    return {
      streamUrl: response.streamUrl,
      streamType: response.streamType || 'm3u8',
      voice: response.voice,
    };
  }

  async function play(stream, episode, context, episodes, activeEpisodeId) {
    const pending = resolvePlayback(stream, episode, context, episodes, activeEpisodeId);
    const token = generation;
    const payload = await pending;
    checkCurrent(token);
    PotokSDK.logging.log('[Playback] play — payload built', {
      streamType: payload.streamType,
      title: payload.title,
      season: payload.season,
      episode: payload.episode,
      playlistLength: payload.playlist?.length,
      playlistIndex: payload.playlistIndex,
      hasSourceStream: !!payload.sourceStream,
      providerId: payload.providerId,
      onlineProviderId: payload.onlineProviderId,
    });
    if (typeof playVideo !== 'function') throw new Error(translate('playback.failed'));
    // The plugin page renders the InlinePlayer stage — request inline mounting so the host embeds
    // the player there instead of lifting the fullscreen overlay.
    const inlinePayload = { ...payload, mount: 'inline' };
    PotokSDK.logging.log('[Playback] play — calling playVideo with payload (mount=inline)');
    await playVideo(inlinePayload);
    return payload;
  }

  return Object.freeze({
    cancelPlayback,
    resolvePlayback,
    play,
    openPending,
    refresh,
    hasRememberedSelection,
    clearRememberedSelection,
    findRememberedCandidate,
  });
}
