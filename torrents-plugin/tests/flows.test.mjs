import assert from 'node:assert/strict';
import test from 'node:test';
import { PotokSDK } from './fixtures/sdk.mjs';
import { getEpisodes } from '../data/episodes.js';
import { getPlaybackInfo } from '../data/playback.js';
import { saveEpisodeBinding, clearFileOverride } from '../data/overrides.js';
import { search } from '../data/search.js';
import { TorrentParser } from '../utils/parser.js';

const hash = 'a'.repeat(40);
PotokSDK.storage.local.getItem = async key => ({
  torrentBackend:'torrentgo', torrentGoURL:'https://torrent.test', jacredURL:'https://jacred.test',
})[key] ?? null;
const stream = { hash, title: 'Show Season 1' };
const context = { type: 'tv', tmdbId: 42, workId: 'work', media:{
  titleId:'work',mediaId:'group',type:'series',parts:[{
    id:'group',title:'Show',externalIds:{tmdb:'42'},videos:[
      {id:'ep',season:0,episode:24.5,title:'Canonical special',isFiller:true,tmdbSeason:0,tmdbEpisode:7}
    ]
  }]
}};
const armTarget = { workId: 'work', entryId: 'group', episodeId: 'ep' };
const canonicalFile = { id: '1', path: 'Show/Show - 24.5.mkv', title: 'Show - 24.5.mkv', sizeBytes: 1000 };
const extraFile1 = { id: '2', path: 'Show/Show - 24.6.mkv', title: 'Show - 24.6.mkv', sizeBytes: 1000 };
const extraFile2 = { id: '3', path: 'Show/Show - 25.mkv', title: 'Show - 25.mkv', sizeBytes: 1000 };
function response(data, status = 200) { return { status, data }; }
function resolution(releaseId = hash, workId = 'work') {
  return {
    releaseId, workId, graphVersion: 'graph', state: 'resolved',
    bindings: [{ fileId: '1', state: 'resolved', targets: [{ episodeId: 'ep', entryId: 'group' }], evidence: { episode: 24.5 }, confidence: 1 }],
  };
}
function layout(workId = 'work') {
  return {
    work: { id: workId, title: 'Show', titles: { official: 'Show', en: null, ru: null, original: null } },
    graphVersion: 'graph',
    groups: [{
      id: 'group', kind: 'specials', number: 1, title: 'Specials', anilistId: null, malId: null,
      episodes: [{
        id: 'ep', number: 24.5, title: 'Canonical special', overview: null, stillPath: null, airDate: null,
        filler: { status: 'filler', confidence: 0.95, disputed: false }, tmdb: { show: 42, season: 0, episode: 7 },
      }],
    }],
  };
}

function mockEpisodeTransport({
  saved = {},
  seasonMap = { _: { season: 2, offset: -12 } },
  unavailable = false,
  resolve = resolution,
  layoutWork = 'work',
  files = [canonicalFile, extraFile1, extraFile2],
  audioFiles = [],
  subtitleFiles = [],
} = {}) {
  const calls = [];
  PotokSDK.http.request = async ({ url, method, body }) => {
    calls.push({ method: method.toLowerCase(), url, body });
    if (method === 'GET' && url.includes('/overrides/')) return response({ seasonMap, fileMap: saved });
    if (method === 'GET' && url.includes('/layout?')) return response(layout(layoutWork));
    if (url === 'https://torrent.test/api/torrents') {
      return response({ hash, items: files, audioFiles, subtitleFiles });
    }
    if (url.endsWith('/file/remove?fileId=1')) { delete saved['1']; return response({ success: true }); }
    if (url.endsWith('/file')) { saved[body.fileId] = { ...body }; delete saved[body.fileId].fileId; return response({ success: true }); }
    if (url === '/api/arm/v1/releases/resolve') {
      if (unavailable) throw new Error('ARM unavailable');
      return response(resolve(body.releaseId));
    }
    throw new Error(`Unexpected ${method} ${url}`);
  };
  return calls;
}

