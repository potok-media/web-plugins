// Run explicitly with `node tests/bundleSmoke.mjs <isolated bundle directory>`.
// Needs the adjacent locally built Potok Core WASM and the Web history codec.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { initSync, WebCore } from '../../../potok-core/packages/core-web/wasm-generated/potok_core_web_runtime.js';
import { buildLastSource, torrentSource } from '../../../web/src/utils/lastSource.ts';

const root = process.argv[2];
assert.ok(root, 'Supply a bundle directory');
const files = new Map(['manifest.json','index.js'].map(file => [
  `https://bundle.invalid/${file}`, readFileSync(join(root,file),'utf8'),
]));
const manifest = JSON.parse(files.get('https://bundle.invalid/manifest.json'));
const pluginId = manifest.id;
assert.equal(pluginId,'potok-torrents');
const secrets = /fixture-key|fixture-pass|fixture-token|private\.invalid|signed-fixture|(?:Bearer|Basic)\s+[\w.+/=-]{20,}|-----BEGIN [\w ]*PRIVATE KEY-----/;
for (const file of files.values()) assert.ok(!secrets.test(file), 'unexpected credential material in bundle');
globalThis.fetch = async request => {
  assert.ok(files.has(request.url), 'runtime attempted to fetch an external resource');
  const response = new Response(files.get(request.url), {headers:{
    'Content-Type':request.url.endsWith('.json') ? 'application/json' : 'application/javascript',
  }});
  Object.defineProperty(response,'url',{value:request.url});
  return response;
};
initSync({module:readFileSync(new URL(
  '../../../potok-core/packages/core-web/wasm-generated/potok_core_web_runtime_bg.wasm',import.meta.url,
))});

const hash = 'c'.repeat(40);
const context = { type:'tv', title:'Show', tmdbId:42 };
const videos = Array.from({length:12},(_,i)=>({
  id:i, path:`Show/Show.S01E${String(i+1).padStart(2,'0')}.mkv`,length:500+i,
}));
const rd = {id:'R42',hash,status:'downloaded',progress:100,
  files:videos.map(f=>({...f,bytes:f.length,selected:1})),
  links:videos.map(f=>`https://files.invalid/${f.id}`)};
const torbox = {id:123,hash,download_present:true,download_finished:true,
  files:videos.map(f=>({id:f.id,name:f.path,size:f.length}))};
const settings = {
  torrentGoURL:'https://tg.invalid', torrServerURL:'https://private.invalid',
  torrServerUsername:'fixture',torrServerPassword:'fixture-pass',
  torboxApiKey:'fixture-key', realDebridToken:'fixture-token',
  searchSource:'jacred',jacredURL:'https://jacred.invalid',
};
let downloads = 0;
const ok = data => ({status:200,headers:{},data});
const box = data => ok({success:true,error:null,data});
const sign = id => `https://files.invalid/${id}?signed-fixture=${++downloads}`;
function http(req,platform) {
  const url = new URL(req.url.replace(/^potok-direct:/,''));
  if (['api.torbox.app','api.real-debrid.com','private.invalid'].includes(url.hostname)) {
    assert.equal(req.directOnly,true);
    assert.equal(req.url.startsWith('potok-direct:'),platform !== 'androidTv');
  } else {
    assert.ok(!('directOnly' in req));
  }
  const path = url.pathname;
  if (url.hostname==='jacred.invalid') return ok([{title:'Show S01',magnet:`magnet:?xt=urn:btih:${hash}`}]);
  if (url.hostname==='tg.invalid') {
    if (path==='/health') return ok({});
    if (path==='/api/torrents') return ok({hash,items:videos.map(f=>({...f,id:String(f.id+1),sizeBytes:f.length}))});
    if (path.endsWith('/metadata')) return ok({duration:120,tracks:[{type:'subtitle',codec:'ass',relIndex:0}]});
  }
  if (url.hostname==='private.invalid') {
    assert.ok(req.headers.Authorization.startsWith('Basic '));
    if (path==='/echo') return ok('MatriX.152');
    if (path==='/settings') return ok({CacheSize:100});
    if (path==='/torrents') return ok({hash,file_stats:videos.map(f=>({...f,id:f.id+1}))});
  }
  if (url.hostname==='api.torbox.app') {
    if (path.endsWith('/user/me')) return box({id:42});
    if (path.endsWith('/checkcached')) return box([{hash}]);
    if (path.endsWith('/mylist')) return box([torbox]);
    if (path.endsWith('/myitem')) return box(torbox);
    if (path.endsWith('/requestdl')) return box(sign(url.searchParams.get('file_id')));
  }
  if (url.hostname==='api.real-debrid.com') {
    if (path.endsWith('/user')) return ok({type:'premium',premium:123});
    if (path.endsWith('/torrents')) return ok([rd]);
    if (path.endsWith('/info/R42')) return ok(rd);
    if (path.endsWith('/unrestrict/link')) {
      const link = new URLSearchParams(req.body).get('link');
      assert.ok(rd.links.includes(link));
      return ok({download:sign(rd.links.indexOf(link))});
    }
  }
  assert.fail('Unexpected provider request');
}

