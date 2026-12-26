// node tests/jacredRouteWasm.mjs <isolated bundle directory>
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {buildSync} from '../../../web/node_modules/esbuild/lib/main.js';
import {initSync,WebCore} from '../../../potok-core/packages/core-web/dist/wasm/potok_core_web_runtime.js';
import {reviewedPermissions} from './fixtures/permissions.mjs';

const root = process.argv[2];
const base = 'https://bundle.invalid';
const files = new Map(['manifest.json','index.js'].map(name=>[`${base}/${name}`,readFileSync(join(root,name),'utf8')]));
const manifest = JSON.parse(files.get(`${base}/manifest.json`));
const pluginId = manifest.id;
const secret = 'offline-only-fixture';
const title = 'Тетрадь смерти';
const id = 'mal:1535';
const src = fileURLToPath(new URL('../../../web/src/',import.meta.url));
const memory = new Map();
Object.defineProperty(globalThis,'localStorage',{value:{
  get length(){return memory.size;}, key:i=>[...memory.keys()][i],
  getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,v),removeItem:k=>memory.delete(k),
}});
globalThis.fetch = async ()=>{throw Error('Network disabled');};
const script = buildSync({stdin:{resolveDir:src,contents:`
  export * from './modules/extensions/pages/streamRoute';
  export * from './utils/extensions/potokCore/corePluginStorage';
  export * from './utils/extensions/potokCore/corePluginProfileConfig';
  export * from './utils/extensions/potokCore/permissionUpgrade';
  export * from './utils/extensions/potokCore/corePluginCapabilities';
  export {handleHttpProxyRequest} from './utils/extensions/httpProxyHelper';
  export {RenderSessionStore} from '../node_modules/@potok/plugin-core-web/dist/render-session-store.js';
`},alias:{'@':src},define:{'import.meta.env':'{"VITE_DEFAULT_BFF_URL":"https://gateway.invalid"}',
  'import.meta.url':JSON.stringify(import.meta.url)},bundle:true,format:'esm',write:false}).outputFiles[0].contents;
const web = await import('data:text/javascript;base64,'+Buffer.from(script).toString('base64'));
globalThis.window = globalThis;
globalThis.location = new URL('https://app.invalid');
initSync({module:readFileSync(new URL('../../../potok-core/packages/core-web/dist/wasm/potok_core_web_runtime_bg.wasm',import.meta.url))});
const query = web.streamQuery('tv','13916',Object.fromEntries(new URLSearchParams('titleId=mal%3A1535&mediaId=mal%3A1535')));
const media = {titleId:id,mediaId:id,type:'series',parts:[{id,title,mediaType:'series',isAnime:true,
  externalIds:{tmdb:'13916',mal:'1535'},videos:[]}]};
const context = web.verifiedStreamContext(query,media);
assert.throws(()=>web.verifiedStreamContext(query,{...media,parts:[{...media.parts[0],externalIds:{}}]}));
const streamPage = web.streamPageAccess('/media/series/mal%3A1535?g=mal%3A1535',null,false,false,true);
const ready = {query:{...query,q:title},context,media:context.media,mediaType:'tv',mediaId:13916,streamPage,loadingMediaDetails:false};
const pending = {query:{...query,q:''},streamPage,loadingMediaDetails:true};
const ok = value=>({type:'success',value});
const nodes = n=>[n,...(n.children||[]).flatMap(nodes)];