test('JacRed keeps unparsed releases and independent quality tags in a mixed batch', async t => {
  const parse = TorrentParser.extractSeasonEpisode;
  t.mock.method(TorrentParser, 'extractSeasonEpisode', title => {
    if (title.includes('opaque')) throw new Error('parser');
    return parse(title);
  });
  PotokSDK.http.request = async () => response([
    {magnet:`magnet:?xt=urn:btih:${hash}`,title:'Show opaque 1080p'},
    {magnet:`magnet:?xt=urn:btih:${'b'.repeat(40)}`,title:'Show S02E03'},
  ]);
  const rows = await search({title:'Show', type:'tv',season:2});
  assert.deepEqual(rows.map(row=>row.season),[undefined,2]);
  assert.equal(rows[0].resolution,'1080p');
});

test('unknown single file uses its real ID, original name and file progress despite parser failures', async t => {
  const fail = () => { throw new Error('parser'); };
  for (const method of ['extractSeasonEpisode','parseEpisode','cleanTitles']) t.mock.method(TorrentParser,method,fail);
  mockEpisodeTransport({files:[{id:17,title:'Display',path:'Folder\\Original.mkv'}],audioFiles:[{id:19,path:'Dub.mka'}]});
  const {episodes} = await getEpisodes(stream,context);
  assert.equal(episodes[0].fileName,'Original.mkv');
  assert.equal(episodes[0].episode,undefined);
  const info = await getPlaybackInfo({stream,episodes,context});
  assert.match(info.streamUrl,/files\/17\/hls\/master.m3u8\?xa=19$/);
  assert.equal(info.progressId,`${hash}:17`);
  assert.equal(info.videoId,undefined);
  assert.equal(info.episode,undefined);
  assert.equal(info.season,undefined);
  assert.match(info.title,/Original\.mkv/);
});

test('partial parsing keeps every file, manual targets and explicit selection without guessing', async t => {
  t.mock.method(TorrentParser,'parseEpisode',path => path.endsWith('B.mkv') ? {season:2,episode:3} : null);
  t.mock.method(TorrentParser,'cleanTitles',files => files.slice(0,1));
  mockEpisodeTransport({files:['A','B','C'].map((name,i)=>({id:i+5,path:`Show ${name}.mkv`})),
    saved:{7:{mode:'pin',armTarget}}});
  const {episodes} = await getEpisodes({hash,title:'Show'},context);
  assert.deepEqual(episodes.map(row=>row.id),['5','6','7']);
  assert.equal(episodes[0].episode,undefined);
  assert.equal(episodes[1].rawEpisode,3);
  assert.equal(episodes[2].videoId,'ep');
  await assert.rejects(getPlaybackInfo({stream,episodes,context}));
  await assert.rejects(getPlaybackInfo({stream,episodes,context,activeEpisodeId:'9'}));
  const info = await getPlaybackInfo({stream,episodes,context,activeEpisodeId:'6'});
  assert.equal(info.fileIndex,'6');
  assert.equal(info.episode,undefined);
  assert.equal(info.season,undefined);
  assert.equal(info.videoId,undefined);
  assert.match(info.title,/Show B\.mkv/);
});

test('TorrentGo builds the full queue without probing neighbours and resumes by file only', async () => {
  const calls = mockEpisodeTransport({files:Array.from({length:12},(_,i)=>({id:i+10,path:`Video ${String.fromCharCode(65+i)}.mkv`}))});
  const {episodes} = await getEpisodes(stream,context);
  const info = await getPlaybackInfo({stream,episodes,context,activeEpisodeId:'15'});
  assert.equal(calls.length,2);
  assert.equal(info.playlistIndex,5);
  assert.deepEqual(info.playlist.map(row=>row.id),Array.from({length:12},(_,i)=>String(i+10)));
  assert.equal(info.playlist[6].progressId,`${hash}:16`);
  assert.match(info.playlist[6].streamUrl,/files\/16\/hls/);
  assert.equal(info.playlist[6].session.file,'16');
  const {resumePlayback} = await import('../data/playback.js');
  const resumed = await resumePlayback({sourceStream:info.sourceStream,fileIndex:'16',context});
  assert.equal(resumed.progressId,`${hash}:16`);
  await assert.rejects(resumePlayback({sourceStream:info.sourceStream,fileIndex:'99',context}));
});

