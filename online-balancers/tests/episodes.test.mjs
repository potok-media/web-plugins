import assert from 'node:assert/strict';
import test from 'node:test';

import { createEpisodeService } from '../plugin/episodes/episodesController.js';
import { mergeEpisodeVariants, movieEpisode } from '../plugin/episodes/mergeVariants.js';

test('episodes from several providers merge while preserving playback candidates', () => {
  const results = [
    {
      stream: { id: 'a:1', providerId: 'a', provider: 'A', sourceId: '1', quality: '1080p', query: {} },
      result: { episodes: [{ id: 'a-1', season: 1, episode: 1, title: 'Episode 1', locator: 'a-locator', audios: [] }] },
    },
    {
      stream: { id: 'b:2', providerId: 'b', provider: 'B', sourceId: '2', quality: '720p', voice: 'Dub', query: {} },
      result: { episodes: [{ id: 'b-1', season: 1, episode: 1, title: 'Episode 1', locator: 'b-locator', audios: [] }] },
    },
  ];

  const [episode] = mergeEpisodeVariants(results);
  assert.equal(episode.id, '1:1');
  assert.equal(episode.audios.length, 2);
  assert.deepEqual(episode.audios.map(item => item.providerId), ['a', 'b']);
});

test('episode loading preserves provider playback locators', async () => {
  const service = createEpisodeService({
    client: {
      async getEpisodes() {
        return {
          seasonsCount: 1,
          episodes: [{
            id: 'anidub:episode-1',
            season: 1,
            number: 1,
            title: '1 серия',
            audios: [{ id: 'anidub:audio-1', name: 'AniDUB', locator: 'encoded-locator' }],
          }],
        };
      },
    },
    translate: key => key,
  });

  const result = await service.fetchEpisodes({
    id: 'anidub:source-1',
    providerId: 'anidub',
    provider: 'AniDUB',
    sourceId: 'source-1',
    query: {},
  }, {});

  assert.equal(result.episodes[0].locator, 'encoded-locator');
  assert.equal(result.episodes[0].audios[0].locator, 'encoded-locator');
});

test('movie groups become a single playable pseudo-episode', () => {
  const episode = movieEpisode({
    id: 'group:movie',
    title: 'Movie',
    variants: [{ id: 'a:1', providerId: 'a', provider: 'A', sourceId: '1', quality: '1080p' }],
  });
  assert.equal(episode.episode, 1);
  assert.equal(episode.audios.length, 1);
});

test('RUTUBE movie tracks keep the meaningful upload title and drop fake Auto metadata', () => {
  const episode = movieEpisode({
    id: 'group:rutube-movie',
    title: 'Одиссея',
    variants: [{
      id: 'rutubemovie:1',
      providerId: 'rutubemovie',
      provider: 'RUTUBE',
      sourceId: '1',
      title: 'Одиссея',
      sourceTitle: 'Одиссея | The Odyssey (2026, 4K)',
      quality: '',
    }],
  });

  assert.equal(episode.audios[0].name, 'RUTUBE · Одиссея | The Odyssey (2026, 4K)');
  assert.equal(episode.audios[0].quality, '');
  assert.equal(episode.audios[0].voice, '');
});

test('two releases with the same external ID and episode numbers stay separate', async () => {
  const service = createEpisodeService({
    client: { getEpisodes: async () => ({episodes:[{id:'raw',season:1,number:1,locator:'keep'}]}) },
    translate:key => key,
  });
  const media = {titleId:'mal:269',mediaId:'mal:269',parts:['mal:269','mal:60636'].map(id => ({
    id, mediaType:'series', externalIds:{tmdb:'30984'}, videos:[{id:`opaque-${id}`,season:1,episode:1}],
  }))};
  const stream = {id:'p:1',providerId:'p',sourceId:'1',mediaType:'tv'};
  const {episodes} = await service.fetchEpisodes({...stream,mediaId:'mal:60636'}, {media});
  assert.equal(episodes[0].videoId,'opaque-mal:60636');
  assert.equal(episodes[0].locator,'keep');
  assert.equal((await service.fetchEpisodes(stream,{media})).episodes[0].videoId,undefined);
  assert.equal((await service.fetchEpisodes(stream,{})).episodes[0].id,'raw');
});
