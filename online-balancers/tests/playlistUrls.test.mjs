import assert from 'node:assert/strict';
import test from 'node:test';

import { mergeEpisodeVariants } from '../plugin/episodes/mergeVariants.js';
import { createPlaybackService } from '../plugin/playback/playbackController.js';
import { createSessionStore } from '../plugin/playback/sessionStore.js';

const pseudoUrl = 'online-balancers://kodik/serial-4898';

const currentItem = (payload) => payload.playlist[payload.playlistIndex];

const kodikStream = {
  id: 'kodik:serial-4898',
  title: 'Serial',
  provider: 'Kodik',
  providerId: 'kodik',
  sourceId: 'serial-4898',
  query: { type: 'tv', title: 'Serial', year: 2020 },
  quality: '720p',
  url: pseudoUrl,
  streamUrl: pseudoUrl,
};

test('a host-forwarded episode carrying the owning PLUGIN id in providerId resolves via the stream slug', async () => {
  let seenProvider = null;
  const client = {
    async resolvePlayback(selection) {
      seenProvider = selection.provider;
      return { streamUrl: 'https://cdn.test/s1e1.m3u8', streamType: 'm3u8' };
    },
  };
  const episodeService = { fetchEpisodes: async () => ({ episodes: [] }) };
  const service = createPlaybackService({
    client,
    episodeService,
    sessionStore: createSessionStore(),
    pluginId: 'potok-online-balancers',
    translate: key => key,
    playVideo: () => {},
  });

  // The web host addresses the sandbox with the plugin id and historically echoed it back in
  // episode.providerId — the plugin must NOT treat its own id as a balancer slug.
  await service.resolvePlayback(
    kodikStream,
    { id: '1:1', season: 1, episode: 1, providerId: 'potok-online-balancers', voice: 'Dub A' },
    { type: 'tv', title: 'Serial', tmdbId: 1 },
    [],
    '1:1',
  );

  assert.equal(seenProvider, 'kodik');
});

test('merged episodes never inherit the stream pseudo-url as a playable link', () => {
  const result = {
    episodes: [{
      id: 'ep-1',
      number: 1,
      season: 1,
      title: 'Episode 1',
      url: '',
      audios: [],
    }],
  };
  const merged = mergeEpisodeVariants([{ stream: kodikStream, result }]);

  assert.equal(merged.length, 1);
  assert.equal(merged[0].url, '');
  assert.equal(merged[0].audios[0].url, '');
});

test('playback payload resolves playlist episodes that only carry a pseudo streamUrl', async () => {
  const streamHeaders = { Referer: 'https://kodik.cc/', 'X-Token': 'abc' };
  const client = {
    async resolvePlayback(selection) {
      return {
        streamUrl: `https://cdn.test/s${selection.season}e${selection.episode}.m3u8`,
        streamType: 'm3u8',
        headers: streamHeaders,
      };
    },
  };
  const episodeService = { fetchEpisodes: async () => ({ episodes: [] }) };
  const service = createPlaybackService({
    client,
    episodeService,
    sessionStore: createSessionStore(),
    pluginId: 'online-balancers',
    translate: key => key,
    playVideo: () => {},
  });

  const episode = {
    id: '1:1',
    season: 1,
    episode: 1,
    providerId: 'kodik',
    sourceId: 'serial-4898',
    query: kodikStream.query,
  };
  const episodes = [
    episode,
    { id: '1:2', season: 1, episode: 2, providerId: 'kodik', sourceId: 'serial-4898', query: kodikStream.query, url: pseudoUrl, streamUrl: pseudoUrl },
    { id: '1:3', season: 1, episode: 3, providerId: 'kodik', sourceId: 'serial-4898', query: kodikStream.query, streamUrl: 'https://cdn.test/direct.m3u8' },
  ];

  const payload = await service.resolvePlayback(
    kodikStream,
    episode,
    { type: 'tv', title: 'Serial', tmdbId: 1 },
    episodes,
    '1:1',
  );

  // The primary streamUrl is used verbatim — the backend bakes the voice into the URL and
  // no `?audio=N` selector is appended.
  assert.equal(currentItem(payload).streamUrl, 'https://cdn.test/s1e1.m3u8');
  assert.deepEqual(currentItem(payload).headers, streamHeaders);
  assert.equal(payload.playlist.length, 3);
  // Blocking "everything ready" contract: the anchor item carries the primary URL, the
  // pseudo-URL episode is resolved inside the window, real URLs are untouched.
  assert.equal(payload.playlist[0].streamUrl, 'https://cdn.test/s1e1.m3u8');
  assert.equal(payload.playlist[1].streamUrl, 'https://cdn.test/s1e2.m3u8');
  assert.equal(payload.playlist[2].streamUrl, 'https://cdn.test/direct.m3u8');
  assert.deepEqual(payload.sourceStream.query, kodikStream.query);

  // A repeat navigation is served from the window cache — same stream, no extra work.
  const replay = await service.resolvePlayback(
    kodikStream,
    episodes[1],
    { type: 'tv', title: 'Serial', tmdbId: 1 },
    episodes,
    '1:2',
  );
  assert.equal(currentItem(replay).streamUrl, 'https://cdn.test/s1e2.m3u8');
  assert.deepEqual(currentItem(replay).headers, streamHeaders);
});