async function session(platform) {
  const core = new WebCore(false);
  let serial = 0;
  async function run(command) {
    const pending = await core.handle({...command,requestId:`request-${++serial}`});
    let result;
    for (const event of pending) {
      if (event.type==='pluginError') throw Error(`runtime error: ${event.code} ${event.message}`);
      if (event.type==='pluginReady') result=event.pluginInstanceId;
      if (event.type==='invocationResult') result=event.value;
      if (event.type==='pluginLog') assert.ok(!secrets.test(JSON.stringify(event)));
      if (event.type!=='effectRequest' || event.capability==='timers') continue;
      const {pluginInstanceId,effectId,capability,payload} = event;
      let value = null;
      if (capability==='storage') value = settings[payload.key.split('\0').at(-1)] ?? null;
      if (capability==='http-proxy') value = http(payload,platform);
      if (capability==='streams') assert.ok(payload.methods.includes('refreshStreamUrl'));
      pending.push(...await core.handle({type:'resolveEffect',pluginInstanceId,effectId,result:{type:'success',value}}));
    }
    return result;
  }
  await run({type:'install',manifestUrl:'https://bundle.invalid/manifest.json'});
  const pluginInstanceId = await run({type:'start',pluginId,profileId:'smoke',grantedCapabilities:manifest.permissions,
    context:{platform,language:'en',config:{}}});
  assert.ok(pluginInstanceId);
  return {
    invoke: (method,...payload)=>run({type:'invoke',pluginInstanceId,service:`stream:${pluginId}`,method,payload}),
    async close(){ await run({type:'stop',pluginInstanceId}); core.free(); },
  };
}

async function play(client,stream,backend,expectedId) {
  const {episodes} = await client.invoke('getEpisodes',stream,context);
  assert.equal(episodes.length,12);
  const episode = episodes.find(e=>e.id===expectedId);
  assert.ok(episode);
  const before = downloads;
  const info = await client.invoke('getPlaybackInfo',{stream,episode,context,episodes,activeEpisodeId:episode.id});
  assert.deepEqual(info.sourceStream,{backend,hash});
  assert.equal(info.fileIndex,expectedId);
  assert.equal(info.torrentHash,hash);
  if (backend==='torrentgo') {
    assert.equal(info.streamType,'m3u8');
    assert.equal(info.streamUrl,`https://tg.invalid/api/torrents/${hash}/files/6/hls/master.m3u8`);
    assert.equal(info.session.file,'6');
    assert.equal(info.progressId,`${hash}:6`);
    const metadata = await client.invoke('getPlaybackMetadata',stream,episode,context);
    assert.equal(metadata.duration,120);
    assert.equal(metadata.subtitles[0].format,'ass');
  } else {
    assert.equal(info.playlistIndex,3);
    assert.equal(info.playlist.length,9);
    assert.deepEqual(info.playlist.map(e=>e.id),episodes.slice(2,11).map(e=>e.id));
    const current = info.playlist[3];
    assert.equal(current.fileIndex,expectedId);
    assert.equal(current.streamType,'mkv');
    assert.ok(current.streamUrl.startsWith('https://'));
    assert.ok(info.playlist.every((item,i)=>i===3 || (!item.streamUrl && !item.headers)));
    assert.equal(downloads-before,backend==='torrserver'?0:1);
    const next = await client.invoke('refreshStreamUrl',{sourceStream:info.sourceStream,fileIndex:info.playlist[4].fileIndex});
    assert.ok(next.streamUrl.startsWith('https://'));
    const fresh = await client.invoke('refreshStreamUrl',{sourceStream:info.sourceStream,fileIndex:current.fileIndex});
    if (backend==='torrserver') assert.ok(fresh.headers.Authorization.startsWith('Basic '));
    else assert.notEqual(fresh.streamUrl,current.streamUrl);
  }
  const last = buildLastSource({providerId:pluginId,sourceStream:info.sourceStream,streamHash:info.torrentHash,fileIndex:info.fileIndex});
  assert.deepEqual(last,{providerId:pluginId,sourceStream:{backend,hash},streamHash:hash,fileIndex:expectedId});
  assert.ok(!secrets.test(JSON.stringify(last)));
  return JSON.parse(JSON.stringify(last));
}

const saved = [];
const client = await session('web');
for (const [backend,id] of [['torrentgo','6'],['torbox','torbox.5'],['realdebrid','realdebrid.5'],['torrserver','torrserver.6']]) {
  if (backend==='torrentgo') delete settings.torrentBackend;
  else settings.torrentBackend=backend;
  const before=downloads;
  const [stream]=await client.invoke('search',context);
  assert.equal(stream.backend,backend);
  assert.equal(stream.title,'Show S01');
  assert.equal(downloads,before);
  if (backend==='torbox') assert.match(stream.provider,/Cached/);
  if (backend==='realdebrid') assert.match(stream.provider,/Ready in your Real-Debrid account/);
  saved.push(await play(client,stream,backend,id));
  console.log('WebCore web:',backend,'OK');
}
await client.close();
for (const platform of ['web','androidTv']) {
  for (const last of saved) {
    const source = torrentSource(last.sourceStream,last.streamHash);
    settings.torrentBackend = source.backend==='torbox'?'torrentgo':'torbox';
    const fresh = await session(platform);
    const restored = await play(fresh,{...source,title:'Show',magnet:`magnet:?xt=urn:btih:${source.hash}`},source.backend,last.fileIndex);
    assert.deepEqual(restored,last);
    await fresh.close();
    console.log(`WebCore ${platform} context, new instance + changed settings:`,source.backend,'OK');
  }
}
