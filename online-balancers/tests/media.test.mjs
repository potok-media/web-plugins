import assert from 'node:assert/strict';
import test from 'node:test';
import { createSearchService } from '../plugin/search/searchController.js';
import { groupSources } from '../plugin/search/grouping.js';
import { createEpisodeService } from '../plugin/episodes/episodesController.js';
import { createPlaybackPayload } from '../plugin/playback/playbackMapper.js';
import { mediaQuery } from '../plugin/routing/mediaContext.js';

const segments = [{ type: 'intro', startMs: 0, endMs: 90000, runtimeMs: 1400000 }];
const part = {
  id: 'mal:60636', title: 'Блич: Финал', mediaType: 'series', year: 2026,
  externalIds: { tmdb: '30984', mal: '60636', imdb: 'tt123' },
  info: { originalTitle: 'BLEACH FINAL', anime: { romaji: 'Burichi', english: 'Bleach Finale', synonyms: ['Final Arc'] } },
  videos: [
    { id: 'opaque:one', season: 1, episode: 1, tmdbSeason: 2, tmdbEpisode: 41, title: 'Start', thumbnail:'frame', segments,
      episodeKind:'mixed',isMixedFiller:true,fillerConflict:true,fillerSources:['animefillerlist','anifillerpedia'] },
    { id: 'special', season: 0, episode: 1, isRecap: true },
    { id: 'fraction', season: 1, episode: 24.5 },
  ],
};
const media = { titleId: 'mal:269', mediaId: part.id, videoId: 'opaque:one', type: 'series',
  parts: [{ id: 'mal:269', title: 'Bleach', mediaType: 'series', videos: [] }, part] };
const stream = { id: 'p:7', providerId: 'p', sourceId: '7', title: 'Final Arc', mediaType: 'tv' };
const registry = { free: [{ id: 'p' }], accounts: [] };
test('Kodik matches a selected MAL release even if the dub uses a different title', async () => {
  const search = createSearchService({ registry, client: { async search() {
    return { items: [{ provider: 'kodik', sourceId: 'serial-7', mediaType: 'tv', mediaId: part.id,
      title: 'Альтернативное название [ТВ-3]' }] };
  } } });
  const result = await search.search({ media });
  assert.equal(result.items[0]?.mediaId, part.id);
  assert.equal(result.items[0]?.sourceTitle, 'Альтернативное название [ТВ-3]');
});
const service = (rows) => createEpisodeService({
  client: { async getEpisodes() { return { episodes: rows }; } }, translate: key => key,
});

test('restored playlist uses both MAL part and video id when local episode ids repeat', () => {
  const parts = [1,2].map(n => ({id:`mal:${n}`,externalIds:{tmdb:String(40+n)},
    videos:[{id:'one',tmdbSeason:n,tmdbEpisode:10+n}]}));
  const episodes = parts.map(p => ({id:p.id,mediaId:p.id,videoId:'one',season:1,episode:1}));
  const payload = createPlaybackPayload({primary:{response:{},target:{}}, resolved:[],stream,
    selected:episodes[1],episodes,activeEpisodeId:'mal:2',translate:k=>k,
    context:{media:{parts,mediaId:'mal:1'},tmdbId:41}});
  assert.deepEqual(payload.playlist.map(e=>[e.tmdbId,e.tmdbSeason,e.tmdbEpisode]),[[41,1,11],[42,2,12]]);
  assert.equal(payload.tmdbId,42);
});

test('a provider episode range does not hide the exact season title', async () => {
  const search = createSearchService({ registry, client: { async search() {
    return {items:[{provider:'p',sourceId:'2',mediaType:'tv',year:2026,
      title:'Провожающая в последний путь Фрирен 2 / Frieren Season 2 [1-10 эпизод]'}]};
  } } });
  const result = await search.search({media:{...media,parts:[{...part,title:'Frieren Season 2'}]}});
  assert.equal(result.items[0]?.mediaId,part.id);
});

test('one MAL release with local and franchise numbering keeps ten frames and both native locators', async () => {
  const videos = Array.from({length:10}, (_,i) => ({
    id:`v${i}`, season:1, episode:i+1, tmdbSeason:1, tmdbEpisode:i+29, thumbnail:`frame${i}`,
  }));
  const release = {...part, providerSeason:2, videos};
  const api = createEpisodeService({client:{async getEpisodes({sourceId}) {
    return {episodes:videos.map(({episode}) => ({
      id:String(episode), number:episode, season:Number(sourceId), locator:`${sourceId}:${episode}`,
    }))};
  }}, translate:key=>key});
  const variants = ['1','2'].map(sourceId=>({...stream, id:`p:${sourceId}`, sourceId}));
  const {episodes} = await api.fetchGroupedEpisodes({variants,mediaId:part.id}, {media:{...media,parts:[media.parts[0],release]}});
  assert.equal(episodes.length,10);
  const payload = createPlaybackPayload({primary:{response:{},target:{}}, resolved:[], stream,
    selected:episodes[0], context:{tmdbId:999}, episodes, activeEpisodeId:episodes[0].id, translate:k=>k});
  for (const [i,row] of payload.playlist.entries()) {
    assert.deepEqual([row.tmdbId,row.tmdbSeason,row.tmdbEpisode],[30984,1,i+29]);
  }
  episodes.forEach((row,i)=>{
    assert.equal(row.rawSeason,1);
    assert.equal(row.stillPath,`frame${i}`);
    assert.deepEqual(row.audios.map(a=>[a.season,a.episode,a.locator]),[[1,i+1,`1:${i+1}`],[2,i+1,`2:${i+1}`]]);
  });
  const mixed = service([{id:'first',season:1,number:1},{id:'second',season:2,number:1}]);
  const result = await mixed.fetchEpisodes({...stream,mediaId:part.id}, {media:{...media,parts:[media.parts[0],release]}});
  assert.deepEqual(result.episodes.map(row=>[row.id,row.season,row.videoId]),[['second',2,'v0']]);
  const unscoped = await mixed.fetchEpisodes(stream, {});
  assert.deepEqual(unscoped.episodes.map(row=>row.id),['first','second']);
});