for (const mode of ['separate sources', 'shared player', 'separate players', 'player-only voices']) {
  test(`selected dub owns the URL and voice on both sides of the playlist anchor: ${mode}`, async () => {
    const episodes = [1, 2, 3].map(episode => ({
      id: `1:${episode}`, season: 1, episode,
      audios: mode === 'player-only voices' ? [] : ['A', 'B'].map(voice => ({
        id: `${episode}-${voice}`, voice, providerId: 'kodik',
        sourceId: mode === 'shared player' ? 'shared' : voice,
        query: kodikStream.query,
      })),
    }));
    const service = createPlaybackService({
      sessionStore: createSessionStore(), translate: key => key, switchCurrentItemSource() {},
      client: {
        async resolvePlayback({ sourceId, episode }) {
          const names = sourceId === 'shared' || mode === 'player-only voices' ? ['A', 'B'] : [sourceId];
          const voices = names.map(name => ({
            id: name, name, qualities: [{ id: '720p', streamUrl: `https://cdn.test/${episode}-${name}` }],
          }));
          return {
            player: sourceId, voice: names[0], streamUrl: voices[0].qualities[0].streamUrl,
            players: mode === 'separate sources' ? [] : [{ id: sourceId, voices }],
          };
        },
      },
    });
    const selected = mode === 'separate sources'
      ? { ...episodes[1], selectedAudioId: '2-B' }
      : { ...episodes[1], voice: 'B' };
    const payload = await service.resolvePlayback(kodikStream, selected, {}, episodes, selected.id);
    assert.deepEqual(payload.playlist.map(row => [row.voice, row.streamUrl]), [
      ['B', 'https://cdn.test/1-B'],
      ['B', 'https://cdn.test/2-B'],
      ['B', 'https://cdn.test/3-B'],
    ]);
  });
}

test('a multi-voice response is resolved once and exposes local voice and quality controls', async () => {
  let playbackCalls = 0;
  const switches = [];
  const client = {
    async resolvePlayback(selection) {
      playbackCalls += 1;
      assert.equal('voice' in selection, false);
      return {
        streamUrl: 'https://cdn.test/dub-b-1080.m3u8',
        streamType: 'm3u8',
        player: 'kodik',
        voice: 'Dub B',
        quality: '1080p',
        players: [{
          id: 'kodik',
          name: 'Kodik',
          voices: [{
            id: 'dub-a',
            name: 'Dub A',
            qualities: [
              { id: '720p', name: '720p', streamUrl: 'https://cdn.test/dub-a-720.m3u8', streamType: 'm3u8' },
            ],
          }, {
            id: 'dub-b',
            name: 'Dub B',
            qualities: [
              { id: '1080p', name: '1080p', streamUrl: 'https://cdn.test/dub-b-1080.m3u8', streamType: 'm3u8' },
              { id: '720p', name: '720p', streamUrl: 'https://cdn.test/dub-b-720.m3u8', streamType: 'm3u8' },
            ],
          }],
        }],
      };
    },
  };
  const episodeService = { fetchEpisodes: async () => ({ episodes: [] }) };
  const service = createPlaybackService({
    client,
    episodeService,
    sessionStore: createSessionStore(),
    pluginId: 'online-balancers',
    translate: key => key,
    playVideo: () => {},
    switchCurrentItemSource: update => switches.push(update),
  });

  const episode = {
    id: '1:1',
    season: 1,
    episode: 1,
    providerId: 'kodik',
    sourceId: 'serial-4898',
    query: kodikStream.query,
    selectedAudioId: 'kodik:1:1:1',
    audios: [
      { id: 'kodik:1:1:0', voice: 'Dub A', name: 'Dub A' },
      { id: 'kodik:1:1:1', voice: 'Dub B', name: 'Dub B' },
    ],
  };

  const payload = await service.resolvePlayback(
    kodikStream,
    episode,
    { type: 'tv', title: 'Serial', tmdbId: 1 },
    [episode],
    '1:1',
  );

  assert.equal(playbackCalls, 1);
  assert.equal(currentItem(payload).streamUrl, 'https://cdn.test/dub-b-1080.m3u8');
  assert.deepEqual(currentItem(payload).audios, [{
    id: 'dub-a',
    name: 'Dub A',
    voice: 'Dub A',
    url: 'https://cdn.test/dub-a-720.m3u8',
    quality: '720p',
    variants: [
      { url: 'https://cdn.test/dub-a-720.m3u8', quality: '720p' },
    ],
  }, {
    id: 'dub-b',
    name: 'Dub B',
    voice: 'Dub B',
    url: 'https://cdn.test/dub-b-1080.m3u8',
    quality: '1080p',
    variants: [
      { url: 'https://cdn.test/dub-b-1080.m3u8', quality: '1080p' },
      { url: 'https://cdn.test/dub-b-720.m3u8', quality: '720p' },
    ],
  }]);
  assert.deepEqual(currentItem(payload).variants, [
    { url: 'https://cdn.test/dub-b-1080.m3u8', quality: '1080p' },
    { url: 'https://cdn.test/dub-b-720.m3u8', quality: '720p' },
  ]);
  const sourceSetting = currentItem(payload).settings.find(setting => setting.id === 'online-source');
  assert.equal(sourceSetting.selectedId, 'kodik');
  assert.deepEqual(sourceSetting.options, [
    { id: 'kodik', label: 'Kodik', disabled: true },
  ]);
  sourceSetting.onChange('kodik', {
    playlistIndex: 0,
    episodeId: '1:1',
    positionSec: 42.5,
    quality: '1080p',
  });
  assert.equal(switches.length, 0);
  assert.equal(
    currentItem(payload).settings.some(setting => setting.id === 'online-voice'),
    false,
  );
});

