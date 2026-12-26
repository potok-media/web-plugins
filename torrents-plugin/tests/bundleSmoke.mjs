// Run explicitly with `node tests/bundleSmoke.mjs <isolated bundle directory>`.
// Needs the adjacent locally built Potok Core WASM and the Web history codec.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { initSync, WebCore } from '../../../potok-core/packages/core-web/wasm-generated/potok_core_web_runtime.js';
import { buildLastSource, publicFileSource } from '../../../web/src/utils/lastSource.ts';
import { web } from './fixtures/webPlayback.mjs';
import { reviewedPermissions } from './fixtures/permissions.mjs';

const root = process.argv[2];
assert.ok(root, 'Supply a bundle directory');
const files = new Map(['manifest.json','index.js'].map(file => [
  `https://bundle.invalid/${file}`, readFileSync(join(root,file),'utf8'),
]));
const manifest = JSON.parse(files.get('https://bundle.invalid/manifest.json'));
const pluginId = manifest.id;
assert.equal(pluginId,'potok-torrents');
assert.deepEqual([...manifest.permissions].sort(),[...reviewedPermissions].sort());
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
  id:i, path:i === 5 ? 'Show/Original Name.mkv' : i === 0 ? 'Show/First File.mkv' : `Show/Show.S01E${String(i+1).padStart(2,'0')}.mkv`,length:500+i,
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
function http(req,capability) {
  const url = new URL(req.url.replace(/^potok-direct:/,''));
  if (['api.torbox.app','api.real-debrid.com','private.invalid'].includes(url.hostname)) {
    assert.equal(capability,'http-direct');
    assert.equal(req.directOnly,true);
    assert.ok(req.url.startsWith('potok-direct:'));
  } else {
    assert.equal(capability,'http-proxy');
    assert.ok(!req.url.startsWith('potok-direct:'));
    assert.ok(!secrets.test(JSON.stringify(req)));
    assert.ok(!('directOnly' in req));
  }
  const path = url.pathname;
  if (url.hostname==='jacred.invalid') return ok([{title:'Show S01',magnet:`magnet:?xt=urn:btih:${hash}`,
    createTime:new Date(Date.now()-400*86400000).toISOString()}]);
  if (url.hostname==='tg.invalid') {
    if (path==='/health') return ok({});
    if (path==='/api/torrents') {
      assert.ok(!secrets.test(JSON.stringify(req.body)));
      return ok({hash,items:videos.map(f=>({...f,id:String(f.id+1),sizeBytes:f.length})),
        audioFiles:[{id:15,path:'Original Name.mka'}],subtitleFiles:[{id:16,path:'Original Name.ass'}]});
    }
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

async function session(platform, language='en', grantedCapabilities=reviewedPermissions, storage=settings) {
  const core = new WebCore(false);
  let serial = 0;
  let render;
  let sawRelativeYear = false;
  const playback = [];
  async function run(command) {
    const pending = await core.handle({...command,requestId:`request-${++serial}`});
    let result;
    for (const event of pending) {
      if (event.type.endsWith('Error')) throw Error(`runtime error: ${event.code} ${event.message}`);
      if (event.type==='renderSnapshot' || event.type==='renderPatch') {
        // The settings form displays the configured address. Neither that
        // address nor any private transport fields belong on the page.
        const settingsForm = JSON.stringify(event.target).includes('torrents-search-source');
        const rendered = JSON.stringify(event);
        if (rendered.includes(language==='ru'?'в прошлом году':'last year')) sawRelativeYear = true;
        assert.ok(!secrets.test(settingsForm ? rendered.replaceAll('private.invalid','') : rendered),
          `unexpected private material in ${JSON.stringify(event.target)}`);
        if (event.target.renderScopeId===`slot:${pluginId}`) render = event;
      }
      if (event.type==='pluginReady') result=event.pluginInstanceId;
      if (event.type==='invocationResult') result=event.value;
      if (event.type==='pluginLog') assert.ok(!secrets.test(JSON.stringify(event)));
      if (event.type!=='effectRequest' || event.capability==='timers') continue;
      const {pluginInstanceId,effectId,capability,payload} = event;
      if (capability==='playback' && event.operation==='open') playback.push(payload);
      let value = null;
      if (capability==='storage') value = storage[payload.key.split('\0').at(-1)] ?? null;
      if (capability==='http-proxy' || capability==='http-direct') {
        assert.ok(grantedCapabilities.includes(capability));
        value = http(payload,capability);
      }
      if (capability==='streams') assert.ok(payload.methods.includes('refreshStreamUrl'));
      pending.push(...await core.handle({type:'resolveEffect',pluginInstanceId,effectId,result:{type:'success',value}}));
    }
    return result;
  }
  await run({type:'install',manifestUrl:'https://bundle.invalid/manifest.json'});
  const pluginInstanceId = await run({type:'start',pluginId,profileId:'smoke',grantedCapabilities,
    context:{platform,language,config:{}}});
  assert.ok(pluginInstanceId);
  return {
    invoke: (method,...payload)=>run({type:'invoke',pluginInstanceId,service:`stream:${pluginId}`,method,payload}),
    async selectFile() {
      const media = {titleId:'mal:1',mediaId:'mal:1',type:'series',parts:[{id:'mal:1',title:'Show',videos:[]}]};
      await run({type:'invoke',pluginInstanceId,service:`slot:${pluginId}`,method:'render',payload:[
        {context:{media},streamPage:{version:1,canPlay:true,canReorder:true,returnTo:'/media/tv/1'}},
      ]});
      assert.ok(sawRelativeYear,`Missing localized publication date: ${language}`);
      const event = (nodeId,eventName,payload)=>run({type:'renderEvent',target:render.target,
        generation:render.generation,nodeId,eventName,payload});
      await event('release-0','onClick',null);
      const id = {torrentgo:'6',torbox:'torbox.5',realdebrid:'realdebrid.5',torrserver:'torrserver.6'}[storage.torrentBackend];
      await event('episodes','onPlay',{episode:{id}});
      assert.equal(playback.length,1);
      return playback[0];
    },
    async close(){ await run({type:'stop',pluginInstanceId}); core.free(); },
  };
}

async function play(client,stream,backend,expectedId) {
  const {episodes} = await client.invoke('getEpisodes',stream,context);
  assert.equal(episodes.length,12);
  const episode = episodes.find(e=>e.id===expectedId);
  assert.ok(episode);
  assert.equal(episode.title,'Original Name.mkv');
  assert.equal(episode.resolutionState,'unresolved');
  const before = downloads;
  const info = await client.invoke('getPlaybackInfo',{stream,episode,context,episodes,activeEpisodeId:episode.id});
  assert.deepEqual(info.sourceStream,{backend,hash});
  assert.equal(info.fileIndex,expectedId);
  assert.equal(info.torrentHash,hash);
  const full = backend==='torrentgo' || backend==='torrserver';
  assert.equal(info.playlistIndex,full ? 5 : 3);
  assert.deepEqual(info.playlist.map(e=>e.id),(full ? episodes : episodes.slice(2,11)).map(e=>e.id));
  const current = info.playlist[info.playlistIndex];
  assert.equal(current.progressId,episode.progressId);
  assert.equal(current.episode,undefined);
  assert.equal(current.videoId,undefined);
  assert.equal(current.streamHash,hash);
  assert.deepEqual(info.playbackPolicy,backend==='torrentgo' ? {coWatch:'gateway',numericQueryKeys:['xa','xs']} :
    {refresh:backend==='torrserver'?'same-origin':'https',coWatch:'disabled'});
  if (backend==='torrentgo') {
    assert.equal(info.streamType,'m3u8');
    assert.equal(info.streamUrl,`https://tg.invalid/api/torrents/${hash}/files/6/hls/master.m3u8?xa=15&xs=16`);
    assert.equal(info.session.file,'6');
    assert.equal(info.progressId,`${hash}:6`);
    const metadata = await client.invoke('getPlaybackMetadata',stream,episode,context);
    assert.equal(metadata.duration,120);
    assert.equal(metadata.subtitles[0].format,'ass');
  } else {
    assert.equal(current.fileIndex,expectedId);
    assert.equal(current.streamType,'mkv');
    assert.ok(current.streamUrl.startsWith('https://'));
    assert.ok(info.playlist.every(item=>item===current || (!!item.streamUrl===full && !item.headers)));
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

async function resumeInWeb(client,last,backend) {
  const cursor = web.resumeCursorFromCard({title:'Show',mediaType:'tv',id:42,potokId:'mal:1',
    resume:{lastSource:last,progressSeconds:71,durationSeconds:1200,season:8,episode:3}});
  const media = {type:'series',titleId:'mal:1',mediaId:'mal:1',videoId:'unrelated',
    parts:[{id:'mal:1',title:'Show',isAnime:true,externalIds:{tmdb:'42'},
      videos:[{id:'unrelated',season:8,episode:3}]}]};
  let playback;
  await web.resumeContinueWatching(cursor,{
    loadMedia:async()=>media,
    requestEpisodes:(id,stream,context)=>{
      assert.equal(id,pluginId);
      assert.equal(context.lastSource.fileIndex,last.fileIndex);
      return client.invoke('getEpisodes',stream,context);
    },
    requestPlaybackInfo:(id,args)=>{
      assert.equal(id,pluginId);
      assert.equal(args.activeEpisodeId,last.fileIndex);
      assert.deepEqual(args.lastSource,args.context.lastSource);
      return client.invoke('getPlaybackInfo',args);
    },
    playVideo:info=>{playback=info;},
  });
  assert.equal(playback.startAt,71);
  assert.equal(playback.ownerPluginId,pluginId);
  assert.deepEqual(playback.sourceStream,{backend,hash});
  const item = playback.playlist[playback.playlistIndex];
  assert.equal(item.fileIndex,last.fileIndex);
  assert.equal(item.streamHash,hash);
  assert.equal(item.title,last.fileIndex.endsWith('.0') ? 'First File.mkv' : 'Original Name.mkv');
  for (const key of ['catalog','videoId','episodeId','season','episode']) assert.equal(item[key],undefined,key);
  assert.equal(web.canSyncPlaybackIdentity(web.currentItemIdentity(playback)),false);
  const pid = `${backend==='torrentgo'?'':backend+':'}${hash}:${last.fileIndex}`;
  assert.equal(item.progressId,pid);
  assert.equal(web.playbackStorageKeys(playback).resumeKey,`potok_playback_resume:pid:${encodeURIComponent(pid)}`);
  const gateway = 'https://gateway.invalid';
  assert.equal(web.canShareCoWatchSource(playback,'gateway',gateway),backend==='torrentgo');
  assert.equal(web.canShareCoWatchSource(playback,'guests',gateway,'room'),false);
  const history = buildLastSource({...item,sourceStream:playback.sourceStream,providerId:pluginId});
  assert.deepEqual(history,{providerId:pluginId,sourceStream:{backend,hash},streamHash:hash,fileIndex:last.fileIndex});
  assert.ok(!secrets.test(JSON.stringify(history)));
  assert.equal(web.needsSourceRefresh(playback),backend!=='torrentgo');
  if (backend==='torrentgo') {
    assert.equal(item.session.file,'6');
    assert.match(item.streamUrl,/\/files\/6\/hls\/master\.m3u8\?xa=15&xs=16$/);
    return;
  }
  assert.equal(Boolean(item.headers?.Authorization),backend==='torrserver');
  assert.ok(playback.playlist.every(row=>row===item || (!row.streamUrl && !row.headers)));
  web.ExtensionRegistry.requestPlugin = async (id,method,args)=>{
    assert.equal(id,pluginId);
    assert.equal(method,'STREAM_SOURCE_REFRESH_STREAM_URL');
    assert.deepEqual(args,{sourceStream:{backend,hash},fileIndex:playback.playlist[4].fileIndex});
    const refreshed = await client.invoke('refreshStreamUrl',args);
    assert.equal(refreshed.fileIndex,args.fileIndex);
    assert.equal(refreshed.streamHash,hash);
    return refreshed;
  };
  const {nextItem} = await web.refreshSourceItem(playback,4,new AbortController().signal);
  assert.equal(nextItem.progressId,playback.playlist[4].progressId);
  assert.equal(Boolean(nextItem.headers?.Authorization),backend==='torrserver');
  assert.ok(nextItem.streamUrl && nextItem.streamUrl!==item.streamUrl);
}

// Force a private lookup with one grant missing. No HTTP effect may escape
// the broker, including a retry through the ordinary proxy.
for (const missing of ['http-direct','http-proxy']) {
  // Leave TorrentGo unconfigured so its startup health check cannot cause
  // a proxy denial before the private lookup.
  const limited = await session('web','en',reviewedPermissions.filter(p=>p!==missing),
    {torboxApiKey:settings.torboxApiKey});
  try {
    await assert.rejects(limited.invoke('getEpisodes',{backend:'torbox',hash},context),
      missing==='http-direct' ? /HttpDirect.*not granted/ : /HttpProxy.*not granted/);
    console.log('WebCore denied private lookup without',missing);
  } finally { await limited.close(); }
}

const saved = [];
const client = await session('web');
for (const [backend,id] of [['torrentgo','6'],['torbox','torbox.5'],['realdebrid','realdebrid.5'],['torrserver','torrserver.6']]) {
  settings.torrentBackend=backend;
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
for (const backend of ['torrentgo','torbox','realdebrid','torrserver']) {
  settings.torrentBackend = backend;
  const page = await session('web',backend==='torrentgo'?'ru':'en');
  try {
    const info = await page.selectFile();
    const current = info.playlist[info.playlistIndex];
    assert.equal(current.title,'Original Name.mkv');
    assert.equal(current.videoId,undefined);
    assert.equal(current.episode,undefined);
    assert.equal(current.progressId,info.progressId);
    assert.deepEqual(info.sourceStream,{backend,hash});
    assert.equal(info.playlist.length,backend==='torrentgo'||backend==='torrserver' ? 12 : 9);
    console.log('WebCore page → unknown file:',backend,'OK');
  } finally { await page.close(); }
}
for (const platform of ['web','androidTv']) {
  for (const last of saved) {
    const source = publicFileSource(last.sourceStream,last.streamHash);
    settings.torrentBackend = source.backend==='torbox'?'torrentgo':'torbox';
    const fresh = await session(platform);
    await resumeInWeb(fresh,last,source.backend);
    if (['torbox','realdebrid'].includes(source.backend)) {
      await resumeInWeb(fresh,{...last,fileIndex:`${source.backend}.0`},source.backend);
    }
    if (source.backend==='torrentgo') {
      await resumeInWeb(fresh,{...last,sourceStream:undefined},source.backend);
      await resumeInWeb(fresh,{...last,streamHash:undefined,sourceStream:{
        magnet:`magnet:?xt=urn:btih:${hash}&tr=https://private.invalid/fixture-token`,
      }},source.backend);
      await resumeInWeb(fresh,{...last,streamHash:undefined,sourceStream:{
        url:`https://private.invalid/api/torrents/${hash}/files/6/hls/master.m3u8?token=fixture-token`,
      }},source.backend);
    }
    const restored = await play(fresh,{...source,title:'Show',magnet:`magnet:?xt=urn:btih:${source.hash}`},source.backend,last.fileIndex);
    assert.deepEqual(restored,last);
    await fresh.close();
    console.log(`WebCore ${platform} context, new instance + changed settings:`,source.backend,'OK');
  }
}
