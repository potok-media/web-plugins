import assert from 'node:assert/strict';
import test from 'node:test';
import { PotokSDK } from './fixtures/sdk.mjs';
import { search } from '../data/search.js';
import { getEpisodes } from '../data/episodes.js';
import { getPlaybackInfo, refreshStreamUrl } from '../data/playback.js';
import { cleanHash } from '../utils/hash.js';
import { get, post } from '../utils/http.js';
import { checkConnection } from '../utils/status.js';
import { TorrentParser } from '../utils/parser.js';

const hash = 'a'.repeat(40);
const context = { title:'Show', type:'tv', tmdbId:42 };
const release = { title:'Show S01', magnet:`magnet:?xt=urn:btih:${hash}&tr=https://private.test/passkey` };
const sdk = (data, status = 200) => ({ status, data:JSON.stringify(data) });
const tb = data => sdk({success:true, data, error:null});
const signed = 'https://cdn.test/signed?signature=temporary';

function transport(torrentBackend, handle, rows = [release]) {
  const config = {
    torrentBackend, searchSource:'jacred', jacredURL:'https://jacred.invalid',
    torboxApiKey:'dummy-key', realDebridToken:'dummy-token',
    torrServerURL:'https://private.test', torrServerUsername:'test', torrServerPassword:'pass',
  };
  PotokSDK.storage.local.getItem = async key => config[key] ?? null;
  const calls = [];
  PotokSDK.http.request = async req => {
    const url = req.url.replace(/^potok-direct:/,'');
    calls.push({...req,url,rawUrl:req.url});
    if (url.startsWith('https://search.test/')) return sdk({});
    if (url.startsWith('https://jacred.invalid/')) return sdk(rows);
    return handle(new URL(url,'https://host.test'), req);
  };
  return calls;
}

test('JacRed displays and parses the same nonblank title even without types', async () => {
  const rows = [{title:'',name:'Show S02'}, {title:'   ',name:' Show S03 '}, {}, {title:'  Show S04 ',name:'ignored'}];
  transport('torrentgo',()=>assert.fail(),rows.map((row,i)=>({...row,magnet:`magnet:?xt=urn:btih:${String(i).repeat(40)}`})));
  const results = await search(context);
  assert.deepEqual(results.map(r=>[r.title,r.season]),[['Show S02',2],['Show S03',3],['',undefined],['Show S04',4]]);
  assert.equal(results[2].hash,'2'.repeat(40));
});

test('JacRed partial parse to Real-Debrid: lone unknown file zero plays and refreshes by ID', async t => {
  t.mock.method(TorrentParser,'extractSeasonEpisode',()=>null);
  t.mock.method(TorrentParser,'extractQualityTags',()=>{throw new Error('quality');});
  const hash = 'd'.repeat(40);
  const task = {id:'T0',hash,status:'downloaded',progress:100,links:['https://real-debrid.com/d/zero']};
  transport('realdebrid',url=>{
    if (url.pathname.endsWith('/torrents')) return sdk([task]);
    if (url.pathname.endsWith('/info/T0')) return sdk({...task,files:[{id:0,path:'/Original.mkv',bytes:50,selected:1}]});
    if (url.pathname.endsWith('/unrestrict/link')) return sdk({download:signed,filesize:50});
    throw new Error('unexpected URL');
  },[{magnet:`magnet:?xt=urn:btih:${hash}`,title:'Opaque'}]);
  const [stream] = await search(context);
  const {episodes} = await getEpisodes(stream,context);
  const info = await getPlaybackInfo({stream,episodes,context});
  assert.equal(info.fileIndex,'realdebrid.0');
  assert.equal(info.playlist[0].title,'Original.mkv');
  assert.equal(info.playlist[0].episode,undefined);
  assert.equal(info.playlist[0].streamUrl,signed);
  assert.deepEqual(info.sourceStream,{backend:'realdebrid',hash});
  assert.equal((await refreshStreamUrl(info)).streamUrl,signed);
});