test('a host-forwarded episode without audio ids keeps its voice via name matching', async () => {
  let playbackCalls = 0;
  const client = {
    async resolvePlayback(selection) {
      playbackCalls += 1;
      return { streamUrl: `https://cdn.test/s${selection.season}e${selection.episode}.m3u8`, streamType: 'm3u8' };
    },
  };
  const episodeService = { fetchEpisodes: async () => ({ episodes: [] }) };
  const service = createPlaybackService({
    client,
    episodeService,
    sessionStore: createSessionStore(),
    pluginId: 'online-balancers',
    translate: key => key,
    playVideo: () => {},
  });

  // Shape the host sends back through STREAM_SOURCE_GET_PLAYBACK_INFO: audio ids and
  // selectedAudioId are stripped, only names and the item voice survive.
  const episode = {
    id: '1:1',
    season: 1,
    episode: 1,
    providerId: 'kodik',
    sourceId: 'serial-4898',
    query: kodikStream.query,
    voice: 'Dub B',
    audios: [
      { name: 'Dub A', url: '' },
      { name: 'Dub B', url: '' },
    ],
  };

  const payload = await service.resolvePlayback(
    kodikStream,
    episode,
    { type: 'tv', title: 'Serial', tmdbId: 1 },
    [episode],
    '1:1',
  );

  // Both candidates are filled upfront (the payload leaves complete), but because the host
  // stripped their semantic voice ids they describe the same upstream request and are resolved
  // once. The voice is still matched by NAME and every menu entry receives that ready URL.
  assert.equal(playbackCalls, 1);
  assert.equal(payload.voice, 'Dub B');
  assert.equal(currentItem(payload).streamUrl, 'https://cdn.test/s1e1.m3u8');
  assert.deepEqual(currentItem(payload).audios.map(audio => audio.label), ['Dub A', 'Dub B']);
  assert.deepEqual(currentItem(payload).audios.map(audio => audio.name), ['Dub A', 'Dub B']);
  assert.deepEqual(currentItem(payload).audios.map(audio => audio.voice), [null, null]);
  assert.ok(currentItem(payload).audios.every(audio => audio.url === 'https://cdn.test/s1e1.m3u8'));
});


test('resolution cache serves repeat episode switches without extra API calls', async () => {
  let playbackCalls = 0;
  const client = {
    async resolvePlayback(selection) {
      playbackCalls += 1;
      return { streamUrl: `https://cdn.test/s${selection.season}e${selection.episode}.m3u8`, streamType: 'm3u8' };
    },
  };
  const episodeService = { fetchEpisodes: async () => ({ episodes: [] }) };
  const sessionStore = createSessionStore();
  const service = createPlaybackService({
    client,
    episodeService,
    sessionStore,
    pluginId: 'online-balancers',
    translate: key => key,
    playVideo: () => {},
  });

  const stream = kodikStream;
  const episode = { id: '1:1', season: 1, episode: 1, providerId: 'kodik', sourceId: 'serial-4898', query: stream.query };

  await service.resolvePlayback(stream, episode, { type: 'tv', title: 'Serial' });
  await service.resolvePlayback(stream, episode, { type: 'tv', title: 'Serial' });
  assert.equal(playbackCalls, 1);

  // A UI voice hint does not split the backend resolution cache.
  await service.resolvePlayback(stream, { ...episode, voice: 'SHIZA' }, { type: 'tv', title: 'Serial' });
  assert.equal(playbackCalls, 1);
  await service.resolvePlayback(stream, { ...episode, voice: 'SHIZA' }, { type: 'tv', title: 'Serial' });
  assert.equal(playbackCalls, 1);

  // A different source is a different stream and must resolve again.
  await service.resolvePlayback(stream, { ...episode, sourceId: 'serial-9999' }, { type: 'tv', title: 'Serial' });
  assert.equal(playbackCalls, 2);
});

test('legacy voice hints affect local ordering but are never sent to playback API', async () => {
  const calls = [];
  const client = {
    async resolvePlayback(selection) {
      calls.push(selection);
      return { streamUrl: `https://cdn.test/s${selection.season}e${selection.episode}.m3u8`, streamType: 'm3u8' };
    },
  };
  const episodeService = { fetchEpisodes: async () => ({ episodes: [] }) };
  const service = createPlaybackService({
    client,
    episodeService,
    sessionStore: createSessionStore(),
    pluginId: 'online-balancers',
    translate: key => key,
    playVideo: () => {},
  });

  const episode = {
    id: '1:1',
    season: 1,
    episode: 1,
    providerId: 'kodik',
    sourceId: 'serial-4898',
    query: kodikStream.query,
    selectedAudioId: 'kodik:1:1:0',
    // The host sends the voice the user wants to switch to — case-insensitive match.
    voice: 'анилибрия',
    audios: [
      { id: 'kodik:1:1:0', voice: 'Кодик', name: 'Кодик' },
      { id: 'kodik:1:1:1', voice: 'Анилибрия', name: 'Анилибрия' },
      { id: 'kodik:1:1:2', voice: 'SHIZA', name: 'SHIZA' },
    ],
  };

  const payload = await service.resolvePlayback(
    kodikStream,
    episode,
    { type: 'tv', title: 'Serial', tmdbId: 1 },
    [episode],
    '1:1',
  );

  assert.equal(calls.length, 1);
  assert.equal('voice' in calls[0], false);
  assert.equal(payload.voice, 'Анилибрия');
  // The streamUrl is the resolved URL verbatim — the matched candidate is resolved through
  // its own provider (calls[0]), not selected via a `?audio=N` suffix.
  assert.equal(currentItem(payload).streamUrl, 'https://cdn.test/s1e1.m3u8');
  assert.deepEqual(currentItem(payload).audios.map(audio => audio.name), ['Кодик', 'Анилибрия', 'SHIZA']);
  assert.ok(currentItem(payload).audios.every(audio => audio.url === 'https://cdn.test/s1e1.m3u8'));
});

