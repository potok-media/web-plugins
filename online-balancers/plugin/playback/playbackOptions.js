const text = (value) => typeof value === 'string' && value.trim() ? value.trim() : null;

const same = (left, right) =>
  text(left)?.toLowerCase() === text(right)?.toLowerCase();

function responsePlayers(response, fallbackId = 'default') {
  const players = Array.isArray(response?.players) ? response.players : [];
  if (players.length > 0) return players;
  if (!response?.streamUrl) return [];

  const qualities = Array.isArray(response.variants) && response.variants.length > 0
    ? response.variants.map((variant, index) => ({
        id: text(variant?.quality) || `quality-${index + 1}`,
        name: text(variant?.quality),
        streamUrl: variant?.url,
        streamType: response.streamType || 'm3u8',
      }))
    : [{
        id: text(response.quality) || 'default',
        name: text(response.quality),
        streamUrl: response.streamUrl,
        streamType: response.streamType || 'm3u8',
      }];

  return [{
    id: text(response.player) || fallbackId,
    name: text(response.player) || fallbackId,
    voices: [{
      id: text(response.voice) || 'default',
      name: text(response.voice),
      qualities,
    }],
  }];
}

export function mergePlaybackPlayers(responses) {
  const players = [];
  const playerById = new Map();

  for (const [responseIndex, response] of (responses || []).entries()) {
    for (const rawPlayer of responsePlayers(response, `source-${responseIndex + 1}`)) {
      const playerId = text(rawPlayer?.id) || `source-${responseIndex + 1}`;
      let player = playerById.get(playerId);
      if (!player) {
        player = {
          id: playerId,
          name: text(rawPlayer?.name) || playerId,
          voices: [],
          voiceById: new Map(),
        };
        playerById.set(playerId, player);
        players.push(player);
      }

      for (const [voiceIndex, rawVoice] of (rawPlayer?.voices || []).entries()) {
        const voiceId = text(rawVoice?.id) || `voice-${voiceIndex + 1}`;
        let voice = player.voiceById.get(voiceId);
        if (!voice) {
          voice = {
            id: voiceId,
            name: text(rawVoice?.name) || voiceId,
            qualities: [],
            qualityIds: new Set(),
          };
          player.voiceById.set(voiceId, voice);
          player.voices.push(voice);
        }

        for (const [qualityIndex, rawQuality] of (rawVoice?.qualities || []).entries()) {
          const streamUrl = text(rawQuality?.streamUrl);
          if (!streamUrl) continue;
          const qualityId = text(rawQuality?.id) || `quality-${qualityIndex + 1}`;
          if (voice.qualityIds.has(qualityId)) continue;
          voice.qualityIds.add(qualityId);
          voice.qualities.push({
            candidate: response.candidate,
            id: qualityId,
            name: text(rawQuality?.name) || qualityId,
            streamUrl,
            streamType: text(rawQuality?.streamType) || 'm3u8',
          });
        }
      }
    }
  }

  return players
    .map(({ voiceById, ...player }) => ({
      ...player,
      voices: player.voices
        .filter(voice => voice.qualities.length > 0)
        .map(({ qualityIds, ...voice }) => voice),
    }))
    .filter(player => player.voices.length > 0);
}

function findByIdentity(items, id, name = id) {
  return items.find(item => same(item.id, id))
    || items.find(item => same(item.name, name))
    || items[0]
    || null;
}

export function selectPlaybackOption(players, preferred = {}) {
  const player = findByIdentity(players, preferred.playerId, preferred.playerName);
  if (!player) return null;
  const voice = findByIdentity(player.voices, preferred.voiceId, preferred.voiceName);
  if (!voice) return null;
  const quality = findByIdentity(voice.qualities, preferred.qualityId, preferred.qualityName);
  if (!quality) return null;
  return { player, voice, quality };
}

export function selectionForResponses(players, responses, preferredVoice, preferred = {}) {
  const primary = (responses || [])[0] || {};
  const player = players.find(item => same(item.id, preferred.playerId))
    || findByIdentity(players, primary.player);
  const voice = player?.voices.find(item =>
    same(item.id, preferredVoice) || same(item.name, preferredVoice));
  const selectedVoice = voice || findByIdentity(player?.voices || [], primary.voice);
  const quality = selectedVoice?.qualities.find(item =>
    same(item.id, preferred.quality) || same(item.name, preferred.quality));
  return selectPlaybackOption(players, {
    playerId: player?.id,
    voiceId: voice?.id || primary.voice,
    voiceName: voice?.name || primary.voice,
    qualityId: quality?.id || primary.quality,
  });
}