test('TorBox: cache-only multipart after selection, files and fresh links preserve index zero', async () => {
  const task = { id:42, hash, download_present:true, download_finished:true, files:[
    {id:3,name:'note.txt',size:3}, {id:0,name:'Show.S01E01.mkv',size:40}, {id:1,name:'Show.S01E02.mkv',size:20},
  ] };
  let downloads = 0;
  const calls = transport('torbox', url => {
    switch (url.pathname.split('/').pop()) {
      case 'checkcached': return tb([{hash}]);
      case 'mylist': return tb([]);
      case 'createtorrent': return tb({ hash,torrent_id:42,details:task });
      case 'requestdl': return tb(`${signed}${++downloads}`);
      default: throw new Error('unexpected URL');
    }
  });
  const [stream] = await search(context);
  assert.match(stream.provider,/cache\.cached/);
  assert.equal(calls.length,2);
  assert.equal('directOnly' in calls[0],false);
  assert.equal(calls[1].directOnly,true);
  assert.match(calls[1].rawUrl,/^potok-direct:https:\/\/api\.torbox\.app\//);
  const [{episodes},again] = await Promise.all([getEpisodes(stream,context),getEpisodes(stream,context)]);
  assert.deepEqual(episodes,again.episodes);
  assert.equal(episodes.length,2);
  assert.equal(downloads,0);
  const adds = calls.filter(r=>r.url.endsWith('/createtorrent'));
  assert.equal(adds.length,1);
  const add = adds[0];
  assert.equal(add.timeoutMs,15000);
  assert.match(add.headers['Content-Type'],/^multipart\/form-data; boundary=/);
  assert.match(add.body,/^--.*\r\nContent-Disposition:/);
  assert.match(add.body,/name="add_only_if_cached"\r\n\r\ntrue\r\n/);
  assert.doesNotMatch(add.body,/passkey/);
  const info = await getPlaybackInfo({stream,context,episodes,episode:episodes[0]});
  assert.equal(episodes[0].id,'torbox.0');
  assert.equal(info.playlist[0].streamUrl,signed+'1');
  assert.equal(info.playlist[0].streamType,'mkv');
  assert.equal(info.playlist[1].streamUrl,'');
  assert.equal(new URL(calls.at(-1).url).searchParams.get('file_id'),'0');
  assert.deepEqual(info.sourceStream,{backend:'torbox',hash});
  const refreshed = await refreshStreamUrl({sourceStream:info.sourceStream,fileIndex:info.fileIndex});
  assert.equal(refreshed.streamUrl,signed+'2');
  assert.equal(calls.filter(r=>r.url.endsWith('/createtorrent')).length,1);
  assert.ok(calls.every(r=>!r.url.includes('/api/proxy')));
});

test('Real-Debrid: one personal scan for the search, linkless and missing tasks unknown, form only for active file',async()=>{
  const link='https://real-debrid.com/d/one';
  const task = {id:'T1',hash,status:'downloaded',progress:100,links:[link]};
  const rows = [release,...Array.from({length:105},(_,i)=>({
    title:`Show ${i}`,magnet:`magnet:?xt=urn:btih:${i.toString(16).padStart(40,'0')}`,
  }))];
  const calls = transport('realdebrid',url=>{
    if (url.pathname.endsWith('/torrents')) return sdk([task,{...task,id:'T2',hash:'0'.repeat(40),links:[]}]);
    if (url.pathname.endsWith('/info/T1')) return sdk({...task,files:[{id:0,path:'/Show.S01E01.mkv',bytes:50,selected:1}]});
    if (url.pathname.endsWith('/unrestrict/link')) return sdk({download:signed,filesize:50});
    throw new Error('unexpected URL');
  },rows);
  const results = await search(context);
  assert.equal(results.length,106);
  assert.match(results[0].provider,/cache\.accountReady/);
  assert.ok(results.slice(1).every(row=>row.provider.includes('cache.accountUnknown')));
  assert.equal(calls.length,2);
  const stream=results[0];
  const {episodes} = await getEpisodes(stream,context);
  const info = await getPlaybackInfo({stream,episode:episodes[0],episodes,context});
  assert.equal(info.fileIndex,'realdebrid.0');
  assert.equal(info.playlist[0].streamUrl,signed);
  assert.deepEqual(info.sourceStream,{backend:'realdebrid',hash});
  assert.deepEqual(calls.filter(req=>req.method==='POST').map(req=>req.body),['link=https%3A%2F%2Freal-debrid.com%2Fd%2Fone']);
  assert.equal(calls.at(-1).headers['Content-Type'],'application/x-www-form-urlencoded');
  assert.match(calls.at(-1).rawUrl,/^potok-direct:https:\/\/api\.real-debrid\.com\//);
});

test('TorrServer: preserve actual sorted ID and Basic auth, resume by hash on another device',async()=>{
  const calls = transport('torrserver',()=>sdk({hash,file_stats:[{id:9,path:'Show/Show.S01E01.mkv',length:80}]}));
  const [stream] = await search(context);
  assert.ok(!calls.some(r=>r.url.endsWith('/torrents')));
  const {episodes} = await getEpisodes(stream,context);
  const add = calls.find(r=>r.url.endsWith('/torrents'));
  assert.deepEqual(add.body,{action:'add',link:release.magnet,title:'[potok.rip] Show',save_to_db:true});
  const info = await getPlaybackInfo({stream,episode:episodes[0],episodes,context});
  assert.equal(info.fileIndex,'torrserver.9');
  const item = info.playlist[0];
  assert.match(item.streamUrl,/index=9&play/);
  assert.equal(item.headers.Authorization,'Basic dGVzdDpwYXNz');
  assert.deepEqual(info.sourceStream,{backend:'torrserver',hash});
  assert.equal(calls.filter(r=>r.url.endsWith('/torrents')).length,1);
  assert.ok(calls.some(r=>r.rawUrl==='potok-direct:https://private.test/torrents'));
  assert.doesNotMatch(JSON.stringify(episodes),/private\.test|passkey|Basic/);
  const next = transport('torbox',()=>sdk({hash,file_stats:[{id:9,path:'Show/Show.S01E01.mkv',length:80}]}));
  const original=PotokSDK.storage.local.getItem;
  PotokSDK.storage.local.getItem = async key=>key==='torrServerURL'?'https://second.test':original(key);
  const restored = await getEpisodes({...info.sourceStream,title:'Show'},context);
  assert.equal(restored.episodes[0].id,item.id);
  assert.equal(next.find(r=>r.url.endsWith('/torrents')).url,'https://second.test/torrents');
  assert.equal(next.find(r=>r.url.endsWith('/torrents')).body.title,'[potok.rip] Show');
});

test('TorrServer: movie title falls back to release name without repeating the prefix',async()=>{
  const hash = '12'.repeat(20);
  const calls = transport('torrserver',()=>sdk({hash,file_stats:[{id:1,path:'Movie.mkv'}]}));
  const movie = {title:' ',type:'movie',tmdbId:123};
  const stream = {hash,title:'  [potok.rip] Дюна  '};
  await getEpisodes(stream,movie);
  await getEpisodes(stream,movie);
  const adds = calls.filter(r=>r.url.endsWith('/torrents'));
  assert.equal(adds.length,1);
  assert.equal(adds[0].body.title,'[potok.rip] Дюна');
});

test('legacy history with only a public hash stays on TorrentGo after backend switch',async()=>{
  const calls = transport('torbox',url=>{
    assert.equal(url.host,'torrent.test');
    return sdk({hash,items:[{id:'18',path:'Movie.mkv'}]});
  });
  const stream = {title:'Movie',hash};
  const resumeContext = {...context,lastSource:{streamHash:hash,fileIndex:'18'}};
  const {episodes} = await getEpisodes(stream,resumeContext);
  const info = await getPlaybackInfo({stream,context:resumeContext,episodes,activeEpisodeId:'18'});
  assert.deepEqual(info.sourceStream,{backend:'torrentgo',hash});
  assert.equal(info.progressId,`${hash}:18`);
  assert.equal(calls.length,2);
  const conflict = {...resumeContext,lastSource:{streamHash:'f'.repeat(40),fileIndex:'18'}};
  await assert.rejects(getEpisodes(stream,conflict));
  assert.equal(calls.length,2);
});

test('resume rejects conflicting legacy identities before contacting an engine',async()=>{
  const calls = transport('torrentgo',()=>sdk({hash,items:[{id:2,path:'Movie.mkv'}]}));
  const other = 'e'.repeat(40);
  for (const stream of [
    {magnet:`magnet:?xt=urn:btih:${other}`},
    {url:`https://private.test/api/torrents/${other}/files/2/hls/master.m3u8`},
    {backend:'torrentgo',torrentBackend:'torbox',hash},
  ]) {
    await assert.rejects(getEpisodes(stream,{...context,lastSource:{streamHash:hash,sourceStream:stream,fileIndex:'2'}}));
  }
  assert.equal(calls.length,0);
});

test('JacRed, overrides, TorrentGo and relative SDK calls preserve host routing', async()=>{
  const calls = transport('torrentgo',()=>sdk({hash,items:[{id:'1',path:'Show.S01E01.mkv'}]}));
  const [stream]=await search(context);
  await getEpisodes(stream,context);
  await get('/api/catalog');
  await post('/api/catalog', {item:1});
  assert.deepEqual(calls.map(r=>r.rawUrl),[
    'https://jacred.invalid/api/v1.0/torrents?search=Show',
    'https://torrent.test/api/torrents',
    `https://search.test/api/v1/torrents/overrides/${hash}`,
    '/api/catalog','/api/catalog',
  ]);
  assert.ok(calls.every(r=>!('directOnly' in r)));
});

test('without an account key, server auth errors warn during search and block inspection',async()=>{
  const calls = transport('realdebrid',()=>sdk({},401));
  const original = PotokSDK.storage.local.getItem;
  PotokSDK.storage.local.getItem = async key=>key==='realDebridToken'?'':original(key);
  const warnings=[];
  const rows=await search(context,undefined,e=>warnings.push(e));
  assert.equal(rows.length,1);
  assert.equal(warnings[0].reason,'auth');
  await assert.rejects(getEpisodes(release,context),{service:'realdebrid',reason:'auth',status:401});
  assert.ok(calls.every(req=>!Object.hasOwn(req.headers || {},'Authorization')));
});

test('cache warning and inspection preserve safe service errors',async()=>{
  for (const [service,status,reason] of [['realdebrid',401,'auth'],['torbox',429,'limit'],['torrserver',502,'http']]) {
    transport(service,()=>sdk({error:'dummy-secret'},status),[{...release,magnet:`magnet:?xt=urn:btih:${'c'.repeat(40)}`}]);
    const warnings=[];
    const [stream]=await search(context,undefined,e=>warnings.push(e));
    if (service!=='torrserver') {
      assert.deepEqual(warnings.map(e=>[e.service,e.reason,e.status]),[[service,reason,status]]);
      assert.doesNotMatch(warnings[0].stack+JSON.stringify(warnings),/dummy|private/);
    }
    await assert.rejects(getEpisodes(stream,context),{service,reason,status});
  }
});

test('denied direct requests have a specific permission error',async()=>{
  transport('torbox',()=>{throw new Error('http-direct denied dummy-secret');});
  await assert.rejects(getEpisodes({hash:'9'.repeat(40)},context),{service:'torbox',reason:'permission'});
});

test('missing http-direct permission stops private requests before transport',async t=>{
  const runtime=PotokSDK.runtime.context;
  const previous=runtime.permissions;
  t.after(()=>{runtime.permissions=previous;});
  runtime.permissions=['http-proxy'];
  const calls=transport('torbox',()=>tb([]));
  await assert.rejects(getEpisodes({hash:'7'.repeat(40)},context),{service:'torbox',reason:'permission'});
  assert.deepEqual(calls,[]);
});

test('HTTP status in SDK exceptions is preserved without the request URL',async()=>{
  for (const service of ['torbox','realdebrid','torrserver','torrentgo']) {
    transport(service,()=>{throw new Error('HTTP 403 https://private.test/dummy-secret');});
    await assert.rejects(getEpisodes({hash:'8'.repeat(40)},context),error=>{
      assert.deepEqual([error.service,error.reason,error.status],[service,'auth',403]);
      assert.doesNotMatch(error.stack+JSON.stringify(error),/private|dummy/);
      return true;
    });
  }
});

test('malformed or mismatched identities cannot start tasks or ask for overrides',async()=>{
  const calls = transport('torbox',()=>sdk({}));
  await assert.rejects(getEpisodes({...release,hash:'b'.repeat(40)},context));
  await assert.rejects(getEpisodes({title:'No hash',url:'https://private.test/?signed=secret'},context));
  await assert.rejects(refreshStreamUrl({sourceStream:{backend:'torbox',hash},fileIndex:'torbox.?signed=secret'}));
  assert.deepEqual(calls,[]);
});

test('refresh cannot create a new task from an uninspected descriptor',async()=>{
  const calls = transport('torbox',()=>tb([]));
  await assert.rejects(refreshStreamUrl({sourceStream:{backend:'torbox',hash:'d'.repeat(40)},fileIndex:'torbox.0'}));
  assert.deepEqual(calls,[]);
});

test('a late refresh cannot send an old session to a different account',async()=>{
  const localHash='e'.repeat(40);
  const calls=transport('torrserver',()=>sdk({hash:localHash,file_stats:[{id:2,path:'file.mkv',length:5}]}));
  const sourceStream={backend:'torrserver',hash:localHash};
  const {episodes}=await getEpisodes(sourceStream,context);
  const original=PotokSDK.storage.local.getItem;
  PotokSDK.storage.local.getItem = async key=>key==='torrServerURL'?'https://other.test':original(key);
  await assert.rejects(refreshStreamUrl({sourceStream,fileIndex:episodes[0].id}));
  assert.ok(calls.every(r=>!r.url.includes('other.test')));
});

test('BTIH accepts both BEP 9 encodings and rejects GUIDs, URLs and unrelated xt values',()=>{
  assert.equal(cleanHash(`magnet:?xt=urn:btmh:1220${hash}&xt=urn:btih:${'V'.repeat(32)}`),'ad6b5ad6b5ad6b5ad6b5ad6b5ad6b5ad6b5ad6b5');
  for (const id of ['https://private.test/?token=key','7c4c51d2-51b2-48a4-af16-068abb62fcc7',`magnet:?xt=urn:btmh:${hash}`])
    assert.equal(cleanHash(id),'');
});

test('denied direct HTTP never retries a private request via proxy',async t=>{
  t.after(()=>delete PotokSDK.platform);
  for (const current of ['androidTv','web']) {
    PotokSDK.platform = {current};
    for (const backend of ['torbox','realdebrid','torrserver']) {
      const calls = transport(backend,()=>{throw Error('http-direct denied');});
      assert.equal((await checkConnection()).online,false);
      assert.deepEqual(calls.map(request=>request.directOnly),[true]);
    }
  }
});

test('only androidTv receives plain HTTPS; Web and unknown platforms fail closed on old hosts',async t=>{
  t.after(()=>delete PotokSDK.platform);
  for (const current of ['androidTv','web','unknown',undefined]) {
    PotokSDK.platform = { current };
    const calls = transport('torbox',()=>tb({id:42}));
    assert.equal((await checkConnection()).online,true);
    assert.equal(calls.length,1);
    assert.equal(calls[0].rawUrl,(current==='androidTv'?'':'potok-direct:')+'https://api.torbox.app/v1/api/user/me');
    assert.equal(calls[0].directOnly,true);
  }
});

test('androidTv disallows cleartext TorrServer and never replays Basic credentials on redirects',async t=>{
  PotokSDK.platform = { current:'androidTv' };
  t.after(()=>delete PotokSDK.platform);
  const calls = transport('torrserver',()=>({status:307,headers:{Location:'https://other.invalid/'},data:''}));
  const original=PotokSDK.storage.local.getItem;
  for (const address of ['http://192.168.10.3:8090','192.168.10.3:8090']) {
    PotokSDK.storage.local.getItem = async key=>key==='torrServerURL'?address:original(key);
    assert.equal((await checkConnection()).online,false);
    assert.equal(calls.length,0);
  }
  PotokSDK.storage.local.getItem=original;
  assert.equal((await checkConnection()).online,false);
  assert.deepEqual(calls.map(r=>r.rawUrl),['https://private.test/echo']);
  assert.equal(calls[0].directOnly,true);
});