test('a requested voice that matches no candidate rejects without any upstream resolution', async () => {
  const calls = [];
  const client = {
    async resolvePlayback(selection) {
      calls.push(selection);
      return { streamUrl: 'https://cdn.test/s1e1.m3u8', streamType: 'm3u8' };
    },
  };
  const episodeService = { fetchEpisodes: async () => ({ episodes: [] }) };
  const service = createPlaybackService({
    client,
    episodeService,
    sessionStore: createSessionStore(),
    pluginId: 'online-balancers',
    translate: (key, values) => (values?.voice ? `${key}:${values.voice}` : key),
    playVideo: () => {},
  });

  const episode = {
    id: '1:1',
    season: 1,
    episode: 1,
    providerId: 'kodik',
    sourceId: 'serial-4898',
    query: kodikStream.query,
    selectedAudioId: 'kodik:1:1:0',
    voice: 'Несуществующая озвучка',
    audios: [
      { id: 'kodik:1:1:0', voice: 'Кодик', name: 'Кодик' },
      { id: 'kodik:1:1:1', voice: 'Анилибрия', name: 'Анилибрия' },
    ],
  };

  await assert.rejects(
    service.resolvePlayback(kodikStream, episode, { type: 'tv', title: 'Serial', tmdbId: 1 }, [episode], '1:1'),
    /voiceNotFound:Несуществующая озвучка/,
  );
  assert.equal(calls.length, 0);
});

test('no requested voice keeps the stored selection semantics unchanged', async () => {
  const calls = [];
  const client = {
    async resolvePlayback(selection) {
      calls.push(selection);
      return { streamUrl: `https://cdn.test/s${selection.season}e${selection.episode}.m3u8`, streamType: 'm3u8' };
    },
  };
  const episodeService = { fetchEpisodes: async () => ({ episodes: [] }) };
  const service = createPlaybackService({
    client,
    episodeService,
    sessionStore: createSessionStore(),
    pluginId: 'online-balancers',
    translate: key => key,
    playVideo: () => {},
  });
  const audios = [
    { id: 'kodik:1:1:0', voice: 'Кодик', name: 'Кодик' },
    { id: 'kodik:1:1:1', voice: 'Анилибрия', name: 'Анилибрия' },
  ];

  // selectedAudioId still wins when no voice is requested.
  const bySelection = await service.resolvePlayback(
    kodikStream,
    { id: '1:1', season: 1, episode: 1, providerId: 'kodik', sourceId: 'serial-4898', query: kodikStream.query, selectedAudioId: 'kodik:1:1:1', audios },
    { type: 'tv', title: 'Serial', tmdbId: 1 },
    [],
  );
  assert.equal(currentItem(bySelection).streamUrl, 'https://cdn.test/s1e1.m3u8');

  // Without any hint the first candidate is resolved.
  const byDefault = await service.resolvePlayback(
    kodikStream,
    { id: '1:2', season: 1, episode: 2, providerId: 'kodik', sourceId: 'serial-4898', query: kodikStream.query, audios },
    { type: 'tv', title: 'Serial', tmdbId: 1 },
    [],
  );
  assert.equal(currentItem(byDefault).streamUrl, 'https://cdn.test/s1e2.m3u8');
  // Each episode is resolved once; candidate UI labels never multiply backend work.
  assert.equal(calls.length, 2);
});

test('a repeat voice switch for the same episode is served from the resolution cache', async () => {
  const calls = [];
  const client = {
    async resolvePlayback(selection) {
      calls.push(selection);
      return { streamUrl: `https://cdn.test/s${selection.season}e${selection.episode}.m3u8`, streamType: 'm3u8', voice: selection.voice };
    },
  };
  const episodeService = { fetchEpisodes: async () => ({ episodes: [] }) };
  const service = createPlaybackService({
    client,
    episodeService,
    sessionStore: createSessionStore(),
    pluginId: 'online-balancers',
    translate: key => key,
    playVideo: () => {},
  });

  const episode = {
    id: '1:1',
    season: 1,
    episode: 1,
    providerId: 'kodik',
    sourceId: 'serial-4898',
    query: kodikStream.query,
    voice: 'Анилибрия',
    audios: [
      { id: 'kodik:1:1:0', voice: 'Кодик', name: 'Кодик' },
      { id: 'kodik:1:1:1', voice: 'Анилибрия', name: 'Анилибрия' },
    ],
  };

  const first = await service.resolvePlayback(kodikStream, episode, { type: 'tv', title: 'Serial', tmdbId: 1 }, [episode], '1:1');
  const second = await service.resolvePlayback(kodikStream, episode, { type: 'tv', title: 'Serial', tmdbId: 1 }, [episode], '1:1');

  // One complete response is cached; the repeat playback performs no work.
  assert.equal(calls.length, 1);
  assert.equal(currentItem(second).streamUrl, currentItem(first).streamUrl);
  assert.equal(second.voice, 'Анилибрия');
});

