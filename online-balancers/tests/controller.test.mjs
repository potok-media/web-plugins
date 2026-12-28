import assert from 'node:assert/strict';
import test from 'node:test';

import { createAppController } from '../plugin/app/controller.js';
import { createPageState } from '../plugin/app/state.js';

test('opening online never auto-selects; successful playback pins its source and card navigation stops playback',async()=>{
  const saved=new Map(),routes=[];
  const storage={getItem:async k=>saved.get(k),setItem:async(k,v)=>saved.set(k,v)};
  const state=createPageState();
  const variant={providerId:'collaps',sourceId:'abc',voice:'Studio',url:'private'};
  const group={id:'media:1',variants:[variant],mediaType:'movie'};
  const controller=createAppController({
    state,storage,searchService:{search:async()=>({items:[],errors:{}})},
    episodeService:{fetchGroupedEpisodes:async()=>({episodes:[{id:'one'}]})},
    playbackService:{play:async()=>({sourceStream:variant})},
    ui:{navigateTo:path=>routes.push(path),stopVideo:()=>routes.push('stop'),showHUD(){}},translate:k=>k,
  });
  const route={query:{q:'Demo'},streamPage:{returnTo:'/media/series/mal%3A1?g=two'}};
  controller.applyRoute(route);
  assert.equal(state.episodeSelectorOpen,false);
  await controller.actions.openSource(group);
  assert.equal(saved.size,1);
  assert.doesNotMatch(JSON.stringify([...saved]),/private/);
  controller.actions.backToCard();
  assert.deepEqual(routes,['stop',route.streamPage.returnTo]);
  assert.equal(state.episodeSelectorOpen,false);
  controller.applyRoute({query:{q:'Other'},streamPage:{returnTo:'//example.invalid'}});
  assert.equal(state.returnTo,'');
  controller.applyRoute(route);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(state.lastSource.sourceId,'abc');
  assert.equal(state.episodeSelectorOpen,false);
});

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((nextResolve, nextReject) => {
    resolve = nextResolve;
    reject = nextReject;
  });
  return { promise, resolve, reject };
}

function createController(overrides = {}) {
  const state = createPageState();
  const hud = [];
  const played = [];
  const presented = [];
  const dismissed = [];
  let stopped = 0;
  let playCalls = [];
  const playbackService = overrides.playbackService || {
    play: async (...args) => { playCalls.push(args); return { streamUrl: 'stream' }; },
  };
  const controller = createAppController({
    state,
    searchService: overrides.searchService || { search: async () => ({ items: [], errors: {} }) },
    episodeService: overrides.episodeService || { fetchGroupedEpisodes: async () => ({ episodes: [] }) },
    playbackService,
    ui: {
      showHUD(level, message) { hud.push({ level, message }); },
      playVideo(value) { played.push(value); },
      stopVideo() { stopped += 1; },
      presentEpisodes(payload) { presented.push(payload); },
      dismissEpisodes() { dismissed.push(true); },
    },
    translate: (key, options) => (options ? `${key}:${JSON.stringify(options)}` : key),
  });
  return {
    controller,
    state,
    hud,
    played,
    presented,
    dismissed: () => dismissed.length,
    stopped: () => stopped,
    playCalls: () => playCalls,
  };
}

test('closing the episode panel before the player mounts cancels pending playback silently', async () => {
  const pending = deferred();
  let cancelled = false;
  const { controller, state, hud } = createController({
    playbackService: {
      play: () => pending.promise,
      cancelPlayback: () => { cancelled = true; },
    },
  });
  state.selectedStream = { variants: [{ providerId: 'kodik' }] };
  controller.actions.playEpisode({ id: '1:1' });
  assert.equal(state.playbackPending, true);
  controller.actions.closeEpisodeSelector();
  pending.reject(new Error('disconnected'));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(cancelled, true);
  assert.equal(state.playbackPending, false);
  assert.equal(hud.some(item => item.level === 'error'), false);
});

test('late search response cannot overwrite a newer route', async () => {
  const first = deferred();
  const second = deferred();
  let call = 0;
  const { controller, state } = createController({
    searchService: { search: () => (++call === 1 ? first.promise : second.promise) },
  });

  controller.applyRoute({ query: { q: 'First' } });
  await Promise.resolve();
  assert.equal(call, 1);
  controller.applyRoute({ query: { q: 'Second' } });
  second.resolve({ items: [{ id: 'second' }], errors: {} });
  await second.promise;
  await new Promise(resolve => setImmediate(resolve));
  first.resolve({ items: [{ id: 'first' }], errors: {} });
  await first.promise;
  await new Promise(resolve => setImmediate(resolve));

  assert.equal(state.context.title, 'Second');
  assert.deepEqual(state.items, [{ id: 'second' }]);
});