async function check({settings={},mode,expected='direct',failure=false,setup=false}) {
  memory.clear();
  const profileId = 'offline';
  const key = name=>`${profileId}\0${pluginId}\0${name}`;
  for (const [k,v] of Object.entries(settings)) web.writeCorePluginStorage(key(k),v);
  const core = new WebCore(false);
  const store = new web.RenderSessionStore();
  const sources = [], pages = [], http = [], timers = [];
  let serial=0,pluginInstanceId,session,held,unsafe=false;
  const saved = {id:pluginId,url:base,enabled:true,manifest:{...manifest,permissions:reviewedPermissions}};
  const restricted = mode==='restricted'||mode==='restricted-picker';
  const extension = mode==='decline'||restricted?saved:web.afterConsent(saved);
  const grants = web.resolveGrantedCapabilities({manifestUrl:`${base}/manifest.json`,
    approvedPermissions:web.approvedPermissions(extension),installedPermissions:manifest.permissions});
  const config = mode==='no-profile'?{}:web.buildPluginConfigPayload(extension,web.getScopedLocalStorage(pluginId,profileId));
  globalThis.fetch = async (input,opts)=>{
    const url = new URL(input.url??input);
    if (files.has(url.href)) return Object.defineProperty(new Response(files.get(url.href)),'url',{value:url.href});
    const token = new Headers(opts.headers).get('x-api-key');
    if (url.href.includes(secret) && url.hostname!=='jackett.invalid') unsafe=true;
    if (url.pathname.endsWith('/health')) return new Response('{}');
    if (mode==='multiple') {
      if (opts.redirect!=='error' || opts.credentials!=='omit') unsafe=true;
      if (url.hostname==='prowlarr.invalid') {
        if (token!==secret || url.searchParams.get('query')!==title || url.searchParams.get('indexerIds')!=='-2') unsafe=true;
        http.push('prowlarr');
        return Response.json([{title,infoHash:'a'.repeat(40)}]);
      }
      if (url.hostname==='jackett.invalid') {
        if (url.searchParams.get('apikey')!==secret || url.searchParams.get('q')!==title) unsafe=true;
        http.push('jackett');
        return new Response(`<rss><channel><item><title>${title}</title><torznab:attr name="infohash" value="${'a'.repeat(40)}"/></item></channel></rss>`);
      }
      if (url.hostname==='jacred.invalid') {
        http.push('jacred');
        return new Response(secret,{status:403});
      }
    }
    if (!['jacred.invalid','legacy.invalid'].includes(url.hostname) ||
        url.pathname!=='/api/v1.0/torrents' || url.searchParams.get('search')!==title || opts.method!=='GET') unsafe=true;
    if (token && (token!==secret || opts.redirect!=='error' || opts.credentials!=='omit')) unsafe=true;
    http.push(token?'direct':'public');
    return failure ? new Response(secret,{status:403}) : Response.json([{title,magnet:`magnet:?xt=urn:btih:${'b'.repeat(40)}`}]);
  };
  const resolve = (e,result)=>({type:'resolveEffect',pluginInstanceId:e.pluginInstanceId,effectId:e.effectId,result});
  async function send(command) {
    const requestId = `route-${++serial}`;
    const queue = await core.handle({...command,requestId});
    let response;
    for (const e of queue) {
      if (e.type!=='effectRequest' && JSON.stringify(e).includes(secret)) unsafe=true;
      if (e.type.endsWith('Error')) {
        if (mode==='restricted-picker' && command.method==='search' && e.requestId===requestId) {
          response='denied';
          continue;
        }
        throw Error(`Core ${e.code}`);
      }
      if (e.type==='pluginReady') pluginInstanceId=e.pluginInstanceId;
      if (e.type==='invocationResult') response=e.value;
      if (e.type==='renderSnapshot'||e.type==='renderPatch') {
        const next=store.consume(e);
        if (e.target.renderScopeId===`slot:${pluginId}`) session=next;
      }
      if (e.type!=='effectRequest') continue;
      const {capability,operation,payload}=e;
      let result=ok(null);
      if (capability==='streams') {
        sources.push({...payload,pluginId});
        if (mode==='registration') assert.ok(web.resolveStreamRoute(pluginId,'tv',sources,pages).page);
      }
      if (capability==='slots' && payload.slotName==='extension-page') pages.push({pluginId,contribution:payload});
      if (capability==='timers') { timers.push(e); continue; }
      if (capability==='custom-css' && mode==='css') continue;
      if (capability==='storage') {
        if (operation==='get') result=ok(web.readCorePluginStorage(payload.key));
        if (operation==='set') web.writeCorePluginStorage(payload.key,payload.value);
        if (operation==='remove') web.removeCorePluginStorage(payload.key);
      }
      if (capability.startsWith('http-')) {
        if (mode==='timeout' && payload.url.includes('/api/v1.0/')) { held=e; continue; }
        let status;
        const sink = {
          response(code,body,error) {
            result=error||code!==200?{type:'failure',code:'HTTP',message:`HTTP ${code}`}:
              ok({status:code,data:body.startsWith('<')?body:JSON.parse(body),headers:{}});
          },
          streamStart(code){status=code;},streamChunk(){},streamDone(){result=ok({status,data:null,headers:{}});},
        };
        await web.handleHttpProxyRequest({...payload,requestId:e.effectId,directEffect:capability==='http-direct',
          stream:operation==='stream'},grants,sink,{gatewayURL:'https://gateway.invalid'},pluginId);
      }
      queue.push(...await core.handle(resolve(e,result)));
    }
    return response;
  }
  try {
    await send({type:'install',manifestUrl:`${base}/manifest.json`});
    const upgrade = web.detectPermissionUpgrade({...extension,manifest:{...manifest,permissions:grants}},manifest);
    if (mode==='decline') {
      assert.deepEqual(upgrade.missingPermissions,['http-direct']);
      const [declined] = web.resolvePermissionUpgrade([extension],upgrade,false);
      assert.ok(!web.approvedPermissions(declined).includes('http-direct'));
      assert.equal(http.length,0);
      return;
    }
    // A legacy/partial host can start the provider with proxy permission alone.
    if (!restricted) assert.equal(upgrade,null);
    await send({type:'start',pluginId,profileId,grantedCapabilities:grants,context:{language:'ru',permissions:grants,config}});
    const {source,page} = web.resolveStreamRoute(pluginId,query.type,sources,pages);
    assert.equal(source.id,pluginId);
    assert.equal(page.contribution.id,pluginId);
    const invoke = (service,method,props)=>send({type:'invoke',pluginInstanceId,service,method,payload:[props]});
    const render = props=>invoke(`slot:${page.contribution.id}`,'render',props);
    if (mode==='picker'||mode==='restricted-picker') {
      const rows = await invoke(`stream:${source.id}`,'search',context);
      if (restricted) assert.ok(rows==='denied','missing terminal response for search request');
      else assert.equal(rows.length,1);
    } else if (mode==='standalone') {
      await render({query:{},streamPage});
      assert.ok(nodes(session.tree).some(n=>n.id==='setup'));
      assert.ok(nodes(session.tree).some(n=>n.props?.text?.includes('Перед началом работы')));
    } else {
      await render(pending);
      assert.equal(http.length,0);
      if (mode==='cancel') {
        assert.ok(session);
        await send({type:'renderEvent',target:session.target,generation:session.generation,nodeId:'refresh',eventName:'onClick',payload:null});
        await render(ready);
        assert.equal(http.length,0);
        return;
      }
      const props = mode==='timeout'?{...ready,streamPage:{...streamPage,searchStartedAt:Date.now()-95000}}:ready;
      await render(props);
      await render(props);
      if (mode==='timeout') {
        assert.ok(held);
        await send(resolve(timers.find(t=>t.payload.delayMs===1000),ok(null)));
        assert.ok(nodes(session.tree).some(n=>n.id==='retry'),'no retry after deadline');
        await send(resolve(held,ok({status:200,data:[{title}],headers:{}})));
      }
      const {tree}=session;
      assert.ok(!nodes(tree).some(n=>n.props?.className==='stream-skeleton-row'),'search never completed');
      assert.equal(nodes(tree).some(n=>n.id==='retry'),failure);
      if (restricted) assert.ok(nodes(tree).some(n=>n.props?.text?.includes('прямые запросы')));
      assert.equal(nodes(tree).some(n=>n.id==='setup'),setup);
      if (!failure && !setup) assert.ok(nodes(tree).some(n=>n.id==='release-0'));
      if (mode==='multiple') {
        assert.ok(!nodes(tree).some(n=>n.id==='release-1'));
        assert.ok(nodes(tree).some(n=>n.type==='Alert' && /JacRed.*403/.test(n.props.text)));
      }
    }
    assert.equal(unsafe,false);
    if (mode==='multiple') assert.deepEqual(http.sort(),['jackett','jacred','prowlarr']);
    else assert.deepEqual(http,expected?[expected]:[]);
    if (settings.jacredUrl) assert.equal(web.readCorePluginStorage(key('jacredURL')),settings.jacredUrl);
  } finally { core.free(); }
}

