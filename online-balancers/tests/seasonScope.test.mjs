import assert from 'node:assert/strict';
import test from 'node:test';
import { groupSources } from '../plugin/search/grouping.js';
import { identifySource } from '../plugin/search/mediaParts.js';
import { createEpisodeService } from '../plugin/episodes/episodesController.js';
import { selectAudio } from '../plugin/playback/playbackController.js';
import { createPlaybackPayload } from '../plugin/playback/playbackMapper.js';
import { episodeSource } from '../plugin/search/mediaParts.js';

const first = 'Sousou no Frieren';
const second = `${first} 2nd Season`;
const source = (providerId, sourceId, title) => ({
  id: `${providerId}:${sourceId}`, providerId, sourceId, title, originalTitle:title,
  mediaType:'tv', year:title === second ? 2026 : 2023,
});
const items = [
  source('kinopub','94216',first),
  source('aniliberty','9542',first),
  source('aniliberty','10085',second),
  source('animego','2430',first),
  source('animego','2911',second),
  source('animelib','23046',`${first}: Magic`),
];
const videos = (season, count) => Array.from({length:count}, (_,i) => ({
  id:`v${season}:${i+1}`, season:1, episode:i+1, thumbnail:`frame-${season}-${i+1}`,
}));
const media = { titleId:'mal:52991', mediaId:'mal:52991', parts:[
  {id:'mal:52991',mediaType:'series',title:first,sequel:'mal:59978',videos:videos(1,28)},
  {id:'mal:59978',mediaType:'series',title:second,prequel:'mal:52991',providerSeason:2,videos:videos(2,10)},
] };
const rows = (season,count) => videos(season,count).map(v=>({
  id:v.id, season, number:v.episode, locator:`locator-${season}-${v.episode}`,
}));
function service(shared = [...rows(1,28), ...rows(2,10)]) {
  return createEpisodeService({translate:k=>k,client:{async getEpisodes({sourceId}) {
    if (sourceId === '94216') return {episodes:shared};
    return {episodes:rows(1,['10085','2911'].includes(sourceId)?10:28)};
  }}});
}

for (const snapshot of [undefined,media]) {
  test(`multi-season sources respect the opened anime release ${snapshot?'with':'without'} Metadata`, async () => {
    const groups = groupSources(items.map(item=>identifySource(item,snapshot)),snapshot);
    const api = service();
    for (const [title,season,count] of [[first,1,28],[second,2,10]]) {
      const card = groups.find(g=>g.title===title);
      const result = await api.fetchGroupedEpisodes(card,{media:snapshot});
      assert.equal(result.episodes.length,count);
      const stream = result.variants.find(v=>v.providerId==='kinopub');
      assert.equal(stream.title,title);
      assert.equal(stream.sourceId,'94216');
      for (const [index,row] of result.episodes.entries()) {
        assert.equal(row.season,season);
        assert.equal(row.rawSeason,season);
        assert.equal(row.audios.length,3);
        assert.equal(row.audios.find(a=>a.providerId==='aniliberty').season,1);
        const audio = row.audios.find(a=>a.providerId==='kinopub');
        const selected = selectAudio(row,audio.id);
        assert.equal(selected.season,season);
        assert.equal(selected.locator,`locator-${season}-${index+1}`);
        if (snapshot) assert.equal(row.stillPath,`frame-${season}-${index+1}`);
      }
      const payload = createPlaybackPayload({
        primary:{providerId:'kinopub',target:stream,response:{streamUrl:'https://test/stream'}},
        resolved:[],stream,selected:result.episodes[0],context:{},translate:k=>k,
      });
      const restored = await api.fetchEpisodes(payload.sourceStream,{});
      assert.equal(restored.episodes.length,count);
      assert.equal(restored.episodes[0].season,season);
      assert.equal(restored.episodes[0].locator,`locator-${season}-1`);
    }
    const extra = groups.find(g=>g.title.endsWith('Magic'));
    assert.ok((await api.fetchGroupedEpisodes(extra,{})).episodes.every(row=>row.audios.length===1));
  });
}

test('a provider with only the first season never becomes a second-season source', async () => {
  const card = groupSources(items).find(g=>g.title===second);
  const result = await service(rows(1,28)).fetchGroupedEpisodes(card,{});
  assert.equal(result.episodes.length,10);
  assert.ok(result.episodes.every(row=>row.audios.every(a=>a.providerId!=='kinopub')));
});

test('ordinary series keep all seasons and specials', async () => {
  const [card] = groupSources([source('kinopub','94216','Series')]);
  const result = await service([...rows(0,1),...rows(1,28),...rows(2,10)]).fetchGroupedEpisodes(card,{});
  assert.equal(result.episodes.length,39);
});

test('a later release never resumes the first season if the shared provider drops season two', async () => {
  const card = groupSources(items).find(g=>g.title===second);
  const result = await service().fetchGroupedEpisodes(card,{});
  const stream = result.variants.find(v=>v.providerId==='kinopub');
  const restored = await service(rows(1,28)).fetchEpisodes(stream,{});
  assert.equal(restored.episodes.length,0);
});

test('season two alone cannot leak into a first-season card', async () => {
  const card = groupSources(items).find(g=>g.title===first);
  const {episodes} = await service(rows(2,10)).fetchGroupedEpisodes(card,{});
  assert.equal(episodes.length,28);
  assert.ok(episodes.every(row=>row.audios.every(a=>a.providerId!=='kinopub')));
});

test('panel and playback use the same release title and year regardless of response order', async () => {
  const title = 'Провожающая в последний путь Фрирен';
  const streams = [
    {...items[0], title:`${title} / ${first}`, sourceTitle:`${title} / ${first}`},
    {...items[1], title, sourceTitle:title, year:null},
    {...items[3], title:`${title} / Frieren: Beyond Journey’s End`,originalTitle:'Frieren: Beyond Journey’s End'},
  ];
  const api = createEpisodeService({translate:(_, {number})=>`Episode ${number}`,
    client:{async getEpisodes({provider}) {
      return {episodes:[{id:'one',season:1,number:1,title:`${provider} title`}]};
    }},
  });
  let previous;
  for (const list of [streams, streams.slice().reverse(), [streams[1],streams[2],streams[0]]]) {
    const [card] = groupSources(list);
    const result = await api.fetchGroupedEpisodes(card,{});
    assert.equal(result.episodes[0].title,'Episode 1');
    for (const stream of result.variants) {
      const source = episodeSource(stream,{});
      assert.equal(source.title,title);
      assert.equal(source.year,2023);
      if (previous) assert.deepEqual(source,previous);
      previous=source;
    }
  }
});
