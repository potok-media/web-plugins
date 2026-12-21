// node tests/settingsDraftWasm.mjs <isolated bundle directory>
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {buildSync} from '../../../web/node_modules/esbuild/lib/main.js';
import {initSync,WebCore} from '../../../potok-core/packages/core-web/dist/wasm/potok_core_web_runtime.js';
import {reviewedPermissions} from './fixtures/permissions.mjs';

const dist = new URL('../../../potok-core/packages/core-web/dist/',import.meta.url);
const script = buildSync({entryPoints:[fileURLToPath(new URL('render-session-store.js',dist))],
  bundle:true,format:'esm',write:false}).outputFiles[0].contents;
const {RenderSessionStore} = await import('data:text/javascript;base64,'+Buffer.from(script).toString('base64'));
const files = new Map(['manifest.json','index.js'].map(name=>[
  `https://bundle.invalid/${name}`, readFileSync(join(process.argv[2],name),'utf8')]));
globalThis.fetch = async request=>{
  assert.ok(files.has(request.url),'external request');
  return Object.defineProperty(new Response(files.get(request.url)),'url',{value:request.url});
};
initSync({module:readFileSync(new URL('wasm/potok_core_web_runtime_bg.wasm',dist))});
const manifest = JSON.parse(files.get('https://bundle.invalid/manifest.json'));
const slot = manifest.slots.find(s=>s.slotName==='settings-tabs').id;
const nodes = node=>[node,...(node.children||[]).flatMap(nodes)];
const saved = {torrentGoURL:'https://old.invalid',jacredURL:'https://search.invalid',
  jacredApiKey:'fixture-search',torrServerUsername:'fixture-user',torrServerPassword:'fixture-pass'};

