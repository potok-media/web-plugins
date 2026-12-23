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

export function selectionForResponses(players, responses, preferredVoice) {
  const primary = (responses || [])[0] || {};
  const player = findByIdentity(players, primary.player);
  const voice = player?.voices.find(item =>
    same(item.id, preferredVoice) || same(item.name, preferredVoice));
  return selectPlaybackOption(players, {
    playerId: primary.player,
    playerName: primary.player,
    voiceId: voice?.id || primary.voice,
    voiceName: voice?.name || primary.voice,
    qualityId: primary.quality,
    qualityName: primary.quality,
  });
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
  candidates,
  selectedCandidateIndex,
  defaultProviderId = null,
  defaultProviderName = null,
  itemId,
  identity,
  resolveCandidate,
  switchCurrentItemSource,
  translate,
}) {
  if (!Array.isArray(candidates) || candidates.length === 0 || typeof switchCurrentItemSource !== 'function') {
    return [];
  }

  const candidateKey = (candidate, index) => candidate?.id || `candidate-${index}`;
  const providerOf = (candidate) => text(candidate?.providerId) || text(defaultProviderId) || '';
  const providerLabelOf = (candidate) => text(candidate?.provider) || text(defaultProviderName) || providerOf(candidate);
  const current = selectedCandidateIndex >= 0 ? candidates[selectedCandidateIndex] : null;
  const currentProviderId = current ? providerOf(current) : '';
  const currentVoice = text(current?.voice) || text(current?.name) || '';

  const balancers = [];
  const seenBalancers = new Set();
  for (const candidate of candidates) {
    const providerId = providerOf(candidate);
    if (!providerId || seenBalancers.has(providerId)) continue;
    seenBalancers.add(providerId);
    balancers.push({ id: providerId, label: providerLabelOf(candidate) });
  }

  const voiceEntries = candidates
    .map((candidate, index) => ({ candidate, index, id: candidateKey(candidate, index) }))
    .filter(({ candidate }) => !currentProviderId || providerOf(candidate) === currentProviderId);

  const performSwitch = async (nextIndex, context) => {
    if (nextIndex < 0 || nextIndex >= candidates.length) return;
    const candidate = candidates[nextIndex];
    try {
      const response = await resolveCandidate(nextIndex, candidate);
      if (!response?.streamUrl) return;
      const players = mergePlaybackPlayers([response]);
      const selection = selectionForResponses(
        players,
        [response],
        candidate?.voice || response.voice,
      );
      const variants = selection
        ? playbackVariants(selection.voice)
        : (Array.isArray(response.variants) && response.variants.length > 0 ? response.variants : undefined);
      const quality = selection
        ? (selection.quality.name || selection.quality.id)
        : response.quality;
      const voice = text(candidate?.voice) || text(response.voice) || text(candidate?.name) || undefined;
      switchCurrentItemSource({
        ...identity,
        playlistIndex: context?.playlistIndex ?? 0,
        episodeId: context?.episodeId ?? itemId ?? null,
        startAt: Number.isFinite(context?.positionSec) ? context.positionSec : 0,
        streamUrl: selection?.quality?.streamUrl || response.streamUrl,
        streamType: selection?.quality?.streamType || response.streamType || 'm3u8',
        voice,
        quality,
        variants,
        audios: [],
        settings: createLazyPlaybackSettings({
          candidates,
          selectedCandidateIndex: nextIndex,
          defaultProviderId,
          defaultProviderName,
          itemId,
          identity,
          resolveCandidate,
          switchCurrentItemSource,
          translate,
        }),
      });
    } catch {
      // Errors are surfaced by resolveCandidate / HUD; keep current playback alive.
    }
  };

  const settings = [];
  if (balancers.length > 0) {
    const sourceDisabled = balancers.length <= 1 && Boolean(currentProviderId);
    settings.push({
      id: 'online-source',
      type: 'select',
      role: 'source',
      label: translate('filters.source'),
      selectedId: currentProviderId || translate('playback.chooseBalancer'),
      options: balancers.map(balancer => ({
        id: balancer.id,
        label: balancer.label,
        ...(sourceDisabled ? { disabled: true } : {}),
      })),
      onChange(providerId, context) {
        if (sourceDisabled) return;
        const matching = candidates
          .map((candidate, index) => ({ candidate, index }))
          .filter(({ candidate }) => text(candidate?.providerId) === providerId);
        if (!matching.length) return;
        const sameVoice = currentVoice
          ? matching.find(({ candidate }) => same(candidate?.voice, currentVoice) || same(candidate?.name, currentVoice))
          : null;
        const chosen = sameVoice || matching[0];
        void performSwitch(chosen.index, context);
      },
    });
  }

  if (voiceEntries.length > 0) {
    const voiceDisabled = voiceEntries.length <= 1 && Boolean(current);
    settings.push({
      id: 'online-voice',
      type: 'select',
      role: 'audio',
      label: translate('filters.voice'),
      selectedId: current ? candidateKey(current, selectedCandidateIndex) : translate('playback.chooseVoice'),
      options: voiceEntries.map(({ candidate, index, id }) => ({
        id,
        label: currentProviderId
          ? (text(candidate?.voice) || text(candidate?.name) || translate('playback.voiceNumber', { number: index + 1 }))
          : (text(candidate?.name) || text(candidate?.voice) || translate('playback.voiceNumber', { number: index + 1 })),
        ...(voiceDisabled ? { disabled: true } : {}),
      })),
      onChange(optionId, context) {
        if (voiceDisabled) return;
        const matched = voiceEntries.find(entry => entry.id === optionId);
        if (!matched) return;
        void performSwitch(matched.index, context);
      },
    });
  }

  return settings;
}
