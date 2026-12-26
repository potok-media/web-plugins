import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { PotokSDK } from './fixtures/sdk.mjs';

// Keep these tests independent of provider HTTP dialects. Exercise the real plugin
// and SDK transport boundary; the adapter suites cover their actual wire formats.
const calls = [];
const hash = 'a'.repeat(40);
const other = 'b'.repeat(40);
const context = { type: 'tv', title: 'Show', tmdbId: 42 };
const stream = { title: 'Show Season 1', hash, magnet: `magnet:?xt=urn:btih:${hash}&tr=https://private.test/key` };
const files = Array.from({ length: 14 }, (_, i) => ({
  id: i, path: `Show/Show.S01E${String(i+1).padStart(2, '0')}.mkv`, length: 10000 + i,
}));
const settings = { torrentBackend: 'torbox', searchSource: 'jacred', jacredURL: 'https://jacred.test',
  torboxApiKey: 'secret', realDebridToken: 'rd-secret', torrServerURL: 'http://private.test' };
PotokSDK.storage.local.getItem = async key => settings[key] ?? null;
let cache;
let serial = 0;
const hooks = registerHooks({
  resolve(specifier, ctx, next) {
    const match = /^\.\/(torrserver|torbox|realdebrid)\.js$/.exec(specifier);
    if (!match || !ctx.parentURL?.endsWith('/backends/index.js')) return next(specifier, ctx);
    return { shortCircuit: true, url: `data:text/javascript,export const createBackend = options => globalThis.fakeBackend('${match[1]}', options)` };
  },
});
let send;
let failPlayback;
globalThis.fakeBackend = (name, { request, config }) => ({
  async health() {
    send = request;
    return true;
  },
  async checkCache(hashes) {
    calls.push({ name, hashes });
    await request({ url: 'https://cloud.test/cache', method: 'POST', headers: { Authorization: config.torboxApiKey }, body: hashes, timeout: 1000 });
    return cache(hashes);
  },
  async resolveFiles(input) {
    calls.push({ name, input });
    return { hash: input.hash, items: files, context: { task: 'private-context' } };
  },
  async resolvePlayback({ file, context }) {
    calls.push({ name, file, context });
    if (failPlayback) throw new Error('https://private.test/?signed=secret');
    if (name === 'torrserver') return {
      streamUrl: `${config.torrServerURL}/stream/example.mkv?index=${file.id}`,
      headers: { Authorization: 'Basic secret' },
    };
    return { streamUrl: `https://cdn.test/${file.id}?signed=${++serial}`, streamType: 'mkv' };
  },
});
const { search } = await import('../data/search.js');
const { getEpisodes } = await import('../data/episodes.js');
const playback = await import('../data/playback.js');
const { saveFileOverride } = await import('../data/overrides.js');
const { checkConnection } = await import('../utils/status.js');
hooks.deregister();
const requests = [];
let rows;
test.beforeEach(() => {
  settings.torrentBackend = 'torbox';
  settings.searchSource = 'jacred';
  failPlayback = false;
  calls.length = requests.length = 0;
  rows = [{ title: 'Show S01', magnet: stream.magnet }];
  cache = () => ({ [hash]: 'cached', [other]: 'uncached' });
  PotokSDK.http.request = async req => {
    requests.push(req);
    if (req.url.startsWith('https://jacred.test/')) return { status: 200, data: rows };
    if (req.url.includes('/overrides/')) return { status: 200, data: { fileMap: { '0': { mode:'pin',season:7,episode:8 } } } };
    if (req.url === 'https://torrent.test/api/torrents') return { status: 200, data: { hash, items: [{ id:'1', path:'S01E01.mkv' }] } };
    if (req.url.endsWith('https://cloud.test/cache')) return { status: 200, data: {} };
    throw new Error('unexpected network request');
  };
});

