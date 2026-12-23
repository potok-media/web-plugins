import { groupSources } from '../search/grouping.js';
import { partById, sdkMedia } from '../search/mediaParts.js';
import { buildFilters } from './filters.js';
import { loadingGrid, resultList } from './results.js';
import { accountsButton, accountsModal } from './accounts.js';
import {
  Alert,
  Button,
  Dropdown,
  EmptyState,
  HStack,
  Icon,
  InlinePlayer,
  Page,
  ProgressBar,
  Select,
  PotokSDK,
  Text,
  VStack,
  t,
} from './sdk.js';

function providerStatus({ state, registry }) {
  const providers = registry.all.map(source => ({
    ...source,
    state: state.providerStatus[source.id] || { status: 'loading' },
    count: state.items.filter(item => item.providerId === source.id).length,
  }));
  const done = providers.filter(source => source.state.status !== 'loading').length;
  const detailItems = providers.map(source => {
    const status = source.state.status;
    const value = status === 'loading' ? '…'
      : status === 'error' ? t('search.errorShort')
        : status === 'locked' ? t('search.locked')
          : String(source.count);
    return { id: source.id, label: `${source.name} · ${value}` };
  });
  const details = Dropdown()
    .label(t('search.details'))
    .items(detailItems)
    .style('online-source-details');
  return { providers, done, details };
}

function providerStatusSummary({ state, groups, registry }) {
  const { providers, done, details } = providerStatus({ state, registry });
  const complete = state.status === 'ready';
  const progress = providers.length ? done / providers.length : 0;
  const locked = providers.filter(source => source.state.status === 'locked').length;
  const errors = providers.filter(source => source.state.status === 'error').length;
  const children = [
    complete
      ? Icon('circle-check').style('online-search-complete-icon')
      : Text('').style('online-search-spinner'),
    Text(complete
      ? t('search.completeSummary', { total: providers.length, count: groups.length })
      : t('search.checkingSummary', { done, total: providers.length }))
      .style('online-search-summary-text'),
  ];
  if (!complete) {
    children.push(ProgressBar()
      .value(progress)
      .variant('accent')
      .style('online-search-progress'));
  }
  if (locked > 0) {
    children.push(Text(t('search.lockedSummary', { count: locked })).style('online-search-stat'));
  }
  if (errors > 0) {
    children.push(Text(t('search.errorsSummary', { count: errors })).style('online-search-stat online-search-stat-error'));
  }
  children.push(details);

  const summary = HStack()
    .spacing(10)
    .style(`online-search-summary${complete ? ' online-search-summary-complete' : ''}`)
    .children(children);
  if (state.searchWaitRemainingSeconds === null) return summary;
  const remaining = `0:${String(state.searchWaitRemainingSeconds).padStart(2, '0')}`;
  return VStack()
    .spacing(4)
    .style('online-search-summary-stack')
    .children([
      summary,
      Text(t('search.longWait', {
        remaining,
      })).style('online-search-wait-message'),
    ]);
}

function searchError(state) {
  return EmptyState()
    .icon('triangle-alert')
    .title(t('search.failed'))
    .description(state.error || t('search.failedHint'));
}

function tvContent({ state, actions, registry, groups }) {
  const controls = [];
  const header = [state.query];
  if (state.status === 'loading' || state.status === 'ready') {
    const { providers, done, details } = providerStatus({ state, registry });
    if (state.status === 'loading') {
      header.push(`${done}/${providers.length}`);
      if (state.searchWaitRemainingSeconds != null) {
        header.push(t('search.longWait', { remaining: `0:${String(state.searchWaitRemainingSeconds).padStart(2, '0')}` }));
      }
    }
    if (state.episodeStatus === 'loading') header.push(t('episodes.loading'));
    if (state.episodeStatus === 'error') header.push(state.episodeError);
    controls.push(...buildFilters({ groups, state, actions, registry }, true), details.id('online-details'));
  } else if (state.status === 'error') {
    controls.push(Button(t('search.retry')).id('online-retry').onClick(actions.retrySearch));
  }
  controls.push(accountsButton(state, actions).id('online-accounts'));
  const title = header.filter(Boolean).join(' · ');
  const children = title ? [Text(title).lines(1)] : [];
  children.push(HStack().variant('toolbar').spacing(8).children(controls));
  if (state.status === 'idle') {
    children.push(EmptyState().icon('search').title(t('search.noContext')));
  } else if (state.status === 'error') {
    children.push(searchError(state));
  } else {
    const results = resultList({ groups, state, actions, registry, tv: true });
    if (results) children.push(results);
  }
  return VStack().spacing(8).children(children);
}