test('a cross-provider merged episode preserves per-candidate identity and re-resolves via the candidate provider', async () => {
  const calls = [];
  const client = {
    async resolvePlayback(selection) {
      calls.push(selection);
      return {
        streamUrl: `https://cdn.test/${selection.provider}-s${selection.season}e${selection.episode}.m3u8`,
        streamType: 'm3u8',
      };
    },
  };
  const episodeService = { fetchEpisodes: async () => ({ episodes: [] }) };
  const service = createPlaybackService({
    client,
    episodeService,
    sessionStore: createSessionStore(),
    pluginId: 'online-balancers',
    translate: key => key,
    playVideo: () => {},
  });

  const anilibertyStream = {
    id: 'aniliberty:42',
    title: 'Serial',
    provider: 'AniLiberty',
    providerId: 'aniliberty',
    sourceId: '42',
    query: kodikStream.query,
    quality: '1080p',
    url: 'online-balancers://aniliberty/42',
    streamUrl: 'online-balancers://aniliberty/42',
  };
  const episodeBase = { season: 1, number: 1, episode: 1, title: 'Episode 1', url: '' };
  const merged = mergeEpisodeVariants([
    { stream: kodikStream, result: { episodes: [{ ...episodeBase, id: 'k1', audios: [{ id: 'a', name: 'AniDUB' }] }] } },
    { stream: anilibertyStream, result: { episodes: [{ ...episodeBase, id: 'al1', audios: [{ id: 'b', name: 'AniLiberty' }] }] } },
  ]);

  assert.equal(merged.length, 1);
  const episode = merged[0];
  assert.equal(episode.audios.length, 2);

  // The user switches to voice B — the AniLiberty candidate. That candidate keeps its own
  // provider identity from the merge, so the upstream resolution must go through AniLiberty,
  // not through the primary Kodik stream.
  const payload = await service.resolvePlayback(
    kodikStream,
    { ...episode, voice: 'aniliberty' },
    { type: 'tv', title: 'Serial', tmdbId: 1 },
    [episode],
    episode.id,
  );

  assert.equal(calls[0].provider, 'aniliberty');
  assert.equal(calls[0].sourceId, '42');
  assert.equal(currentItem(payload).streamUrl, 'https://cdn.test/aniliberty-s1e1.m3u8');
  assert.equal(payload.voice, 'AniLiberty');
  // Top-level audios carry the FULL "Voice · Quality · Provider" label as the canonical name
  // (plus each candidate's OWN provider identity) and READY urls — both candidates were
  // resolved upfront, so the player switches voices locally.
  assert.deepEqual(
    currentItem(payload).audios.map(audio => ({ name: audio.name, voice: audio.voice, providerId: audio.providerId, sourceId: audio.sourceId, url: audio.url })),
    [
      { name: 'AniDUB · 720p · Kodik', voice: 'AniDUB', providerId: 'kodik', sourceId: 'serial-4898', url: 'https://cdn.test/kodik-s1e1.m3u8' },
      { name: 'AniLiberty · 1080p · AniLiberty', voice: 'AniLiberty', providerId: 'aniliberty', sourceId: '42', url: 'https://cdn.test/aniliberty-s1e1.m3u8' },
    ],
  );
  // Playlist items carry the same per-candidate identity with ready urls.
  assert.deepEqual(
    payload.playlist[0].audios.map(audio => ({ name: audio.name, providerId: audio.providerId, sourceId: audio.sourceId, url: audio.url })),
    [
      { name: 'AniDUB · 720p · Kodik', providerId: 'kodik', sourceId: 'serial-4898', url: 'https://cdn.test/kodik-s1e1.m3u8' },
      { name: 'AniLiberty · 1080p · AniLiberty', providerId: 'aniliberty', sourceId: '42', url: 'https://cdn.test/aniliberty-s1e1.m3u8' },
    ],
  );
});


test('playlist resolution is a sliding window: 3 before the selected episode, 5 after', async () => {
  const calls = [];
  const client = {
    async resolvePlayback(selection) {
      calls.push(selection);
      return { streamUrl: `https://cdn.test/s${selection.season}e${selection.episode}.m3u8`, streamType: 'm3u8' };
    },
  };
  const episodeService = { fetchEpisodes: async () => ({ episodes: [] }) };
  const service = createPlaybackService({
    client,
    episodeService,
    sessionStore: createSessionStore(),
    pluginId: 'online-balancers',
    translate: key => key,
    playVideo: () => {},
  });

  const episodes = Array.from({ length: 10 }, (_, i) => ({
    id: `1:${i + 1}`,
    season: 1,
    episode: i + 1,
    providerId: 'kodik',
    sourceId: 'serial-4898',
    query: kodikStream.query,
    url: pseudoUrl,
  }));
  const selected = episodes[4];

  const payload = await service.resolvePlayback(
    kodikStream,
    selected,
    { type: 'tv', title: 'Serial', tmdbId: 1 },
    episodes,
    selected.id,
  );

  // Blocking "everything ready" contract: the payload returns with the window resolved.
  assert.equal(payload.playlist.length, 10);
  // Episode 1 (index 0) is OUTSIDE the window — it keeps the pseudo handle for click-time
  // resolve; everything inside the window (including the anchor item) has a ready streamUrl.
  assert.equal(payload.playlist[0].streamUrl, pseudoUrl);
  assert.equal(payload.playlist[4].streamUrl, 'https://cdn.test/s1e5.m3u8');
  assert.equal(payload.playlist[9].streamUrl, 'https://cdn.test/s1e10.m3u8');

  // Window = indices 1..9 (episodes 2..10), minus the just-resolved anchor: 8 window calls
  // + the primary = 9 upstream resolutions total.
  assert.equal(calls.length, 9);
  // Episodes inside the window are cached — a repeat navigation costs no upstream call.
  const repeat = await service.resolvePlayback(
    kodikStream,
    episodes[9],
    { type: 'tv', title: 'Serial', tmdbId: 1 },
    episodes,
    episodes[9].id,
  );
  assert.equal(currentItem(repeat).streamUrl, 'https://cdn.test/s1e10.m3u8');
  assert.equal(calls.length, 9);
});