test('multi-season folders cannot supply a guessed catalog match or false progress',async()=>{
  mockEpisodeTransport({files:[{id:2,path:'02.mkv'}],seasonMap:{}});
  const media = {titleId:'mal:1',mediaId:'mal:1',parts:[{id:'mal:1',videos:[{id:'wrong',season:1,episode:2}]}]};
  const release = {hash,title:'Show S01-03'};
  const {episodes} = await getEpisodes(release,{type:'tv',media});
  assert.equal(episodes[0].videoId,undefined);
  assert.equal(episodes[0].fileName,'02.mkv');
  const info = await getPlaybackInfo({stream:release,episodes,context:{type:'tv',media}});
  assert.equal(info.episode,undefined);
  assert.equal(info.videoId,undefined);
});

test('a stale release selection cannot resolve against a different TorrentGo identity',async()=>{
  await assert.rejects(getPlaybackInfo({stream,context,episode:{id:'3',torrentHash:'b'.repeat(40)}}));
  await assert.rejects(getPlaybackInfo({stream,context,episodes:[{id:'3'},{id:'3'}],activeEpisodeId:'3'}));
  await assert.rejects(getPlaybackInfo({stream,context,episode:{id:'0'}}));
});

test('malformed parser results do not turn null or non-numeric fields into coordinates',async t=>{
  t.mock.method(TorrentParser,'parseEpisode',()=>({season:null,episode:'3'}));
  mockEpisodeTransport({files:[{id:2,path:'Sample.mkv'}],seasonMap:{}});
  const {episodes:[row]} = await getEpisodes({hash,title:'Show'},context);
  assert.equal(row.season,undefined);
  assert.equal(row.episode,undefined);
  assert.equal(row.rawEpisode,undefined);
});

test('SDK snapshot maps exact coordinates without ARM or per-season requests', async () => {
  const calls = mockEpisodeTransport({files:[{id:'7',path:'Bleach.S02E41.mkv',title:'Bleach.S02E41.mkv'}]});
  const segments = [{type:'intro', startMs:1000, endMs:91000}];
  const media = {titleId:'mal:269',mediaId:'mal:60636',parts:[
    {id:'mal:269',videos:[]},
    {id:'mal:60636',title:'The Calamity',externalIds:{tmdb:'42'},videos:[
      {id:'opaque:first',season:1,episode:1,tmdbSeason:2,tmdbEpisode:41,title:'First',isFiller:true,segments,
        episodeKind:'filler',fillerConflict:true,fillerSources:['anifillerpedia','mal']}
    ]}
  ]};
  const {episodes:[file]} = await getEpisodes(stream,{type:'tv',tmdbId:42,media});
  assert.equal(file.id,'7');
  assert.equal(file.videoId,'opaque:first');
  assert.equal(file.mediaId,'mal:60636');
  assert.equal(file.filler.status,'filler');
  assert.equal(file.filler.disputed,true);
  const playback=await getPlaybackInfo({stream,episode:file,context:{type:'tv',title:'Bleach'}});
  for (const row of [file,playback]) {
    assert.deepEqual([row.tmdbId,row.tmdbSeason,row.tmdbEpisode],[42,2,41]);
  }
  assert.equal(playback.fillerConflict,true);
  assert.equal(playback.isFiller,true);
  assert.deepEqual(playback.fillerSources,['anifillerpedia','mal']);
  assert.deepEqual(file.segments,segments);
  assert.equal(calls.length,2);
  assert.ok(calls.every(call=>!call.url.includes('/api/arm/')));
});

test('a single movie file inherits the sole catalog video without TMDB', async () => {
  mockEpisodeTransport({files:[{id:'17',path:'Movie.mkv',title:'Movie.mkv'}]});
  const media = {titleId:'mal:movie',mediaId:'mal:movie',type:'movie',parts:[
    {id:'mal:movie',mediaType:'movie',videos:[{id:'opaque-movie',season:null,episode:null}]}
  ]};
  const result = await getEpisodes(stream,{type:'movie',tmdbId:0,media});
  assert.equal(result.episodes[0].videoId,'opaque-movie');
  assert.equal(result.episodes[0].id,'17');
});

