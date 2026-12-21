import assert from 'node:assert/strict';
import test from 'node:test';
import { TorrentParser as parser } from '../utils/parser.js';

for (const [title, expected] of [
  ['Мультсериал (Сезоны: 2–4 / Серии: 01-08 из 12)', { seasons: [2,3,4], episode: 1, episodeEnd: 8 }],
  ['Шоу 2 сезон 5 серия', { season: 2, episode: 5 }],
  ['Сезон: 4 / Серия: 8', { season: 4, episode: 8 }],
  ['Сезон 3 из 5', { season: 3, episode: undefined }],
  ['ТВ-2 [01-11 из 11]', { season: 2, episode: 1, episodeEnd: 11 }],
  ['Show.Seasons.1-3.Complete', { seasons: [1,2,3] }],
  ['Show.S01-S03 + Specials', { seasons: [1,2,3] }],
  ['Show.S01E02E03', { season: 1, episode: 2, episodeEnd: 3 }],
  ['Show.2x103-104', { season: 2, episode: 103, episodeEnd: 104 }],
  ['Show.3rd Season.E07', { season: 3, episode: 7 }],
  ['Аниме ОВА-3', { kind: 'ova', ovaNumber: 3, episode: undefined }],
  ['Show.S00E05.Special', { season: 0, episode: 5, kind: 'special' }],
  ['Show.Спецвыпуск №2', { kind: 'special', episode: 2 }],
  ['[Group] Anime - 012v2 [1080p]', { episode: 12 }],
  ['ТВ-2 [12 из 12]', { season: 2, episode: 12 }],
]) {
  test(`coordinates: ${title}`, () => {
    const parsed = parser.extractSeasonEpisode(title);
    for (const [key, value] of Object.entries(expected)) assert.deepEqual(parsed[key], value, key);
  });
}

for (const name of [
  '1917 (2019)', '12 Angry Men', '101 далматинец', '24 часа', '9-1-1',
  '2012.2009.BDRip', '2001.A.Space.Odyssey.1968', 'Друзья! 2', '2024-01-03',
  'Show - 2021', 'Show - 1080', 'Show - 5.1', '1080p', '1920х1080', '1920 × 1080',
  '1920x1080', '4K HDR10 x265', 'Show - 10bit', 'Иванова и она', 'Season 2024',
]) {
  test(`no inferred coordinates: ${name}`, () => {
    const result = parser.parseEpisode(`${name}.mkv`, 'tv');
    assert.equal(result.episode, undefined);
    assert.equal(result.season, undefined);
  });
}

test('only use a single unambiguous folder season; keep the path', () => {
  const path = 'Show\\Season 2\\Video\\03.mkv';
  const result = parser.parseEpisode(path, 'tv');
  assert.equal(result.rawTitle, path);
  assert.equal(result.season, 2);
  assert.equal(result.episode, 3);
  assert.equal(parser.parseEpisode('S01-03/02.mkv', 'tv').season, undefined);
  assert.equal(parser.parseEpisode('300.mkv', 'movie').episode, undefined);
  assert.equal(parser.parseEpisode('300.mkv', 'movie').season, undefined);
});

test('release preserves raw name and Web badge order, including display aliases', () => {
  const title = '  1917 / 1917 (2019) UHD Blu-ray Dolby Vision H.265 DUB | LostFilm, LOSTFILM  ';
  const parsed = parser.parseRelease(title);
  assert.equal(parsed.rawTitle, title);
  assert.deepEqual(parsed.badges, ['2160p', 'BLURAY', 'DV', '2019']);
  assert.equal(parsed.codec, 'hevc');
  assert.deepEqual(parsed.audio, ['DUB', 'LostFilm']);
  assert.deepEqual(parser.parseRelease('Мультфильм_2023_WEB-DL_1080p_HDR10+_x264').badges,
    ['1080p', 'WEB-DL', 'HDR', '2023']);
  assert.deepEqual(parser.parseRelease('HDRip 1920х1080').badges, ['1080p', 'HDRIP']);
  assert.deepEqual(parser.parseRelease('Anime [AniLibria] [AniDub]').audio, ['AniLibria', 'AniDub']);
});

test('coordinates and dimensions do not leak into quality/year', () => {
  assert.deepEqual(parser.extractQualityTags('Show_E2024_1920 x 1080_VP9'),
    { year: undefined, resolution: '1080p', codec: 'vp9' });
  assert.equal(parser.extractQualityTags('2001.A.Space.Odyssey.1968').year, 1968);
  assert.equal(parser.extractQualityTags('1917').year, undefined);
  assert.equal(parser.extractQualityTags('Show [2019-2026]').year, 2019);
});

test('calendar dates are validated and do not become episode numbers', () => {
  for (const title of ['Show - 29.02.2024', 'Show.2024-02-29']) {
    const result = parser.parseRelease(title);
    assert.equal(result.date, '2024-02-29');
    assert.equal(result.episode, undefined);
  }
  assert.equal(parser.parseRelease('Show 2023-02-29').date, undefined);
});

test('missing metadata and untrusted long input remain usable', () => {
  for (const value of [null, {}, '', 'Без названия']) {
    const parsed = parser.parseRelease(value);
    assert.deepEqual(parsed.badges, []);
    assert.deepEqual(parsed.audio, []);
    assert.equal(parsed.season, undefined);
    assert.equal(parsed.episode, undefined);
  }
  const raw = 'S02E03 ' + ' '.repeat(500000) + '[('.repeat(500000);
  assert.equal(parser.parseRelease(raw).rawTitle, raw);
  assert.equal(parser.parseEpisode(`${raw}/S03E12.mkv`, 'tv').episode, 12);
});