test('a window anchored at the first episode has no "before" part and a far jump re-windows', async () => {
  const calls = [];
  const client = {
    async resolvePlayback(selection) {
      calls.push(selection);
      return { streamUrl: `https://cdn.test/s${selection.season}e${selection.episode}.m3u8`, streamType: 'm3u8' };
    },
  };
  const episodeService = { fetchEpisodes: async () => ({ episodes: [] }) };
  const service = createPlaybackService({
    client,
    episodeService,
    sessionStore: createSessionStore(),
    pluginId: 'online-balancers',
    translate: key => key,
    playVideo: () => {},
  });

  const episodes = Array.from({ length: 12 }, (_, i) => ({
    id: `1:${i + 1}`,
    season: 1,
    episode: i + 1,
    providerId: 'kodik',
    sourceId: 'serial-4898',
    query: kodikStream.query,
    url: pseudoUrl,
  }));

  // Anchor at index 0 → window is exactly episodes 2..6 (5 after) — resolved before the
  // payload returns; the anchor item itself carries the primary URL.
  const first = await service.resolvePlayback(
    kodikStream,
    episodes[0],
    { type: 'tv', title: 'Serial', tmdbId: 1 },
    episodes,
    '1:1',
  );
  assert.equal(first.playlist[0].streamUrl, 'https://cdn.test/s1e1.m3u8');
  assert.equal(first.playlist[5].streamUrl, 'https://cdn.test/s1e6.m3u8');
  assert.equal(first.playlist[6].streamUrl, pseudoUrl);
  assert.equal(calls.length, 6);

  // Far jump to episode 12: the primary resolves live, the new window's "before" slice
  // (9, 10, 11) resolves with it — 6 + 1 + 3 = 10 upstream calls total.
  const jumped = await service.resolvePlayback(
    kodikStream,
    episodes[11],
    { type: 'tv', title: 'Serial', tmdbId: 1 },
    episodes,
    '1:12',
  );
  assert.equal(currentItem(jumped).streamUrl, 'https://cdn.test/s1e12.m3u8');
  assert.equal(jumped.playlist[10].streamUrl, 'https://cdn.test/s1e11.m3u8');
  assert.equal(jumped.playlist[7].streamUrl, pseudoUrl);
  assert.equal(calls.length, 10);
  // The window cache serves a back-navigation to episode 11 without a new primary call;
  // the re-window around ep11 resolves the one still-missing episode (ep8).
  const back = await service.resolvePlayback(
    kodikStream,
    episodes[10],
    { type: 'tv', title: 'Serial', tmdbId: 1 },
    episodes,
    '1:11',
  );
  assert.equal(currentItem(back).streamUrl, 'https://cdn.test/s1e11.m3u8');
  assert.equal(calls.length, 11);
});