test('active part supplies provider query, with string identifiers and no private layout', () => {
  const query = mediaQuery({ media });
  assert.equal(query.type, 'tv');
  assert.equal(query.title, part.title);
  assert.equal(query.originalTitle, part.info.originalTitle);
  assert.equal(query.year, 2026);
  assert.deepEqual(Object.fromEntries(query.identifiers.map(i => [i.type, i.value])), part.externalIds);
  assert.ok(!JSON.stringify(query).includes('opaque:one'));
});

test('streamed, final and retried sources use the same unique part and keep unrelated results', async () => {
  const items = ['Burichi', 'Bleach Finale', 'Final Arc', 'Unknown'].map((title, i) =>
    ({ title, provider: 'p', sourceId: String(i), mediaType: 'tv' }));
  const search = createSearchService({ registry, client: { async search(query, providers, progress) {
    assert.equal(query.media, undefined);
    progress?.({ type: 'provider', provider: 'p', items });
    return { items };
  } } });
  let partial;
  const final = await search.search({ media }, p => { partial = p.items; });
  const retry = await search.searchProvider({ media }, 'p');
  for (const list of [partial, [...final.items, ...final.unresolvedItems], retry.items]) {
    assert.deepEqual(list.map(i => i.mediaId), [part.id, part.id, part.id, undefined]);
    assert.equal(groupSources(list).length, 2);
  }
});

test('single and grouped results preserve raw coordinates, exact specials and fractional episodes', async () => {
  const rows = [[2, 41], [0, 1], [1, 24.5], [1, 7]].map(([season, number], i) =>
    ({ id: `row${i}`, season, number, locator: `locator${i}` }));
  const episodes = service(rows);
  const single = await episodes.fetchEpisodes(stream, { media });
  assert.deepEqual(single.episodes.map(e => e.videoId), ['opaque:one', 'special', 'fraction', undefined]);
  assert.equal(single.episodes[0].id, 'row0');
  const [group] = groupSources([{ ...stream, mediaId: part.id }]);
  const grouped = await episodes.fetchGroupedEpisodes(group, { media });
  assert.equal(grouped.episodes.length, 4);
  const selected = grouped.episodes.find(e => e.videoId === media.videoId);
  assert.equal(selected.mediaId, part.id);
  assert.equal(selected.season, 2);
  assert.equal(selected.episode, 41);
  assert.equal(selected.audios[0].locator, 'locator0');
  const payload = createPlaybackPayload({ primary: { response: {}, target: {} }, resolved: [],
    stream, selected, context: { media }, episodes: grouped.episodes, activeEpisodeId: selected.id, translate: k => k });
  const active = payload.playlist[payload.playlistIndex];
  assert.equal(active.videoId, media.videoId);
  assert.deepEqual([payload.tmdbId,payload.tmdbSeason,payload.tmdbEpisode],[30984,2,41]);
  assert.equal(active.mediaId, part.id);
  assert.equal(active.stillPath, 'frame');
  assert.equal(payload.episodeSource.title, stream.title);
  assert.deepEqual(active.segments, segments);
  assert.equal(active.filler.disputed,true);
  assert.equal(active.fillerConflict,true);
  assert.equal(active.episodeKind,'mixed');
  assert.deepEqual(active.fillerSources,['animefillerlist','anifillerpedia']);
  assert.equal(payload.titleId, media.titleId);
  assert.equal(payload.playlist.find(e => e.episode === 7).videoId, undefined);
});

test('ambiguous matches, foreign sources and missing context keep provider-native rows', async () => {
  const episodes = service([{ id: 'row', season: 1, number: 1 }]);
  const conflict = { ...part, videos: [...part.videos, { id: 'duplicate', season: 1, episode: 1 }] };
  for (const context of [{}, { media: { ...media, parts: [conflict] } },
    { media: { ...media, parts: [part, { ...part, id: 'other' }] } }]) {
    const result = await episodes.fetchEpisodes(stream, context);
    assert.equal(result.episodes[0].videoId, undefined);
  }
  const other = await episodes.fetchEpisodes({ ...stream, title: 'Unknown' }, { media });
  assert.equal(other.episodes[0].videoId, undefined);
});