function pageContent({ state, actions, registry, groups }) {
  // Reference header (see /tmp/online-mock.html): brand + query pill on one row,
  // filter row beneath. No separate "results" heading — the pill carries the query.
  const brand = HStack().spacing(0).style('online-brand').children([
    Text('Potok ').style('online-brand-base'),
    Text('Online').style('online-brand-accent'),
  ]);
  const headerChildren = [brand];
  if (state.status !== 'idle') {
    headerChildren.push(HStack()
      .spacing(8)
      .style('online-query-pill')
      .children([
        Icon('search').style('online-query-pill-icon'),
        Text(state.query).style('online-query-pill-text'),
      ]));
  }
  headerChildren.push(accountsButton(state, actions));
  const children = [HStack()
    .spacing(16)
    .style('online-header')
    .children(headerChildren)];

  if (state.status === 'idle') {
    children.push(EmptyState().icon('search').title(t('search.noContext')));
    return VStack().spacing(16).children(children);
  }
  if (state.status === 'error') {
    children.push(searchError(state)
      .actionLabel(t('search.retry'))
      .onAction(actions.retrySearch));
    return VStack().spacing(16).children(children);
  }
  const toolbarChildren = [providerStatusSummary({ state, groups, registry })];
  if (state.status === 'ready' || groups.length > 0) {
    toolbarChildren.push(HStack()
      .spacing(12)
      .style('online-filters-row')
      .children([buildFilters({ groups, state, actions, registry })]));
  }
  children.push(HStack()
    .spacing(16)
    .style('online-search-toolbar')
    .children(toolbarChildren));
  // Loading without any arrived batch yet: card-shaped skeletons. Provider progress remains
  // visible above the grid throughout the whole request.
  if (state.status === 'loading' && state.items.length === 0) {
    children.push(loadingGrid());
    return VStack().spacing(16).children(children);
  }

  // Per-provider failures are already visible on their chips (tooltip + retry) — no banner.
  if (state.episodeStatus === 'loading') {
    children.push(Alert(t('episodes.loading')).variant('info').icon('loader-circle'));
  } else if (state.episodeStatus === 'error') {
    children.push(Alert(state.episodeError).variant('error').icon('circle-alert'));
  }
  children.push(resultList({ groups, state, actions, registry }));
  return VStack().spacing(16).children(children);
}

function playbackPickerBar({ state, actions }) {
  const episode = state.selectedEpisodes.find(ep => String(ep?.id || '') === state.activeEpisodeId)
    || state.selectedEpisodes[0]
    || null;
  const audios = Array.isArray(episode?.audios) ? episode.audios : [];

  const balancers = [];
  const seenBalancers = new Set();
  for (const audio of audios) {
    const id = audio?.providerId || '';
    if (!id || seenBalancers.has(id)) continue;
    seenBalancers.add(id);
    const label = [audio.provider || id, audio.quality].filter(Boolean).join(' · ');
    balancers.push({ value: id, label });
  }

  const voices = audios
    .filter(audio => !state.selectedBalancer || audio?.providerId === state.selectedBalancer)
    .map((audio, index) => ({
      value: audio.id,
      label: audio.voice || audio.name || t('playback.voiceNumber', { number: index + 1 }),
    }));

  const controls = [
    Button(t('playback.back'))
      .variant('ghost')
      .icon('arrow-left')
      .style('online-playback-back')
      .onClick(actions.closeEpisodeSelector),
    Text(state.playbackStarted
      ? (episode?.title || state.selectedStream?.title || '')
      : t('playback.pickPrompt'))
      .style(`online-playback-prompt${state.playbackStarted ? '' : ' online-playback-prompt-pending'}`),
  ];

  if (balancers.length > 0) {
    controls.push(
      HStack().spacing(8).style('online-playback-control').children([
        Text(t('playback.balancer')).style('online-filter-label'),
        Select('online-playback-balancer')
          .variant('glass')
          .options([{ value: '', label: t('playback.chooseBalancer') }, ...balancers])
          .value(state.selectedBalancer || '')
          .style('online-playback-select')
          .onChange(next => {
            const val = typeof next === 'object' && next ? next.id : next;
            actions.selectPlaybackBalancer(val || '');
          }),
      ]),
    );
  }

  if (state.selectedBalancer && voices.length > 0) {
    controls.push(
      HStack().spacing(8).style('online-playback-control').children([
        Text(t('playback.voice')).style('online-filter-label'),
        Select('online-playback-voice')
          .variant('glass')
          .options([{ value: '', label: t('playback.chooseVoice') }, ...voices])
          .value(state.selectedAudioId || '')
          .style('online-playback-select')
          .onChange(next => {
            const val = typeof next === 'object' && next ? next.id : next;
            if (val) actions.selectPlaybackAudio(val);
          }),
      ]),
    );
  }

  return HStack()
    .spacing(12)
    .style('online-playback-bar')
    .children(controls);
}

export function buildPage({ state, actions, registry }) {
  // The episode panel is the host's job: while a source with episodes is open the plugin renders the
  // playback stage with an inline balancer/voice bar above it, and the host fills the stage rail from
  // the episodes presented by the controller (ui.presentEpisodes).
  if (state.episodeSelectorOpen && state.selectedStream) {
    const stage = InlinePlayer()
      .style('online-playback-workspace')
      .onClose(actions.restoreResults);
    const media = sdkMedia(state.context);
    const selectedPart = partById(media, state.selectedStream.mediaId)
      || partById(media, media?.mediaId);
    const backdrop = selectedPart?.backdropSrc
      || state.selectedStream.backdrop
      || selectedPart?.posterSrc
      || state.selectedStream.poster;
    if (backdrop) stage.backdropSrc(backdrop);
    // While the episode resolves upstream (playVideo not dispatched yet) the host shows a
    // centered loading state in the stage instead of a black screen.
    stage.loading(state.playbackPending === true);
    return VStack()
      .spacing(0)
      .style('online-playback-shell')
      .children([playbackPickerBar({ state, actions }), stage]);
  }
  const props = { state, actions, registry, groups: groupSources(state.items, state.context?.media) };
  const content = PotokSDK.platform?.select({
    androidTv: () => tvContent(props),
    default: () => pageContent(props),
  }) ?? pageContent(props);
  const page = Page().style('online-page').child(
    VStack().spacing(20).style('online-shell').child(content),
  );
  const modal = accountsModal({ state, actions, registry });
  return modal ? VStack().style('online-page-root').children([page, modal]) : page;
}