test('cross-provider player trees merge into one local source control', async () => {
  const calls = [];
  const switches = [];
  const client = {
    async resolvePlayback(selection) {
      calls.push(selection);
      const player = selection.provider;
      return {
        streamUrl: `https://cdn.test/${player}-s${selection.season}e${selection.episode}.m3u8`,
        streamType: 'm3u8',
        player,
        voice: player === 'kodik' ? 'AniDUB' : 'AniLiberty',
        quality: player === 'kodik' ? '720p' : '1080p',
        players: [{
          id: player,
          name: player === 'kodik' ? 'Kodik' : 'AniLiberty',
          voices: [{
            id: player === 'kodik' ? 'anidub' : 'aniliberty',
            name: player === 'kodik' ? 'AniDUB' : 'AniLiberty',
            qualities: [{
              id: player === 'kodik' ? '720p' : '1080p',
              name: player === 'kodik' ? '720p' : '1080p',
              streamUrl: `https://cdn.test/${player}-s${selection.season}e${selection.episode}.m3u8`,
              streamType: 'm3u8',
            }],
          }],
        }],
      };
    },
  };
  const episodeService = { fetchEpisodes: async () => ({ episodes: [] }) };
  const sessionStore = createSessionStore();
  const service = createPlaybackService({
    client,
    episodeService,
    sessionStore,
    pluginId: 'online-balancers',
    translate: key => key,
    playVideo: () => {},
    switchCurrentItemSource: update => switches.push(update),
  });

  const stream = { id: 'aniliberty:42', title: 'Anime', mediaType: 'tv', providerId: 'aniliberty', sourceId: '42', query: { tmdbId: 1 } };
  const mergedAudios = [
    { name: 'AniLiberty · 1080p · AniLiberty', label: 'AniLiberty · 1080p · AniLiberty', voice: 'AniLiberty', providerId: 'aniliberty', sourceId: '42', query: { tmdbId: 1 }, url: '' },
    { name: 'AniDUB · 720p · Kodik', label: 'AniDUB · 720p · Kodik', voice: 'AniDUB', providerId: 'kodik', sourceId: 'serial-8002', query: { tmdbId: 1 }, url: '' },
  ];
  const episodes = [1, 2].map(n => ({
    id: `1:${n}`, season: 1, episode: n, title: `${n} серия`,
    mediaId:'mal:42', videoId:`v${n}`, tmdbId:1, tmdbSeason:2, tmdbEpisode:40+n,
    voice: 'AniLiberty', audios: mergedAudios, query: { tmdbId: 1 },
  }));
  const context = { type: 'tv', title: 'Anime', tmdbId: 1 };

  const first = await service.resolvePlayback(
    stream,
    { id: '1:1', season: 1, episode: 1, voice: 'AniLiberty', audios: mergedAudios },
    context,
    episodes,
    '1:1',
  );
  assert.ok(calls.every(call => !Object.hasOwn(call, 'voice')));
  const sourceSetting = currentItem(first).settings.find(setting => setting.id === 'online-source');
  assert.deepEqual(sourceSetting.options.map(option => option.id), ['aniliberty', 'kodik']);
  assert.ok(sourceSetting.options.every(option => option.disabled !== true));
  const callsBeforeSwitch = calls.length;
  sourceSetting.onChange('kodik', {
    playlistIndex: first.playlistIndex,
    episodeId: null,
    positionSec: 75,
    quality: '1080p',
  });
  assert.equal(calls.length, callsBeforeSwitch);
  assert.equal(switches[0].streamUrl, 'https://cdn.test/kodik-s1e1.m3u8');
  assert.equal(switches[0].startAt, 75);
  assert.equal(switches[0].episodeId, currentItem(first).id);
  switches[0].settings[0].onChange('aniliberty', {
    playlistIndex: first.playlistIndex, episodeId: null, positionSec: 301, quality: '720p',
  });
  assert.equal(switches[1].episodeId, currentItem(first).id);
  assert.equal(switches[1].startAt, 301);
  for (const update of switches) {
    assert.deepEqual([update.tmdbId,update.tmdbSeason,update.tmdbEpisode],[1,2,41]);
  }
});

test('a short voice label matches a full "Voice · Quality · Provider" candidate and vice versa', async () => {
  const calls = [];
  const client = {
    async resolvePlayback(selection) {
      calls.push(selection);
      return { streamUrl: `https://cdn.test/s${selection.season}e${selection.episode}.m3u8`, streamType: 'm3u8', voice: selection.voice };
    },
  };
  const episodeService = { fetchEpisodes: async () => ({ episodes: [] }) };
  const service = createPlaybackService({
    client,
    episodeService,
    sessionStore: createSessionStore(),
    pluginId: 'online-balancers',
    translate: (key, values) => (values?.voice ? `${key}:${values.voice}` : key),
    playVideo: () => {},
  });
  const fullAudios = [
    { name: 'Studio Band · 720p · Kodik', label: 'Studio Band · 720p · Kodik', voice: 'Studio Band', providerId: 'kodik', sourceId: 'serial-1', query: null, url: '' },
    { name: 'AniLibria · 1080p · Kodik', label: 'AniLibria · 1080p · Kodik', voice: 'AniLibria', providerId: 'kodik', sourceId: 'serial-1', query: null, url: '' },
  ];

  // Host sends the SHORT label (remembered HLS track name).
  const byShort = await service.resolvePlayback(
    kodikStream,
    { id: '1:1', season: 1, episode: 1, voice: 'studio band', audios: fullAudios },
    { type: 'tv', title: 'Serial', tmdbId: 1 },
    [],
  );
  assert.equal(byShort.voice, 'Studio Band');
  assert.equal('voice' in calls[0], false);

  // Host sends the FULL label (menu entry name).
  const byFull = await service.resolvePlayback(
    kodikStream,
    { id: '1:2', season: 1, episode: 2, voice: 'AniLibria · 1080p · Kodik', audios: fullAudios },
    { type: 'tv', title: 'Serial', tmdbId: 1 },
    [],
  );
  assert.equal(byFull.voice, 'AniLibria');
  // The UI hint picks the display label, but no backend request contains that selection.
  const ep2Voices = calls.filter(c => c.episode === 2).map(c => c.voice);
  assert.deepEqual(ep2Voices, [undefined]);
});


test('resume without activeEpisodeId anchors the payload index on the selected episode', async () => {
  const calls = [];
  const client = {
    async resolvePlayback(selection) {
      calls.push(selection);
      return { streamUrl: `https://cdn.test/s${selection.season}e${selection.episode}.m3u8`, streamType: 'm3u8' };
    },
  };
  const episodeService = { fetchEpisodes: async () => ({ episodes: [] }) };
  const service = createPlaybackService({
    client,
    episodeService,
    sessionStore: createSessionStore(),
    pluginId: 'online-balancers',
    translate: key => key,
    playVideo: () => {},
  });

  const episodes = Array.from({ length: 10 }, (_, i) => ({
    id: `1:${i + 1}`,
    season: 1,
    episode: i + 1,
    providerId: 'kodik',
    sourceId: 'serial-4898',
    query: kodikStream.query,
    url: pseudoUrl,
  }));
  const selected = episodes[4];

  // The host resume path historically omitted activeEpisodeId — the payload must still point
  // at the resumed episode (anchor of the resolved window), not at playlist[0], otherwise the
  // player mounts an out-of-window item whose streamUrl is still the pseudo handle/empty.
  const payload = await service.resolvePlayback(
    kodikStream,
    selected,
    { type: 'tv', title: 'Serial', tmdbId: 1 },
    episodes,
    undefined,
  );

  assert.equal(payload.playlistIndex, 4);
  assert.equal(currentItem(payload).streamUrl, 'https://cdn.test/s1e5.m3u8');
  // Episode 1 is outside the resolved window — it keeps the pseudo handle untouched.
  assert.equal(payload.playlist[0].streamUrl, pseudoUrl);
});