const player = {torrentBackend:'torrentgo',torrentGoURL:'https://player.invalid'};
const auth = {...player,jacredURL:'https://jacred.invalid',jacredApiKey:secret};
for (const [name,args] of Object.entries({
  'multiple sources, duplicate hash and partial outage':{mode:'multiple',settings:{...player,
    torrentSearchSources:JSON.stringify(['jacred','prowlarr','jackett'].map(type=>({
      type,url:`https://${type}.invalid`,apiKey:secret,enabled:true,
    }))) }},
  'MAL catalog → JacRed':{settings:auth},
  'page ready when source appears':{mode:'registration',settings:auth},
  'picker RPC':{mode:'picker',settings:auth},
  'legacy URL':{settings:{...player,jacredApiKey:secret,jacredUrl:'https://legacy.invalid'}},
  'removed source never queried':{settings:{...auth,searchSource:'potok',searchEngineURL:'https://search.invalid'},expected:null,setup:true},
  'empty key':{settings:{...auth,jacredApiKey:''},expected:'public'},
  'declined upgrade':{mode:'decline',settings:auth},
  'partial grants':{mode:'restricted',settings:auth,expected:null,failure:true},
  'partial grants picker RPC':{mode:'restricted-picker',settings:auth,expected:null},
  'cancel before catalog returns':{mode:'cancel',settings:auth,expected:null},
  'HTTP error':{settings:auth,failure:true},
  'empty source':{settings:{...auth,searchSource:''}},
  'invalid source':{settings:{...auth,searchSource:'obsolete'}},
  'empty endpoint':{settings:{...player,jacredURL:''},expected:null,setup:true},
  'unbound key':{settings:{...auth,jacredURL:''},expected:null,setup:true},
  'no profile defaults':{mode:'no-profile',expected:null,setup:true},
  'opening plugin without media before setup':{mode:'standalone',expected:null},
  'delayed CSS':{mode:'css',settings:auth},
  'expired search':{mode:'timeout',settings:auth,expected:null,failure:true},
})) {
  try { await check(args); console.log('OK',name); }
  catch(error) {
    console.error('FAIL',name,error.name,error.stack.split('\n').filter(l=>l.includes('at ')&&l.includes('jacredRouteWasm.mjs')).map(l=>l.match(/mjs:(\d+)/)?.[1]));
    process.exitCode=1;
  }
}