async function exercise(platform, legacy=false) {
  const core = new WebCore(false);
  const store = new RenderSessionStore();
  const storage = new Map(Object.entries(saved));
  if (legacy) {
    storage.set('torrentBackend','torbox');
    storage.set('torrentGoURL','http://user:fixture-login@old.invalid');
    storage.set('jacredURL','https://search.invalid/path?token=fixture-query');
    storage.set('torrServerURL','https://old.invalid/#fixture-fragment');
  }
  const requests = [], writes = [];
  let serial=0,pluginInstanceId,session;
  async function send(command) {
    const queue = await core.handle({...command,requestId:`settings-${++serial}`});
    for (const e of queue) {
      if (e.type.endsWith('Error')) throw Error(e.code);
      if (e.type==='pluginReady') pluginInstanceId=e.pluginInstanceId;
      if (e.type!=='effectRequest') assert.ok(!JSON.stringify(e).includes('fixture-'),'credential in public event');
      if (e.type==='renderSnapshot'||e.type==='renderPatch') {
        const next = store.consume(e);
        if (next.tree.id==='settings') session=next;
      }
      if (e.type!=='effectRequest'||e.capability==='timers') continue;
      const {capability,operation,payload}=e;
      let value=null;
      if (capability==='storage') {
        const key=payload.key.split('\0').at(-1);
        if (operation==='get') value=storage.get(key)??null;
        else {
          writes.push(key);
          if (operation==='set') storage.set(key,payload.value);
          else if (operation==='remove') storage.delete(key);
          else assert.fail('unexpected storage operation');
        }
      }
      if (capability.startsWith('http-')) {
        const url=new URL(payload.url.replace(/^potok-direct:/,''));
        if (url.hostname==='new.invalid') {
          assert.ok(!payload.headers?.Authorization && !payload.headers?.['x-api-key'],'old credential on new host');
        }
        requests.push(url.href);
        value={status:200,headers:{},data:url.pathname.endsWith('/echo')?'MatriX.152':{CacheSize:1}};
      }
      queue.push(...await core.handle({type:'resolveEffect',pluginInstanceId:e.pluginInstanceId,
        effectId:e.effectId,result:{type:'success',value}}));
    }
  }
  const field = id=>nodes(session.tree).find(n=>n.id===id);
  const render = ()=>send({type:'invoke',pluginInstanceId,service:`slot:${slot}`,method:'render',payload:[{}]});
  const event = (nodeId,eventName,payload=null)=>{
    assert.ok(field(nodeId)?.events.includes(eventName),`${nodeId}.${eventName}`);
    return send({type:'renderEvent',target:session.target,generation:session.generation,nodeId,eventName,payload});
  };
  const change = (id,text)=>event(id,'onChange',text);
  const click = id=>event(id,'onClick');
  async function type(id,text) {
    await change(id,'');
    let draft='';
    for (const ch of text) {
      draft+=ch;
      await change(id,draft);
      assert.equal(field(id).props.value,draft,`${platform} ${id} after ${draft}`);
      if (ch===':') {
        await render();
        assert.equal(field(id).props.value,draft);
      }
    }
  }
  try {
    await send({type:'install',manifestUrl:'https://bundle.invalid/manifest.json'});
    await send({type:'start',pluginId:manifest.id,profileId:'offline',grantedCapabilities:reviewedPermissions,
      context:{platform,language:'ru',permissions:reviewedPermissions,config:Object.fromEntries(storage)}});
    await render();
    requests.length=0;
    assert.equal(field('searchEngineURL'),undefined);
    if (legacy) {
      assert.ok(field('jacredURL').props.value==='');
      for (const [backend,id] of [['torrentgo','torrentGoURL'],['torrserver','torrServerURL']]) {
        await change('torrentBackend',backend);
        assert.ok(field(id).props.value==='');
        await click('check-connection');
        assert.equal(requests.length,0);
      }
      assert.equal(writes.length,0);
      console.log(platform,'unsafe saved addresses hidden and blocked OK');
      return;
    }
    await type('torrentGoURL','http://localhost:8090/');
    await type('jacredURL','https://new.invalid:9443/path/');
    await change('jacredApiKey','fixture-replacement');
    assert.ok(field('jacredApiKey').props.value==='');
    await change('jacredURL','https://another.invalid:');
    assert.equal(field('clear-jacredApiKey'),undefined);
    await change('torrentBackend','torrserver');
    assert.equal(field('torrServerURL').props.value,'');
    await type('torrServerURL','server.invalid:8090');
    assert.equal(writes.length,0);
    assert.equal(requests.length,0);
    await click('cancel-settings');
    assert.equal(field('torrentGoURL').props.value,saved.torrentGoURL);
    assert.equal(field('jacredURL').props.value,saved.jacredURL);
    for (const invalid of ['http:','https:/','http://','server:','server:65536','http://999.1.1.1','https://user:fixture-pass@host','https://host/?k=fixture-query']) {
      await change('torrentGoURL',invalid);
      await click('check-connection');
      await click('save-settings');
      assert.equal(requests.length,0);
      assert.equal(writes.length,0);
      assert.ok(field('save-settings'));
    }
    await click('cancel-settings');
    await type('torrentGoURL','localhost:8090/');
    await click('check-connection');
    assert.deepEqual(requests,['http://localhost:8090/health']);
    assert.equal(field('torrentGoURL').props.value,'localhost:8090/');
    requests.length=0;
    await change('torrentBackend','torrserver');
    await type('torrServerURL','https://new.invalid:8443/');
    await click('check-connection');
    assert.deepEqual(requests,['https://new.invalid:8443/echo','https://new.invalid:8443/settings']);
    await change('jacredURL','https://new.invalid:9443');
    await click('save-settings');
    assert.ok(!storage.get('jacredApiKey')&&!storage.get('torrServerUsername')&&!storage.get('torrServerPassword'));
    assert.equal(storage.get('torrServerURL'),'https://new.invalid:8443/');
    assert.equal(storage.get('jacredURL'),'https://new.invalid:9443');
    assert.ok(!field('save-settings'));
    // The host can still be supplying the original config after a successful save.
    requests.length=0;
    await click('check-connection');
    assert.deepEqual(requests,['https://new.invalid:8443/echo','https://new.invalid:8443/settings']);
    await send({type:'invoke',pluginInstanceId,service:`stream:${manifest.id}`,method:'search',
      payload:[{type:'tv',title:'Example'}]});
    assert.equal(requests.at(-1),'https://new.invalid:9443/api/v1.0/torrents?search=Example');
    console.log(platform,'URL draft, rerender, reset, validation, check and save OK');
  } finally {core.free();}
}
for (const platform of ['web','androidTv']) {
  await exercise(platform,true);
  await exercise(platform);
}