test('single-file releases preserve the real TorrentGo file id and external tracks', async () => {
  const file = { id: '7', path: 'Movie/Movie.mkv', title: 'Movie.mkv', sizeBytes: 1000 };
  mockEpisodeTransport({
    files: [file],
    audioFiles: [{ id: '8', path: 'Movie/Movie.mka', title: 'Movie.mka', sizeBytes: 100 }],
    subtitleFiles: [{ id: '9', path: 'Movie/Movie.ass', title: 'Movie.ass', sizeBytes: 10 }],
  });

  const movieContext = { type: 'movie', tmdbId: 42, workId: 'work', title: 'Movie' };
  const result = await getEpisodes({ ...stream, title: 'Movie' }, movieContext);

  assert.equal(result.episodes.length, 1);
  assert.equal(result.episodes[0].id, '7');
  assert.match(result.episodes[0].url, /files\/7\/hls\/master\.m3u8\?xa=8&xs=9$/);

  const playback = await getPlaybackInfo({
    stream: { ...stream, title: 'Movie' },
    episode: result.episodes[0],
    context: movieContext,
  });
  assert.equal(playback.fileIndex, '7');
  assert.match(playback.streamUrl, /files\/7\/hls\/master\.m3u8\?xa=8&xs=9$/);
});

test('zero playable files reports the service and noVideo', async () => {
  mockEpisodeTransport({ files: [] });
  await assert.rejects(getEpisodes(stream,context),{service:'torrentgo',reason:'noVideo'});
});

test('TorrentGo transport, HTTP and malformed responses cannot leak secrets', async () => {
  for (const [result,reason,status] of [
    [new Error('HTTP_TIMEOUT private-secret'),'timeout'],
    [new Error('offline private-secret'),'network'],
    [response('private-secret',503),'http',503],
    [response('private-secret'),'invalid'],
    [response({items:[null]}),'invalid'],
  ]) {
    PotokSDK.http.request = async () => {
      if (result instanceof Error) throw result;
      return result;
    };
    await assert.rejects(getEpisodes(stream,context),error=>{
      assert.equal(error.service,'torrentgo');
      assert.equal(error.reason,reason);
      if (status) assert.equal(error.status,status);
      assert.doesNotMatch(error.stack+JSON.stringify(error),/private-secret/);
      return true;
    });
  }
});

test('synchronous SDK rejection cannot expose the TorrentGo URL', async () => {
  PotokSDK.http.request = () => { throw new Error('HTTP_403 https://private.test/secret'); };
  await assert.rejects(getEpisodes(stream,context), {service:'torrentgo',reason:'auth',status:403});
});

test('save scoped anchor, bind against SDK data and clear without a layout request', async () => {
  const saved = {};
  const calls = mockEpisodeTransport({ saved });
  await saveEpisodeBinding(stream, context, { fileId: '1', mode: 'anchor', armTarget, scopeFileIds: ['1'] });
  assert.deepEqual(saved['1'], { season: null, episode: null, mode: 'anchor', armTarget, scopeFileIds: ['1'] });
  const result = await getEpisodes(stream, context);
  assert.ok(calls.every(call => !call.url.includes('/api/arm/')));
  assert.equal(result.episodes[0].videoId, 'ep');
  assert.equal(result.episodes[0].episodeId, 'ep');
  assert.equal(result.episodes[0].entryId, 'group');
  assert.equal(result.episodes[0].rawEpisode, 24.5);
  assert.equal(result.episodes[0].title, 'Canonical special');
  assert.equal(result.episodes[0].season, 0);
  assert.equal(result.episodes[0].episode, 7);
  assert.equal(result.episodes[0].displayOrdinal, '24.5');
  assert.equal(result.episodes[0].groupKind, 'specials');
  assert.equal(result.episodes[0].filler.status, 'filler');
  assert.ok(!calls.some((call) => call.url.includes('/layout?')));
  assert.ok(calls.every((call) => !call.url.includes('/api/media/') || call.url.includes('/api/media/tmdb/tv/')));
  await clearFileOverride(stream, context, '1');
  assert.deepEqual(saved, {});
});

test('a resolve outage does not cost the saved canonical target when the layout is live', async () => {
  // The override is applied against a freshly fetched layout (workId and the target episode
  // are verified right now) — it is never trusted blindly, but a dead resolve endpoint does
  // not strip the user's explicit binding either.
  mockEpisodeTransport({ unavailable: true, saved: { 1: { mode: 'pin', armTarget, season: null, episode: null } } });
  const result = await getEpisodes(stream, context);
  assert.equal(result.episodes.length, 3);
  assert.match(result.episodes[0].url, /files\/1\/hls\/master.m3u8$/);
  assert.equal(result.episodes[0].episodeId, 'ep');
  assert.equal(result.episodes[0].entryId, 'group');
  assert.deepEqual(result.episodes[0].targets, [{ entryId: armTarget.entryId, episodeId: armTarget.episodeId }]);
  assert.equal(result.episodes[0].resolutionState, 'resolved');
  assert.equal(result.episodes[0].season, 0);
  assert.equal(result.episodes[0].episode, 7);
});