test('locator-dependent providers without playback locators are skipped without upstream calls', async () => {
  const calls = [];
  const client = {
    async resolvePlayback(selection) {
      calls.push(selection);
      return { streamUrl: `https://cdn.test/${selection.provider}-s${selection.season}e${selection.episode}.m3u8`, streamType: 'm3u8' };
    },
  };
  const episodeService = { fetchEpisodes: async () => ({ episodes: [] }) };
  const service = createPlaybackService({
    client,
    episodeService,
    sessionStore: createSessionStore(),
    pluginId: 'online-balancers',
    translate: key => key,
    playVideo: () => {},
  });

  // Shape restored from a saved lastSource: the AnimeLib candidate has no locator (the server
  // does not persist it), so resolving it is a guaranteed "playback locator is missing" failure.
  const episode = {
    id: '1:1',
    season: 1,
    episode: 1,
    providerId: 'kodik',
    sourceId: 'serial-4898',
    query: kodikStream.query,
    voice: 'AnimeLib',
    audios: [
      { name: 'AniDUB', voice: 'AniDUB', providerId: 'anidub', sourceId: 'anidub-source', query: kodikStream.query, url: '' },
      { name: 'AnimeVost', voice: 'AnimeVost', providerId: 'animevost', sourceId: 'animevost-source', query: kodikStream.query, url: '' },
      { name: 'AnimeLib', voice: 'AnimeLib', providerId: 'animelib', sourceId: '8562--x', query: kodikStream.query, url: '' },
      { name: 'Dub A', voice: 'Dub A', providerId: 'kodik', sourceId: 'serial-4898', query: kodikStream.query, url: '' },
    ],
  };

  const payload = await service.resolvePlayback(
    kodikStream,
    episode,
    { type: 'tv', title: 'Serial', tmdbId: 1 },
    [episode],
    '1:1',
  );

  // The requested AnimeLib voice is unresolvable — playback falls back to the next candidate
  // and the doomed AnimeLib resolve never hits the upstream.
  assert.ok(calls.every(call => !['anidub', 'animelib', 'animevost'].includes(call.provider)));
  assert.equal(currentItem(payload).streamUrl, 'https://cdn.test/kodik-s1e1.m3u8');
  assert.equal(payload.voice, 'Dub A');
  // Skipped candidates stay in the menu with blank urls; the resolved one is ready.
  assert.equal(currentItem(payload).audios[0].url, '');
  assert.equal(currentItem(payload).audios[1].url, '');
  assert.equal(currentItem(payload).audios[2].url, '');
  assert.equal(currentItem(payload).audios[3].url, 'https://cdn.test/kodik-s1e1.m3u8');
});

test('a failing provider candidate falls back to the next resolvable provider', async () => {
  const calls = [];
  const client = {
    async resolvePlayback(selection) {
      calls.push(selection);
      if (selection.provider === 'dead') throw new Error('HTTP 502: balancer down');
      return { streamUrl: `https://cdn.test/${selection.provider}-s${selection.season}e${selection.episode}.m3u8`, streamType: 'm3u8', voice: 'Alive' };
    },
  };
  const episodeService = { fetchEpisodes: async () => ({ episodes: [] }) };
  const service = createPlaybackService({
    client,
    episodeService,
    sessionStore: createSessionStore(),
    pluginId: 'online-balancers',
    translate: key => key,
    playVideo: () => {},
  });

  const episode = {
    id: '1:1',
    season: 1,
    episode: 1,
    providerId: 'dead',
    sourceId: 'dead-source',
    query: kodikStream.query,
    selectedAudioId: 'kodik:1:1:0',
    audios: [
      { id: 'dead:1:1:0', voice: 'Dead', name: 'Dead', providerId: 'dead', sourceId: 'dead-source' },
      { id: 'kodik:1:1:1', voice: 'Alive', name: 'Alive', providerId: 'kodik', sourceId: 'serial-4898' },
    ],
  };

  const payload = await service.resolvePlayback(
    kodikStream,
    episode,
    { type: 'tv', title: 'Serial', tmdbId: 1 },
    [episode],
    '1:1',
  );

  assert.equal(calls[0].provider, 'dead');
  assert.equal(calls[1].provider, 'kodik');
  assert.ok(calls.every(call => !Object.hasOwn(call, 'voice')));
  assert.equal(currentItem(payload).streamUrl, 'https://cdn.test/kodik-s1e1.m3u8');
  assert.equal(payload.voice, 'Alive');
  // The dead candidate ships in the menu with a blank url.
  assert.equal(currentItem(payload).audios[0].url, '');
  assert.equal(currentItem(payload).audios[1].url, 'https://cdn.test/kodik-s1e1.m3u8');
});
