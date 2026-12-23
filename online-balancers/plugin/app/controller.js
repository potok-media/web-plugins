import { pageContextFromRoute } from '../routing/mediaContext.js';
import { episodeSource } from '../search/mediaParts.js';
import { selectAudio } from '../playback/playbackController.js';
import { sourceSubtitle } from '../media/sourceMeta.js';
import { resetPageFilters, resetPageSelection } from './state.js';

export function createAppController({
  state,
  searchService,
  episodeService,
  playbackService,
  accountVault,
  client,
  registry,
  ui,
  translate,
}) {
  let render = () => {};
  let searchRevision = 0;
  let searchWaitTimer = null;

  function emit() {
    render();
  }

  function stopSearchWaitTimer(revision = null) {
    if (!searchWaitTimer || (revision !== null && searchWaitTimer.revision !== revision)) return;
    clearInterval(searchWaitTimer.id);
    searchWaitTimer = null;
  }

  function startSearchWaitTimer(revision, startedAt) {
    stopSearchWaitTimer();
    const id = setInterval(() => {
      if (revision !== searchRevision) {
        stopSearchWaitTimer(revision);
        return;
      }
      const elapsedSeconds = Math.floor((Date.now() - startedAt) / 1000);
      if (elapsedSeconds < 10) return;
      state.searchWaitRemainingSeconds = Math.max(0, 60 - elapsedSeconds);
      emit();
    }, 1000);
    searchWaitTimer = { id, revision };
  }

  async function loadAccounts({ renderResult = true } = {}) {
    const accounts = await accountVault.loadAccounts();
    state.accounts = Object.fromEntries(Object.entries(accounts).map(([providerId, account]) => [providerId, {
      connected: true,
      label: account.label || '',
      ...(providerId === 'rezka' && account.host ? { host: account.host } : {}),
    }]));
    if (renderResult) emit();
    return state.accounts;
  }

  function resetAccountFlow() {
    stopAutoPoll();
    state.accountStatus = 'idle';
    state.accountError = '';
    state.kinoPubDevice = null;
    state.accountDraft = {
      label: '',
      host: 'https://rezka.ag',
      login: '',
      password: '',
    };
  }

  async function finishAccountChange(providerId, account = null) {
    if (account) await accountVault.saveAccount(providerId, account);
    else await accountVault.removeAccount(providerId);
    await loadAccounts({ renderResult: false });
    state.accountProvider = '';
    resetAccountFlow();
    emit();
    if (state.context.title) await runSearch(true);
  }

  async function runAccountAction(action) {
    if (state.accountStatus === 'loading') return;
    state.accountStatus = 'loading';
    state.accountError = '';
    emit();
    try {
      await action();
    } catch (error) {
      state.accountStatus = 'error';
      state.accountError = error instanceof Error ? error.message : String(error);
      state.accountDraft.password = '';
      emit();
    }
  }

  function stopAutoPoll() {
    const timer = state.kinoPubPollTimer;
    if (timer) {
      clearInterval(timer);
      state.kinoPubPollTimer = null;
    }
  }

  function startAutoPoll() {
    stopAutoPoll();
    if (!state.kinoPubDevice?.code) return;
    const interval = (state.kinoPubDevice.interval ?? 5) * 1000;
    state.kinoPubPollTimer = setInterval(async () => {
      if (!state.kinoPubDevice?.code) { stopAutoPoll(); return; }
      try {
        const result = await client.pollKinoPubDevice(state.kinoPubDevice.code);
        if (result.account) {
          stopAutoPoll();
          await finishAccountChange('kinopub', result.account.values);
        }
      } catch {
        // polling errors are expected until user activates the device
      }
    }, interval);
  }

  function openAccountProvider(providerId) {
    const provider = registry.accounts.find(item => item.id === providerId);
    if (!provider) return;
    resetAccountFlow();
    state.accountsOpen = true;
    state.accountProvider = provider.id;
    const account = state.accounts[provider.id] || {};
    state.accountDraft = {
      ...state.accountDraft,
      label: account.label || '',
      host: account.host || 'https://rezka.ag',
      login: account.label || '',
    };
    emit();
  }

  // Every provider starts 'loading'; account providers without a stored account are
  // 'locked' up front (their chips open the accounts modal instead of searching).
  async function initProviderStatus() {
    const status = {};
    for (const source of registry?.free ?? []) status[source.id] = { status: 'loading' };
    for (const source of registry?.accounts ?? []) {
      const account = await accountVault?.getAccount(source.id);
      status[source.id] = account ? { status: 'loading' } : { status: 'locked' };
    }
    return status;
  }

  async function runSearch(renderLoading = true) {
    const revision = ++searchRevision;
    state.status = 'loading';
    state.error = '';
    state.errors = {};
    state.items = [];
    state.searchWaitRemainingSeconds = null;
    const status = await initProviderStatus();
    if (revision !== searchRevision) return;
    state.providerStatus = status;
    state.expandedTails = {};
    resetPageFilters(state);
    if (renderLoading) emit();
    const startedAt = Date.now();
    startSearchWaitTimer(revision, startedAt);
    try {
      const result = await searchService.search(state.context, progress => {
        if (revision !== searchRevision) return;
        state.items = progress.items;
        applyProgress(progress);
        emit();
      });
      if (revision !== searchRevision) return;
      state.items = [...result.items, ...(result.unresolvedItems || [])];
      state.errors = result.errors;
      finalizeProviderStatus();
      state.status = 'ready';
    } catch (error) {
      if (revision !== searchRevision) return;
      state.status = 'error';
      const message = error instanceof Error ? error.message : String(error);
      const marker = translate('search.timeoutMarker');
      const timedOut = /timeout|timed out/i.test(message)
        || (marker && message.toLowerCase().includes(marker))
        || Date.now() - startedAt >= 59_000;
      state.error = timedOut ? translate('search.timeoutMessage') : message;
      if (timedOut) {
        void Promise.resolve(ui.showHUD?.('error', translate('search.timeoutNotification')))
          .catch(() => {});
      }
    } finally {
      stopSearchWaitTimer(revision);
      if (revision === searchRevision) state.searchWaitRemainingSeconds = null;
    }
    emit();
  }

  function applyProgress(progress) {
    if (progress.providerId && progress.providerStatus) {
      state.providerStatus[progress.providerId] = progress.providerStatus === 'error'
        ? { status: 'error', error: progress.errors?.[progress.providerId] || 'error' }
        : { status: progress.providerStatus };
    }
    for (const item of progress.items) {
      if (state.providerStatus[item.providerId]?.status === 'loading') {
        state.providerStatus[item.providerId] = { status: 'ok' };
      }
    }
    for (const [providerId, message] of Object.entries(progress.errors)) {
      state.providerStatus[providerId] = { status: 'error', error: message };
    }
    // Providers still 'loading' after the stream ends answered empty — finalizeProviderStatus
    // flips them when the search promise resolves.
  }

  function finalizeProviderStatus() {
    for (const [providerId, entry] of Object.entries(state.providerStatus)) {
      if (entry.status === 'loading') state.providerStatus[providerId] = { status: 'empty' };
    }
  }

  function applyRoute(props) {
    const context = pageContextFromRoute(props?.query || {});
    if (props?.media) context.media = props.media;
    const routeKey = JSON.stringify(context);
    if (routeKey === state.routeKey) return;

    searchRevision += 1;
    state.routeKey = routeKey;
    state.context = context;
    state.query = context.title || '';
    state.status = context.title ? 'loading' : 'idle';
    state.items = [];
    state.errors = {};
    state.error = '';
    state.searchWaitRemainingSeconds = null;
    state.providerStatus = {};
    state.expandedTails = {};
    resetPageFilters(state);
    resetPageSelection(state);
    ui.dismissEpisodes?.();
    if (context.title) void runSearch(false);
  }

  // Episodes travel to the host as data (ui.presentEpisodes): the host renders its own episode panel
  // in the workspace rail and routes play/reorder/close back through the callbacks registered here.
  function presentSelectedEpisodes() {
    if (!state.episodeSelectorOpen || !state.selectedStream) return;
    if (state.selectedEpisodes.length <= 1) {
      ui.dismissEpisodes?.();
      return;
    }
    ui.presentEpisodes?.({
      episodeSource: state.selectedStream.episodeSource || episodeSource(state.selectedStream.variants[0], state.context),
      title: state.selectedStream.title || state.context.title || '',
      subtitle: sourceSubtitle(state.selectedStream, translate),
      ...(state.context?.backdropSrc ? { backdropSrc: state.context.backdropSrc } : {}),
      episodes: state.selectedEpisodes,
      canReorder: true,
      closePlaybackOnDismiss: true,
      onPlay: (episode, audioId) => actions.playEpisode(episode, audioId),
      onClose: () => actions.closeEpisodeSelector(),
      onReorder: (episodes) => actions.reorderEpisodes(episodes),
    });
  }

  function activeEpisode() {
    if (!state.selectedEpisodes.length) return null;
    if (state.activeEpisodeId) {
      const match = state.selectedEpisodes.find(ep => String(ep?.id || '') === state.activeEpisodeId);
      if (match) return match;
    }
    return state.selectedEpisodes[0];
  }

  function findMatchingAudio(episode, balancerId, voice) {
    const audios = Array.isArray(episode?.audios) ? episode.audios : [];
    if (!audios.length || !balancerId) return null;
    const byBalancer = audios.filter(audio => audio?.providerId === balancerId);
    if (!byBalancer.length) return null;
    if (voice) {
      const wanted = String(voice).trim().toLowerCase();
      const exact = byBalancer.find(audio =>
        String(audio?.voice || '').trim().toLowerCase() === wanted
        || String(audio?.name || '').trim().toLowerCase() === wanted);
      if (exact) return exact;
    }
    return byBalancer.length === 1 ? byBalancer[0] : null;
  }

  async function playEpisode(group, episode, audioId = null) {
    try {
      ui.showHUD('info', translate('playback.opening'), 1200);
      state.playbackPending = true;
      state.playbackStarted = true;
      emit();
      const selected = selectAudio(episode, audioId);
      const stream = group.variants.find(item =>
        item.providerId === selected?.providerId && item.sourceId === selected?.sourceId)
        || group.variants[0];
      const playbackEpisode = group.mediaType === 'movie'
        ? { ...selected, season: null, episode: null }
        : selected;
      await playbackService.play(
        stream,
        playbackEpisode,
        state.context,
        group.mediaType === 'movie' ? undefined : state.selectedEpisodes,
        group.mediaType === 'movie' ? undefined : String(selected?.id || ''),
      );
      // Publish the completed transition as well as mutating the local state. While the host player
      // is mounted it masks this stage, but after the player closes the latest plugin schema becomes
      // visible again; leaving the last emitted schema at loading=true resurrects a phantom loader.
      state.playbackPending = false;
      emit();
    } catch (error) {
      state.playbackPending = false;
      emit();
      ui.showHUD('error', error instanceof Error ? error.message : String(error));
    }
  }

  async function openSource(group) {
    const routeKey = state.routeKey;
    state.selectedId = group.id;
    state.selectedStream = group;
    state.selectedEpisodes = [];
    state.activeEpisodeId = '';
    state.selectedBalancer = '';
    state.selectedVoice = '';
    state.selectedAudioId = '';
    state.playbackStarted = false;
    state.episodeSelectorOpen = false;
    state.episodeStatus = 'loading';
    state.episodeError = '';
    ui.dismissEpisodes?.();
    emit();
    try {
      const result = await episodeService.fetchGroupedEpisodes(group, state.context);
      if (state.routeKey !== routeKey || state.selectedId !== group.id) return;
      if (!result.episodes.length) throw new Error(translate('episodes.empty'));
      if (result.variants?.length) state.selectedStream = {
        ...group, variants: result.variants, episodeSource: result.episodeSource,
        title: result.episodeSource?.title || group.title,
      };
      state.episodeStatus = 'ready';
      state.selectedEpisodes = result.episodes;
      state.episodeSelectorOpen = true;
      const first = result.episodes[0];
      state.activeEpisodeId = String(first.id || '');
      const firstAudios = Array.isArray(first?.audios) ? first.audios : [];
      const shouldAutoplay = result.episodes.length === 1 && firstAudios.length <= 1;
      if (shouldAutoplay && firstAudios.length === 1) {
        state.selectedBalancer = firstAudios[0].providerId || '';
        state.selectedVoice = firstAudios[0].voice || firstAudios[0].name || '';
        state.selectedAudioId = firstAudios[0].id || '';
      }
      presentSelectedEpisodes();
      emit();
      if (shouldAutoplay) await playEpisode(state.selectedStream, first, firstAudios[0]?.id ?? null);
    } catch (error) {
      if (state.routeKey !== routeKey || state.selectedId !== group.id) return;
      state.episodeStatus = 'error';
      state.episodeError = error instanceof Error ? error.message : String(error);
      emit();
      ui.showHUD('error', state.episodeError);
    }
  }

  function restoreResults({ stopPlayback = false } = {}) {
    ui.dismissEpisodes?.();
    if (stopPlayback) ui.stopVideo?.();
    resetPageSelection(state);
    emit();
  }

  const actions = Object.freeze({
    retrySearch() { return runSearch(true); },
    // Soft-error retry: re-runs ONE provider against the current query and merges its
    // items in place of the previous attempt's — no full refetch.
    async retryProvider(providerId) {
      const revision = searchRevision;
      if (state.providerStatus[providerId]?.status !== 'error') return;
      state.providerStatus[providerId] = { status: 'loading' };
      emit();
      const result = await searchService.searchProvider(state.context, providerId);
      if (revision !== searchRevision) return;
      if (result.error === 'locked') {
        state.providerStatus[providerId] = { status: 'locked' };
      } else if (result.error) {
        state.providerStatus[providerId] = { status: 'error', error: result.error };
        delete state.errors[providerId];
      } else {
        state.items = [
          ...state.items.filter(item => item.providerId !== providerId),
          ...result.items,
        ];
        state.providerStatus[providerId] = { status: result.items.length ? 'ok' : 'empty' };
      }
      emit();
    },
    toggleTail(groupId) {
      state.expandedTails[groupId] = !state.expandedTails[groupId];
      emit();
    },
    openSource,
    restoreResults() {
      restoreResults();
    },
    closeEpisodeSelector() {
      restoreResults({ stopPlayback: true });
    },
    reorderEpisodes(episodes) {
      if (!Array.isArray(episodes)) return;
      state.selectedEpisodes = episodes;
      presentSelectedEpisodes();
      emit();
    },
    playEpisode(episode, audioId) {
      if (!state.selectedStream) return;
      state.activeEpisodeId = String(episode?.id || '');
      const audios = Array.isArray(episode?.audios) ? episode.audios : [];
      if (audioId) {
        const picked = audios.find(item => item?.id === audioId);
        if (picked) {
          state.selectedBalancer = picked.providerId || state.selectedBalancer;
          state.selectedVoice = picked.voice || picked.name || '';
          state.selectedAudioId = picked.id || '';
        }
        emit();
        void playEpisode(state.selectedStream, episode, audioId);
        return;
      }
      if (audios.length <= 1) {
        const only = audios[0] || null;
        state.selectedBalancer = only?.providerId || '';
        state.selectedVoice = only?.voice || only?.name || '';
        state.selectedAudioId = only?.id || '';
        emit();
        void playEpisode(state.selectedStream, episode, only?.id ?? null);
        return;
      }
      const matched = findMatchingAudio(episode, state.selectedBalancer, state.selectedVoice);
      if (matched) {
        state.selectedAudioId = matched.id || '';
        emit();
        void playEpisode(state.selectedStream, episode, matched.id);
        return;
      }
      state.selectedAudioId = '';
      state.playbackStarted = false;
      emit();
    },
    selectPlaybackBalancer(providerId) {
      const value = typeof providerId === 'object' && providerId ? providerId.id : providerId;
      state.selectedBalancer = String(value || '');
      state.selectedVoice = '';
      state.selectedAudioId = '';
      const episode = activeEpisode();
      const audios = (Array.isArray(episode?.audios) ? episode.audios : [])
        .filter(audio => audio?.providerId === state.selectedBalancer);
      if (audios.length === 1 && state.selectedStream && episode) {
        state.selectedVoice = audios[0].voice || audios[0].name || '';
        state.selectedAudioId = audios[0].id || '';
        emit();
        void playEpisode(state.selectedStream, episode, audios[0].id);
        return;
      }
      emit();
    },
    selectPlaybackAudio(audioId) {
      const value = typeof audioId === 'object' && audioId ? audioId.id : audioId;
      const episode = activeEpisode();
      const audios = Array.isArray(episode?.audios) ? episode.audios : [];
      const picked = audios.find(audio => audio?.id === value);
      if (!picked || !state.selectedStream || !episode) return;
      state.selectedBalancer = picked.providerId || state.selectedBalancer;
      state.selectedVoice = picked.voice || picked.name || '';
      state.selectedAudioId = picked.id || '';
      emit();
      void playEpisode(state.selectedStream, episode, picked.id);
    },
    setProvider(value) {
      const providerId = value || 'all';
      const provider = registry.get(providerId);
      if (provider?.access === 'account' && !state.accounts[providerId]) {
        openAccountProvider(providerId);
        return;
      }
      state.activeProvider = providerId;
      emit();
    },
    setQuality(value) {
      state.activeQuality = value || 'all';
      emit();
    },
    setVoice(value) {
      state.activeVoice = value || 'all';
      emit();
    },
    openAccounts() {
      state.accountsOpen = true;
      state.accountProvider = '';
      resetAccountFlow();
      emit();
      void loadAccounts();
    },
    closeAccounts() {
      state.accountsOpen = false;
      state.accountProvider = '';
      resetAccountFlow();
      emit();
    },
    openAccountProvider(providerId) {
      openAccountProvider(providerId);
    },
    closeAccountProvider() {
      state.accountProvider = '';
      resetAccountFlow();
      emit();
    },
    setAccountField(field, value) {
      if (!Object.hasOwn(state.accountDraft, field)) return;
      state.accountDraft[field] = String(value || '');
      emit();
    },
    startKinoPub() {
      void runAccountAction(async () => {
        const device = await client.startKinoPubDevice();
        device.expiresAt = Date.now() + (device.expiresIn ?? 300) * 1000;
        state.kinoPubDevice = device;
        state.accountStatus = 'ready';
        emit();
        startAutoPoll();
      });
    },
    pollKinoPub() {
      if (!state.kinoPubDevice?.code) return;
      void runAccountAction(async () => {
        const result = await client.pollKinoPubDevice(state.kinoPubDevice.code);
        if (result.account) {
          await finishAccountChange('kinopub', result.account.values);
        }
      });
    },
    startFilmix() {
      void runAccountAction(async () => {
        const device = await client.startFilmixDevice();
        state.filmixDevice = device;
        state.accountStatus = 'ready';
        emit();
      });
    },
    // Filmix exposes no activation-status endpoint: the account is stored when the user
    // confirms they entered the code on the site.
    confirmFilmix() {
      if (!state.filmixDevice?.code) return;
      void runAccountAction(async () => {
        const result = await client.pollFilmixDevice(state.filmixDevice.code);
        if (result.account) {
          await finishAccountChange('filmix', result.account.values);
        }
      });
    },
    loginRezka() {
      const credentials = {
        host: state.accountDraft.host.trim(),
        login: state.accountDraft.login.trim(),
        password: state.accountDraft.password,
      };
      state.accountDraft.password = '';
      void runAccountAction(async () => {
        const result = await client.loginRezka(credentials);
        await finishAccountChange('rezka', result.account?.values);
      });
    },
    disconnectAccount(providerId) {
      void runAccountAction(() => finishAccountChange(providerId));
    },
  });

  return Object.freeze({
    state,
    actions,
    applyRoute,
    loadAccounts,
    setRenderer(callback) { render = typeof callback === 'function' ? callback : () => {}; },
  });
}