export function selectionSource(base, selection) {
  const candidate = selection.quality.candidate;
  const providerId = candidate?.providerId || base.providerId;
  const sourceId = candidate?.sourceId || base.sourceId;
  return {
    ...base,
    ...(providerId && sourceId ? { id: `${providerId}:${sourceId}` } : {}),
    providerId, sourceId,
    query: candidate?.query ?? base.query,
    playerId: selection.player.id,
    voice: selection.voice.name || selection.voice.id,
    quality: selection.quality.name || selection.quality.id,
  };
}

export function playbackVariants(voice) {
  return voice.qualities.map(quality => ({
    url: quality.streamUrl,
    quality: quality.name || quality.id,
  }));
}

export function playbackAudios(player, preferredQuality) {
  return player.voices.map((voice) => {
    const quality = findByIdentity(
      voice.qualities,
      preferredQuality,
      preferredQuality,
    );
    return {
      id: voice.id,
      name: voice.name || voice.id,
      voice: voice.name || voice.id,
      url: quality.streamUrl,
      quality: quality.name || quality.id,
      variants: playbackVariants(voice),
    };
  });
}

export function createPlaybackSettings({
  sourceStream,
  players,
  selection,
  itemId,
  identity,
  switchCurrentItemSource,
  translate,
}) {
  if (!selection || typeof switchCurrentItemSource !== 'function') return [];

  const switchTo = (next, context) => {
    if (!next) return;
    switchCurrentItemSource({
      ...identity,
      sourceStream: selectionSource(sourceStream, next),
      playlistIndex: context.playlistIndex,
      // The host checks the playlist row id; SDK callbacks can lack episodeId.
      episodeId: context.episodeId ?? itemId ?? null,
      startAt: context.positionSec,
      streamUrl: next.quality.streamUrl,
      streamType: next.quality.streamType,
      voice: next.voice.name || next.voice.id,
      quality: next.quality.name || next.quality.id,
      variants: playbackVariants(next.voice),
      audios: playbackAudios(next.player, next.quality.name || next.quality.id),
      settings: createPlaybackSettings({
        sourceStream,
        players,
        selection: next,
        itemId,
        identity,
        switchCurrentItemSource,
        translate,
      }),
    });
  };

  const settings = [];
  const sourceDisabled = players.length <= 1;
  settings.push({
    id: 'online-source',
    type: 'select',
    label: translate('filters.source'),
    selectedId: selection.player.id,
    options: players.map(player => ({
      id: player.id,
      label: player.name || player.id,
      ...(sourceDisabled ? { disabled: true } : {}),
    })),
    onChange(playerId, context) {
      if (sourceDisabled) return;
      const player = findByIdentity(players, playerId);
      const voice = findByIdentity(
        player?.voices || [],
        selection.voice.id,
        selection.voice.name,
      );
      const quality = findByIdentity(
        voice?.qualities || [],
        context.quality,
        selection.quality.name,
      );
      switchTo(player && voice && quality ? { player, voice, quality } : null, context);
    },
  });

  return settings;
}