test('absent catalog data keeps files playable without an invented identity', async () => {
  const calls = mockEpisodeTransport();
  const result = await getEpisodes(stream, {type:'tv',tmdbId:42});
  assert.equal(result.episodes[0].episodeId, null);
  assert.equal(result.episodes[0].videoId, undefined);
  assert.equal(calls.length, 2);
});

test('a foreign saved target stays stored and cannot overwrite a file title', async () => {
  const saved = {1:{mode:'pin',armTarget:{...armTarget, workId:'other-work'}}};
  mockEpisodeTransport({ saved });
  const result = await getEpisodes(stream, context);
  assert.equal(result.episodes[0].title, 'Show - 24.5.mkv');
  assert.equal(result.episodes[0].videoId, undefined);
  assert.equal(result.episodes[0].resolutionState, 'ambiguous');
  assert.deepEqual(result.fileMap,saved);
});

test('manual mapping rejects wrong work, scope or a target without entryId before writing', async () => {
  const calls = mockEpisodeTransport();
  await assert.rejects(saveEpisodeBinding(stream, context, { fileId: '1', mode: 'pin', armTarget: { ...armTarget, workId: 'other' } }));
  await assert.rejects(saveEpisodeBinding(stream, context, { fileId: '1', mode: 'anchor', armTarget, scopeFileIds: ['2'] }));
  await assert.rejects(saveEpisodeBinding(stream, context, { fileId: '1', mode: 'pin', armTarget: { workId: 'work', episodeId: 'ep' } }));
  await assert.rejects(saveEpisodeBinding(stream, context, { fileId: '1', mode: 'pin', armTarget: {...armTarget,episodeId:'missing'} }));
  await assert.rejects(saveEpisodeBinding(stream, context, { fileId: '1', mode: 'anchor', armTarget,scopeFileIds:['2','1'] }));
  assert.deepEqual(calls, []);
});

test('JacRed uses the catalogue title without metadata requests or season restriction', async () => {
  const urls = [];
  PotokSDK.http.request = async ({url}) => {
    urls.push(url);
    return response([{magnet:`magnet:?xt=urn:btih:${hash}`,title:'Completely Different Alias S07E01'}]);
  };
  const result = await search({ ...context, media:undefined, title: 'Canonical Show',
    searchAliases: ['Completely Different Alias'], year: 2023, season: 2 });
  assert.deepEqual(urls,['https://jacred.test/api/v1.0/torrents?search=Canonical%20Show']);
  assert.equal(result.length, 1);
  assert.equal(result[0].season, 7);
});

test('concurrent searches retain the metadata supplied for each work', async () => {
  PotokSDK.http.request = async ({url}) => response([{title:new URL(url).searchParams.get('search')}]);
  const results = await Promise.all([
    search({ title: 'first title', searchAliases: ['first alias'], type: 'tv', workId: 'first' }),
    search({ title: 'second title', searchAliases: ['second alias'], type: 'tv', workId: 'second' }),
  ]);
  assert.deepEqual(results.map(([row])=>row.title),['first title','second title']);
});

test('playback preserves canonical joined targets and never fabricates S1E1', async () => {
  const { getPlaybackInfo } = await import('../data/playback.js');
  const targets = [armTarget, { ...armTarget, episodeId: 'ep2' }];
  const result = await getPlaybackInfo({ stream, episode: {
    id: '1', title: 'Joined file', episodeId: null, episodeIds: ['ep', 'ep2'], targets,
    workId: 'work', entryId: 'group', displayOrdinal: '13–14', groupTitle: 'Cour 2',
  }, context });
  assert.equal(result.episodeId, null);
  assert.deepEqual(result.episodeIds, ['ep', 'ep2']);
  assert.deepEqual(result.targets, targets);
  assert.equal(result.entryId, 'group');
  assert.equal(result.season, undefined);
  assert.equal(result.episode, undefined);
  assert.doesNotMatch(result.title, /S1E1/);
  assert.match(result.title, /Cour 2 · 13–14/);
});