test('JacRed: deduplicates valid BTIH, batches cache checks, retains titles and labels unknown', async () => {
  rows.push({ title:'Show S02', magnet:`magnet:?dn=X&xt=urn%3Abtih%3A${other.toUpperCase()}` },
    { title:'Show S03', magnet:'magnet:?xt=urn:btih:bad' }, ...rows);
  const progress = [];
  const results = await search(context, items => progress.push(items));
  assert.deepEqual(calls, [{ name:'torbox', hashes:[hash,other] }]);
  assert.deepEqual(results.map(r => r.title), rows.slice(0,3).map(r => r.title));
  assert.deepEqual(results.map(r => r.hash), [hash,other,'']);
  for (const [i,status] of ['cached','uncached','unknown'].entries()) {
    assert.ok(results[i].provider.includes(`cache.${status}`));
  }
  assert.deepEqual(progress.at(-1), results);
  const request = requests.find(r => r.url.includes('cloud.test'));
  assert.equal(request.directOnly, true);
  assert.equal(request.timeoutMs, 1000);
  assert.equal(request.headers.Authorization, 'secret');
});

test('JacRed: only selected cloud checks, errors stay unknown with safe warning', async () => {
  settings.torrentBackend = 'realdebrid';
  cache = () => { throw new Error('rd-secret'); };
  const warnings = [];
  const result = await search(context,undefined,e=>warnings.push(e));
  assert.deepEqual(warnings.map(e=>[e.service,e.reason]),[['realdebrid','unknown']]);
  assert.doesNotMatch(warnings[0].stack+JSON.stringify(warnings),/secret/);
  assert.deepEqual(calls, [{name:'realdebrid',hashes:[hash]}]);
  assert.equal(result.length, 1);
  assert.match(result[0].provider, /cache\.accountUnknown/);
  assert.doesNotMatch(JSON.stringify(result), /secret/);
});

test('large searches split requests, preserve missing as unknown, local engines never check', async () => {
  rows = Array.from({ length: 121 }, (_, i) => ({ title:'Show',magnet:`magnet:?xt=urn:btih:${i.toString(16).padStart(40,'0')}` }));
  const result = await search(context);
  assert.ok(calls.length > 1 && calls.length < 10);
  assert.equal(calls.flatMap(c => c.hashes).length,121);
  assert.match(result[0].provider,/cache\.unknown/);
  calls.length = 0;
  for (const backend of ['torrentgo','torrserver']) {
    settings.torrentBackend = backend;
    await search(context);
  }
  assert.deepEqual(calls,[]);
});

test('file identity, binding, private context, single resolve, window, refresh and backend-pinned resume', async () => {
  const [release] = await search(context);
  calls.length = 0;
  const { episodes } = await getEpisodes(release,context);
  assert.equal(episodes.length,14);
  assert.equal(calls.length,1);
  assert.equal(episodes[0].episode,1);
  assert.notEqual(episodes[0].id,'0');
  assert.doesNotMatch(JSON.stringify(episodes), /private|signed|secret/);
  await saveFileOverride(release,context,episodes[0].id,2,4,'pin');
  assert.equal(requests.at(-1).body.fileId,episodes[0].id);
  const episode = { ...episodes[5], mediaId:'mal:1', videoId:'mal:6', tmdbId:42, tmdbSeason:1, tmdbEpisode:6, isFiller:true };
  const info = await playback.getPlaybackInfo({ stream:release,episode,episodes,activeEpisodeId:episode.id,context });
  assert.equal(info.playlistIndex,3);
  assert.equal(info.playlist.length,9);
  assert.equal(info.playlist.filter(item=>item.streamUrl).length,1);
  const current = info.playlist[3];
  assert.equal(current.mediaId,'mal:1');
  assert.equal(current.isFiller,true);
  assert.equal(current.tmdbEpisode,6);
  assert.equal(current.fileIndex,episode.id);
  assert.equal(current.progressId,episode.progressId);
  assert.equal(current.torrentHash,hash);
  assert.deepEqual(calls[1], { name:'torbox',file:files[5],context:{task:'private-context'} });
  assert.doesNotMatch(JSON.stringify(info.sourceStream), /secret|signed|private|https?:/);
  settings.torrentBackend = 'torrserver';
  const fresh = await playback.refreshStreamUrl({ sourceStream:info.sourceStream,fileIndex:current.fileIndex });
  assert.notEqual(fresh.streamUrl,current.streamUrl);
  assert.equal(calls.at(-1).name,'torbox');
  const resumed = await getEpisodes(JSON.parse(JSON.stringify(info.sourceStream)),context);
  assert.equal(resumed.episodes[5].id,episode.id);
  const local = await getEpisodes(stream,context);
  assert.notEqual(local.episodes[5].id,episode.id);
  await assert.rejects(playback.refreshStreamUrl({sourceStream:info.sourceStream,fileIndex:local.episodes[5].id}));
  assert.deepEqual(await playback.getPlaybackMetadata(release,episode,context),{});
  assert.ok(requests.every(req=>!req.url.includes('/metadata')));
});

