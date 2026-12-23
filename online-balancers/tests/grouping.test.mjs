import assert from 'node:assert/strict';
import test from 'node:test';

import { groupSources, normalizeGroupTitle, visibleGroups } from '../plugin/search/grouping.js';
import { identifySource } from '../plugin/search/mediaParts.js';

test('search variants are grouped by normalized aliases, type and compatible year', () => {
  const groups = groupSources([
    { id: 'a', providerId: 'aniliberty', provider: 'AniLiberty', title: 'Anime / Аниме', originalTitle: 'Anime', year: 2024, mediaType: 'tv', quality: '1080p' },
    { id: 'b', providerId: 'kodik', provider: 'Kodik', title: 'Аниме', originalTitle: 'Anime', year: 2024, mediaType: 'tv', quality: '720p', voice: 'Voice' },
    { id: 'c', providerId: 'kodik', provider: 'Kodik', title: 'Anime', originalTitle: 'Anime', year: 2024, mediaType: 'movie', quality: '1080p' },
  ]);

  assert.equal(normalizeGroupTitle('ＡＮＩＭＥ!!!'), 'anime');
  assert.equal(groups.length, 2);
  assert.equal(groups[0].variants.length, 2);
  assert.deepEqual(groups[0].qualities, ['1080p', '720p']);
  assert.deepEqual(groups[0].providers, ['AniLiberty', 'Kodik']);
  assert.deepEqual(groups[0].voices, ['Voice'], 'provider names are not treated as voice tracks');
  assert.equal(visibleGroups(groups, { provider: 'kodik', quality: '720p', voice: 'Voice' }).length, 1);
});

test('part identity groups provider variants even when their raw titles and years disagree', () => {
  const groups = groupSources([
    {
      id: 'aniliberty:alicization',
      providerId: 'aniliberty',
      provider: 'AniLiberty',
      title: 'Sword Art Online: Alicization',
      year: 2018,
      mediaType: 'tv',
      mediaId: 'entry-alicization',
      partTitle: 'Мастера Меча Онлайн: Алисизация',
    },
    {
      id: 'kodik:alicization',
      providerId: 'kodik',
      provider: 'Kodik',
      title: 'Sword Art Online 3',
      year: 2019,
      mediaType: 'tv',
      mediaId: 'entry-alicization',
      partTitle: 'Мастера Меча Онлайн: Алисизация',
    },
  ]);

  assert.equal(groups.length, 1);
  assert.equal(groups[0].id, 'media:entry-alicization');
  assert.equal(groups[0].title, 'Мастера Меча Онлайн: Алисизация');
  assert.equal(groups[0].mediaId, 'entry-alicization');
  assert.equal(groups[0].variants.length, 2);
});

test('a resolved movie keeps its part identity and movie type', () => {
  const [group] = groupSources([{
    id: 'provider:mugen',
    providerId: 'provider',
    provider: 'Provider',
    title: 'Mugen Train',
    mediaType: 'movie',
    mediaId: 'mugen-movie',
    partTitle: 'Mugen Train Movie',
  }]);

  assert.equal(group.mediaType, 'movie');
  assert.equal(group.mediaId, 'mugen-movie');
});

test('catalog metadata poster and backdrop override balancer artwork', () => {
  const media = {
    titleId: 'tmdb:1399',
    mediaId: 'part:got',
    type: 'series',
    parts: [{
      id: 'part:got',
      mediaType: 'series',
      title: 'Игра престолов',
      year: 2011,
      posterSrc: 'https://meta.potok.test/poster.jpg',
      backdropSrc: 'https://meta.potok.test/backdrop.jpg',
      info: { originalTitle: 'Game of Thrones' },
    }],
  };
  const identified = identifySource({
    id: 'filmix:112983',
    providerId: 'filmix',
    provider: 'Filmix',
    title: 'Игра престолов',
    originalTitle: 'Game of Thrones',
    year: 2011,
    mediaType: 'tv',
    poster: 'http://thumbs.filmixapp.cyou/broken.jpg',
  }, media);
  const [group] = groupSources([identified], media);

  assert.equal(identified.poster, 'https://meta.potok.test/poster.jpg');
  assert.equal(identified.backdrop, 'https://meta.potok.test/backdrop.jpg');
  assert.equal(group.poster, 'https://meta.potok.test/poster.jpg');
  assert.equal(group.backdrop, 'https://meta.potok.test/backdrop.jpg');
});