test('closing the selector dismisses the host episode panel and closes the plugin playback workspace', () => {
  const { controller, state, stopped, dismissed } = createController();
  state.selectedId = 'arm:entry-1';
  state.selectedStream = { id: 'arm:entry-1' };
  state.selectedEpisodes = [{ id: 'episode-1' }];
  state.activeEpisodeId = 'episode-1';
  state.episodeSelectorOpen = true;
  state.episodeStatus = 'ready';

  controller.actions.closeEpisodeSelector();

  assert.equal(dismissed(), 1);
  assert.equal(stopped(), 1);
  assert.equal(state.selectedId, '');
  assert.equal(state.selectedStream, null);
  assert.deepEqual(state.selectedEpisodes, []);
  assert.equal(state.activeEpisodeId, '');
  assert.equal(state.episodeSelectorOpen, false);
  assert.equal(state.episodeStatus, 'idle');
});

test('host inline-player close restores results without stopping playback a second time', () => {
  const { controller, state, stopped, dismissed } = createController();
  state.query = 'Anime';
  state.items = [{ id: 'result-1' }];
  state.activeProvider = 'kodik';
  state.activeQuality = '1080p';
  state.activeVoice = 'Studio';
  state.selectedId = 'group-1';
  state.selectedStream = { id: 'group-1' };
  state.selectedEpisodes = [{ id: 'episode-1' }];
  state.activeEpisodeId = 'episode-1';
  state.episodeSelectorOpen = true;
  state.episodeStatus = 'ready';
  state.playbackPending = true;

  controller.actions.restoreResults();

  assert.equal(stopped(), 0);
  assert.equal(dismissed(), 1);
  assert.equal(state.query, 'Anime');
  assert.deepEqual(state.items, [{ id: 'result-1' }]);
  assert.equal(state.activeProvider, 'kodik');
  assert.equal(state.activeQuality, '1080p');
  assert.equal(state.activeVoice, 'Studio');
  assert.equal(state.selectedStream, null);
  assert.equal(state.episodeSelectorOpen, false);
  assert.equal(state.playbackPending, false);
});

test('episode order remains page state and playback errors are surfaced', async () => {
  const group = { id: 'group', mediaType: 'tv', variants: [{ providerId: 'a', sourceId: '1' }] };
  const episodes = [{ id: '1', season: 1, episode: 1 }, { id: '2', season: 1, episode: 2 }];
  const { controller, state, hud } = createController({
    episodeService: { fetchGroupedEpisodes: async () => ({ episodes }) },
    playbackService: { play: async () => { throw new Error('playback failed'); } },
  });
  controller.applyRoute({ query: { q: 'Anime' } });
  await controller.actions.openSource(group);
  controller.actions.reorderEpisodes([...episodes].reverse());
  controller.actions.playEpisode(episodes[0]);
  await new Promise(resolve => setImmediate(resolve));

  assert.deepEqual(state.selectedEpisodes.map(item => item.id), ['2', '1']);
  assert.equal(state.activeEpisodeId, '1');
  assert.equal(hud.at(-1).message, 'playback failed');
});

test('late episode results cannot reopen a panel after route navigation', async () => {
  const pending = deferred();
  const group = { id: 'group', mediaType: 'tv', variants: [{ providerId: 'a', sourceId: '1' }] };
  const { controller, state } = createController({
    episodeService: { fetchGroupedEpisodes: () => pending.promise },
  });
  controller.applyRoute({ query: { q: 'First' } });
  const opening = controller.actions.openSource(group);
  controller.applyRoute({ query: { q: 'Second' } });
  pending.resolve({ episodes: [{ id: '1', season: 1, episode: 1 }] });
  await opening;

  assert.equal(state.context.title, 'Second');
  assert.equal(state.episodeSelectorOpen, false);
  assert.deepEqual(state.selectedEpisodes, []);
});

test('opening a source presents episodes to the host panel and play routes back through the callback', async () => {
  const group = {
    id: 'group',
    title: 'Demo',
    mediaType: 'tv',
    voices: ['Studio'],
    qualities: ['1080'],
    year: 2024,
    variants: [{ providerId: 'a', sourceId: '1' }],
  };
  const episodes = [{ id: '1', season: 1, episode: 1 }, { id: '2', season: 1, episode: 2 }];
  const { controller, state, presented, playCalls } = createController({
    episodeService: { fetchGroupedEpisodes: async () => ({ episodes }) },
  });
  controller.applyRoute({ query: { q: 'Anime' } });
  await controller.actions.openSource(group);

  // Episodes go to the host as data — the plugin does not draw the panel itself.
  assert.equal(presented.length, 1);
  assert.equal(presented[0].title, 'Demo');
  assert.equal(presented[0].canReorder, true);
  assert.equal(presented[0].closePlaybackOnDismiss, true);
  assert.deepEqual(presented[0].episodes, episodes);
  assert.match(presented[0].subtitle, /1080/);

  // Host panel click — the host invokes the registered onPlay callback back in the plugin.
  presented[0].onPlay(episodes[1], 'audio-2');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(state.activeEpisodeId, '2');
  assert.equal(playCalls().length, 1);
  assert.equal(playCalls()[0][1], episodes[1]);
  assert.equal(playCalls()[0][4], '2');
});