test('missing backend cannot open TorrentGo implicitly', async () => {
  delete settings.torrentBackend;
  await assert.rejects(getEpisodes(stream,context),{reason:'unconfigured'});
  await assert.rejects(playback.getPlaybackInfo({stream,episode:{id:'1'},context}),{reason:'unconfigured'});
  assert.deepEqual(requests,[]);
});

test('explicit TorrentGo history is safe after a backend switch', async () => {
  settings.torrentBackend='torrentgo';
  const { episodes } = await getEpisodes(stream,context);
  const info = await playback.getPlaybackInfo({stream,episode:episodes[0],episodes,context});
  assert.match(info.streamUrl,/master\.m3u8/);
  assert.equal(info.fileIndex,'1');
  assert.deepEqual(info.sourceStream,{backend:'torrentgo',hash});
  assert.doesNotMatch(JSON.stringify(info.sourceStream), /private|key|https?:/);
  settings.torrentBackend = 'realdebrid';
  await getEpisodes(info.sourceStream,context);
  assert.deepEqual(calls,[]);
});

test('settings health and string request bodies use the SDK contract', async () => {
  const result = await checkConnection();
  assert.equal(result.online,true);
  for (const body of ['magnet=abc%3D', '--abc\r\nform\r\n--abc--\r\n']) {
    await send({ url:'https://cloud.test/cache',method:'POST',body,timeout:1234 });
    assert.equal(requests.at(-1).body,body);
    assert.equal(requests.at(-1).timeoutMs,1234);
  }
  await assert.rejects(send({url:'/api/proxy?url=private',method:'GET'}));
  assert.equal(requests.length,2);
});

test('credentials are restricted to active local playback; a failed refresh is sanitized', async () => {
  const source = {backend:'torrserver',hash};
  const { episodes } = await getEpisodes(source,context);
  const info = await playback.getPlaybackInfo({stream:source,episode:episodes[0],episodes,context});
  assert.deepEqual(info.sourceStream,source);
  assert.equal(info.playlist.length,episodes.length);
  assert.equal(info.playlist[0].headers.Authorization,'Basic secret');
  assert.equal(info.playlist[0].streamType,'mkv');
  assert.ok(info.playlist.every(item => /^http:\/\//.test(item.streamUrl)));
  assert.doesNotMatch(JSON.stringify(info.playlist.slice(1)),/secret|Authorization/);
  failPlayback = true;
  await assert.rejects(playback.refreshStreamUrl({sourceStream:source,fileIndex:info.fileIndex}),
    error=>!(/private|signed|secret/.test(error.message)));
});

test('SDK timeout leaves rows unknown and does not create tasks',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  cache = () => new Promise(()=>{});
  const warnings = [];
  const pending = search(context,undefined,e=>warnings.push(e));
  await new Promise(resolve=>setImmediate(resolve));
  t.mock.timers.tick(5000);
  assert.match((await pending)[0].provider,/cache\.unknown/);
  assert.deepEqual(warnings.map(e=>[e.service,e.reason]),[['torbox','timeout']]);
  assert.deepEqual(calls,[{name:'torbox',hashes:[hash]}]);
});

test('JacRed results reach the host before cloud availability and still use one cache batch', async()=>{
  rows.push({title:'Show S02',magnet:`magnet:?xt=urn:btih:${other}`});
  const partial = [];
  let seenDuringSearch;
  cache = ()=>{
    seenDuringSearch = partial[0]?.[0]?.title;
    return {[hash]:'cached',[other]:'uncached'};
  };
  const final = await search(context, rows=>partial.push(rows));
  assert.equal(seenDuringSearch,'Show S01');
  assert.deepEqual(calls,[{name:'torbox',hashes:[hash,other]}]);
  assert.deepEqual(partial.at(-1),final);
  assert.match(final[0].provider,/cache\.cached/);
  assert.match(final[1].provider,/cache\.uncached/);
});
