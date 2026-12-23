import assert from 'node:assert/strict';
import test from 'node:test';
import { applyCanonicalOverrides } from '../utils/armOverrides.js';
import { bindFiles, mediaLayout, mediaSearch } from '../utils/media.js';

const video = {
  id: 'v:1', season: 1, episode: 1, title: 'Начало', overview: 'Описание',
  thumbnail: 'still.jpg', released: '2026-03-01T12:00:00Z', isFiller: true,
};
const part = {
  id: 'mal:60636', title: 'Продолжение', externalIds: { tmdb: '42' },
  info: { originalTitle: '続編', anime: { english: 'Sequel', romaji: 'Zokuhen', synonyms: ['Part II'] } },
  videos: [video],
};
const media = { titleId: 'mal:269', mediaId: part.id, parts: [part] };
const file = { id: '0', season: 1, episode: 1, fileName: '01.mkv', url: 'file-url', subtitles: ['01.srt'] };

function bind(files, videos, fileMap = {}) {
  const layout = mediaLayout({ ...media, parts: [{ ...part, videos }] });
  const overrides = applyCanonicalOverrides([], files, fileMap, layout, media.titleId);
  return bindFiles(files, { type: 'tv', tmdbId: 42, media }, layout, '', fileMap, overrides);
}

test('search selects the requested MAL part and keeps unique aliases from related parts', () => {
  const query = { title: 'Show', searchAliases: ['Part II'], media: {
    ...media, parts: [{ id: 'mal:269', title: 'Original' }, part],
  } };
  const result = mediaSearch(query);
  assert.equal(result.title, 'Продолжение');
  assert.equal(result.originalTitle, '続編');
  assert.equal(result.englishTitle, 'Sequel');
  assert.deepEqual(result.searchAliases, ['Show', 'Part II', 'Original', 'Продолжение', '続編', 'Zokuhen', 'Sequel']);
  const missing = { ...query, media: { ...media, mediaId: 'mal:404' } };
  assert.deepEqual(mediaSearch(missing), missing);
});

test('catalog metadata follows the file without changing order, transport or sidecars', () => {
  const unknown = { id: '9', fileName: 'NCOP.mkv', url: 'extra-url' };
  const [extra, mapped] = bind([unknown, file], [{ ...video, tmdbSeason: 2, tmdbEpisode: 7 }]);
  assert.deepEqual(extra, { ...unknown, title: 'NCOP.mkv', episodeId: null, resolutionState: 'unresolved' });
  assert.equal(mapped.id, '0');
  assert.equal(mapped.url, 'file-url');
  assert.deepEqual(mapped.subtitles, ['01.srt']);
  assert.equal(mapped.title, 'Начало');
  assert.equal(mapped.groupTitle, 'Продолжение');
  assert.equal(mapped.overview, 'Описание');
  assert.equal(mapped.stillPath, 'still.jpg');
  assert.equal(mapped.airDate, '2026-03-01');
  assert.equal(mapped.filler.status, 'filler');
  assert.deepEqual([mapped.season, mapped.episode], [2, 7]);
});

test('manual MAL pin retains video identity without inventing TMDB coordinates', () => {
  const armTarget = { workId: 'mal:269', entryId: 'mal:60636', episodeId: 'v:1' };
  const [mapped] = bind([{ id: '0', fileName: 'special.mkv' }], [video], { 0: { mode: 'pin', armTarget } });
  assert.deepEqual([mapped.mediaId, mapped.videoId], ['mal:60636', 'v:1']);
  assert.deepEqual(mapped.targets, [{ entryId: 'mal:60636', episodeId: 'v:1' }]);
  assert.equal(mapped.title, 'Начало');
  assert.equal(mapped.tmdbSeason, undefined);
  assert.equal(mapped.tmdbEpisode, undefined);
  assert.equal(mapped.season, undefined);
  assert.equal(mapped.episode, undefined);
});

test('stale pins, duplicate coordinates and joined ranges cannot select a single video by filename', () => {
  const armTarget = { workId: media.titleId, entryId: part.id, episodeId: 'missing' };
  for (const [result] of [
    bind([file], [video], { 0: { mode: 'pin', armTarget } }),
    bind([file], [video, { ...video, id: 'v:2' }]),
    bind([{ ...file, rawEvidence: { episodeEnd: 2 } }], [video]),
  ]) {
    assert.equal(result.episodeId, null);
    assert.equal(result.videoId, undefined);
    assert.equal(result.title, '01.mkv');
    assert.equal(result.url, 'file-url');
    assert.equal(result.filler, undefined);
  }
});

test('binds multi-season MAL sequel via group.tmdbSeason even when per-video tmdbSeason is absent', () => {
  const s1Part = {
    id: 'mal:52991', title: 'Frieren', externalIds: { tmdb: '209867' }, tmdbSeason: { number: 1 },
    videos: [{ id: 's1:1', season: 1, episode: 1, title: 'Конец приключений', thumbnail: 's1.jpg' }],
  };
  const s2Part = {
    id: 'mal:59978', title: 'Frieren 2nd Season', externalIds: { tmdb: '209867' }, tmdbSeason: { number: 2 },
    videos: [{ id: 's2:1', season: 1, episode: 1, title: 'Новый путь', overview: 'Описание 2 сезона', runtime: '24min', thumbnail: 's2.jpg' }],
  };
  const multiMedia = { titleId: 'mal:52991', mediaId: 'mal:52991', parts: [s1Part, s2Part] };
  const layout = mediaLayout(multiMedia);
  const files = [{ id: '0', season: 2, episode: 1, fileName: 'Sousou no Frieren S2 - 01.mkv', url: 'u' }];
  const [mapped] = bindFiles(files, { type: 'tv', tmdbId: 209867, media: multiMedia }, layout, 'Sousou no Frieren S2', {}, []);
  assert.equal(mapped.resolutionState, 'resolved');
  assert.equal(mapped.mediaId, 'mal:59978');
  assert.equal(mapped.videoId, 's2:1');
  assert.equal(mapped.title, 'Новый путь');
  assert.equal(mapped.overview, 'Описание 2 сезона');
  assert.equal(mapped.runtime, '24min');
  assert.equal(mapped.stillPath, 's2.jpg');
});