export function createLazyPlaybackSettings({
  sourceStream,
  candidates,
  selectedProviderId = null,
  activeResponses = null,
  activePlayerId = null,
  activeVoice = null,
  defaultProviderId = null,
  defaultProviderName = null,
  itemId,
  identity,
  resolveProvider,
  switchCurrentItemSource,
  translate,
}) {
  if (!Array.isArray(candidates) || candidates.length === 0 || typeof switchCurrentItemSource !== 'function') {
    return [];
  }

  const providerOf = (candidate) => text(candidate?.providerId) || text(defaultProviderId) || '';
  const providerLabelOf = (candidate) => text(candidate?.provider) || text(defaultProviderName) || providerOf(candidate);
  const currentProviderId = text(selectedProviderId) || '';

  const activePlayers = Array.isArray(activeResponses) && activeResponses.length > 0
    ? mergePlaybackPlayers(activeResponses)
    : [];
  const activeSelection = activePlayers.length > 0
    ? selectPlaybackOption(activePlayers, {
        playerId: activePlayerId || activeResponses[0]?.player,
        playerName: activePlayerId || activeResponses[0]?.player,
        voiceId: activeVoice || activeResponses[0]?.voice,
        voiceName: activeVoice || activeResponses[0]?.voice,
        qualityId: activeResponses[0]?.quality,
        qualityName: activeResponses[0]?.quality,
      })
    : null;
  const hasInternalPlayers = activePlayers.length > 0 && Boolean(activeSelection);

  const sourceOptions = [];
  const seenProviders = new Set();

  if (hasInternalPlayers && currentProviderId) {
    seenProviders.add(currentProviderId);
    for (const player of activePlayers) {
      sourceOptions.push({
        id: `internal:${player.id}`,
        label: player.name || player.id,
      });
    }
  }

  for (const candidate of candidates) {
    const providerId = providerOf(candidate);
    if (!providerId || seenProviders.has(providerId)) continue;
    seenProviders.add(providerId);
    sourceOptions.push({
      id: providerId,
      label: providerLabelOf(candidate),
    });
  }

  if (sourceOptions.length === 0) return [];

  const applyInternalSelection = (nextSelection, context) => {
    if (!nextSelection) return;
    const quality = nextSelection.quality.name || nextSelection.quality.id;
    switchCurrentItemSource({
      ...identity,
      sourceStream: selectionSource(sourceStream, nextSelection),
      playlistIndex: context?.playlistIndex ?? 0,
      episodeId: context?.episodeId ?? itemId ?? null,
      startAt: Number.isFinite(context?.positionSec) ? context.positionSec : 0,
      streamUrl: nextSelection.quality.streamUrl,
      streamType: nextSelection.quality.streamType,
      voice: nextSelection.voice.name || nextSelection.voice.id,
      quality,
      variants: playbackVariants(nextSelection.voice),
      audios: playbackAudios(nextSelection.player, quality),
      settings: createLazyPlaybackSettings({
        sourceStream,
        candidates,
        selectedProviderId: currentProviderId,
        activeResponses,
        activePlayerId: nextSelection.player.id,
        activeVoice: nextSelection.voice.name || nextSelection.voice.id,
        defaultProviderId,
        defaultProviderName,
        itemId,
        identity,
        resolveProvider,
        switchCurrentItemSource,
        translate,
      }),
    });
  };

  const performProviderSwitch = async (nextProviderId, context) => {
    if (typeof resolveProvider !== 'function') return;
    try {
      const preferredVoice = activeSelection?.voice?.name || activeVoice || null;
      const responses = await resolveProvider(nextProviderId, preferredVoice);
      const valid = (responses || []).filter(response => response?.streamUrl);
      if (valid.length === 0) return;

      const players = mergePlaybackPlayers(valid);
      const selection = selectionForResponses(players, valid, preferredVoice, { quality: context?.quality });
      if (!selection) return;

      const quality = selection.quality.name || selection.quality.id;
      switchCurrentItemSource({
        ...identity,
        sourceStream: selectionSource(sourceStream, selection),
        playlistIndex: context?.playlistIndex ?? 0,
        episodeId: context?.episodeId ?? itemId ?? null,
        startAt: Number.isFinite(context?.positionSec) ? context.positionSec : 0,
        streamUrl: selection.quality.streamUrl,
        streamType: selection.quality.streamType,
        voice: selection.voice.name || selection.voice.id,
        quality,
        variants: playbackVariants(selection.voice),
        audios: playbackAudios(selection.player, quality),
        settings: createLazyPlaybackSettings({
          sourceStream,
          candidates,
          selectedProviderId: nextProviderId,
          activeResponses: valid,
          activePlayerId: selection.player.id,
          activeVoice: selection.voice.name || selection.voice.id,
          defaultProviderId,
          defaultProviderName,
          itemId,
          identity,
          resolveProvider,
          switchCurrentItemSource,
          translate,
        }),
      });
    } catch {
      // Errors are surfaced by resolveProvider / HUD; keep current playback alive.
    }
  };

  const selectedSourceId = hasInternalPlayers
    ? `internal:${activeSelection.player.id}`
    : (currentProviderId || translate('playback.chooseBalancer'));
  const sourceDisabled = sourceOptions.length <= 1 && Boolean(currentProviderId);

  return [{
    id: 'online-source',
    type: 'select',
    label: translate('filters.source'),
    selectedId: selectedSourceId,
    options: sourceOptions.map(option => ({
      id: option.id,
      label: option.label,
      ...(sourceDisabled ? { disabled: true } : {}),
    })),
    onChange(optionId, context) {
      if (sourceDisabled) return;
      if (optionId.startsWith('internal:') && hasInternalPlayers) {
        const targetPlayerId = optionId.slice('internal:'.length);
        const next = selectPlaybackOption(activePlayers, {
          playerId: targetPlayerId,
          playerName: targetPlayerId,
          voiceId: activeSelection.voice.id,
          voiceName: activeSelection.voice.name,
          qualityId: context?.quality || activeSelection.quality.name,
          qualityName: context?.quality || activeSelection.quality.name,
        });
        applyInternalSelection(next, context);
        return;
      }
      return performProviderSwitch(optionId, context);
    },
  }];
}