test('reorder re-presents episodes to the host panel', async () => {
  const group = { id: 'group', mediaType: 'tv', variants: [{ providerId: 'a', sourceId: '1' }] };
  const episodes = [{ id: '1', season: 1, episode: 1 }, { id: '2', season: 1, episode: 2 }];
  const { controller, presented } = createController({
    episodeService: { fetchGroupedEpisodes: async () => ({ episodes }) },
  });
  controller.applyRoute({ query: { q: 'Anime' } });
  await controller.actions.openSource(group);
  assert.equal(presented.length, 1);

  presented[0].onReorder([...episodes].reverse());
  assert.equal(presented.length, 2);
  assert.deepEqual(presented[1].episodes.map(item => item.id), ['2', '1']);
});

test('a single playable item with one audio autoplays without presenting a fake episode selector', async () => {
  const group = {
    id: 'movie',
    title: 'Heart of the Beast',
    mediaType: 'movie',
    variants: [{ providerId: 'a', sourceId: '1' }],
  };
  const episodes = [{
    id: 'movie:1',
    season: 1,
    episode: 1,
    audios: [{ id: 'voice-1', providerId: 'a', voice: 'Dub' }],
  }];
  const { controller, presented, dismissed, playCalls } = createController({
    episodeService: { fetchGroupedEpisodes: async () => ({ episodes }) },
  });

  controller.applyRoute({ query: { q: 'Heart of the Beast', type: 'movie' } });
  await controller.actions.openSource(group);

  assert.equal(presented.length, 0);
  assert.ok(dismissed() > 0);
  assert.equal(playCalls().length, 1);
  assert.equal(playCalls()[0][1].season, null);
  assert.equal(playCalls()[0][1].episode, null);
});

test('a source with multiple voices starts playback with the first balancer immediately', async () => {
  const group = {
    id: 'movie',
    title: 'Heart of the Beast',
    mediaType: 'movie',
    variants: [{ providerId: 'aladin', sourceId: '1' }, { providerId: 'hdvb', sourceId: '2' }],
  };
  const episodes = [{
    id: 'movie:1',
    season: 1,
    episode: 1,
    audios: [
      { id: 'aladin:1', providerId: 'aladin', provider: 'Aladin', voice: 'Дублированный' },
      { id: 'aladin:2', providerId: 'aladin', provider: 'Aladin', voice: 'LostFilm' },
      { id: 'hdvb:1', providerId: 'hdvb', provider: 'HDVB', voice: 'Amedia' },
    ],
  }];
  const pendingCalls = [];
  const playCalls = [];
  const { controller, state } = createController({
    episodeService: { fetchGroupedEpisodes: async () => ({ episodes }) },
    playbackService: {
      play: async (...args) => { playCalls.push(args); return { streamUrl: 'stream' }; },
      openPending: (...args) => { pendingCalls.push(args); return { streamUrl: '' }; },
      clearRememberedSelection() {},
    },
  });

  controller.applyRoute({ query: { q: 'Heart of the Beast', type: 'movie' } });
  await controller.actions.openSource(group);

  assert.equal(state.episodeSelectorOpen, true);
  assert.equal(pendingCalls.length, 0);
  assert.equal(playCalls.length, 1);
  assert.equal(playCalls[0][1].selectedAudioId, 'aladin:1');
});

test('opening a streamed card uses the already identified group without another lookup', async () => {
  const rawGroup = {
    id: 'group:tv:2021:mugen',
    title: 'Kimetsu no Yaiba: Mugen Ressha Hen',
    mediaType: 'tv',
    variants: [{ id: 'kinopub:76093', providerId: 'kinopub', sourceId: '76093' }],
  };
  rawGroup.mediaId = 'mugen-tv';
  let receivedGroup = null;
  const { controller, state } = createController({
    searchService: {
      search: async () => ({ items: [], errors: {} }),
    },
    episodeService: {
      fetchGroupedEpisodes: async (group) => {
        receivedGroup = group;
        return { episodes: [{ id: '1', season: 1, episode: 1 }] };
      },
    },
  });
  state.context = { title: 'Истребитель демонов', type: 'tv', workId: 'demon-slayer' };

  await controller.actions.openSource(rawGroup);

  assert.equal(receivedGroup, rawGroup);
  assert.equal(state.selectedStream, rawGroup);
});
