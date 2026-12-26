// Explicit offline integration check: node tests/torrentPageWasm.mjs
import assert from 'node:assert/strict';
import {reviewedPermissions} from './fixtures/permissions.mjs';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {buildSync} from '../../../web/node_modules/esbuild/lib/main.js';
import {initSync, WebCore} from '../../../web/node_modules/@potok/plugin-core-web/dist/wasm/potok_core_web_runtime.js';

const root = new URL('../',import.meta.url);
const web = fileURLToPath(new URL('../../../web/',import.meta.url));
const hostModule = buildSync({
  stdin:{resolveDir:web,contents:`
    export {RenderSessionStore} from './node_modules/@potok/plugin-core-web/dist/render-session-store.js';
    export {resolveStreamRoute,streamPageAccess,verifiedStreamContext} from './src/modules/extensions/pages/streamRoute.ts';
    export {sdkClass} from './src/modules/extensions/components/renderers/componentRendererUtils.ts';
  `},
  alias:{'@':`${web}src`},define:{'import.meta.env.DEV':'false'},format:'esm',bundle:true,write:false,
}).outputFiles[0].contents;
const {RenderSessionStore,resolveStreamRoute,streamPageAccess,verifiedStreamContext,sdkClass} =
  await import(`data:text/javascript;base64,${Buffer.from(hostModule).toString('base64')}`);
const manifest = JSON.parse(readFileSync(new URL('manifest.json',root)));
const source = buildSync({
  stdin:{resolveDir:fileURLToPath(root),contents:`
    import {registerTorrentUI} from './ui/index.js';
    import {PotokSDK} from 'potok-sdk';
    const episodes = Array.from({length:8},(_,i) => ({
      id:'item-'+i,progressId:'file:'+i,fileName:'File '+i+'.mkv',season:1,episode:i+1,resolutionState:'unresolved',airDate:'2025-03-03',
    }));
    registerTorrentUI({
      id:'potok-torrents',
      async search(query, progress) {
        const rows = Array.from({length:11},(_,i) => ({
          title:'Show '+i,quality:i%2 ? '1080p' : '720p',seeds:11-i,voice:'Дубляж, Original, Субтитры',
          provider:'Tracker',season:i%2+1,hash:'item-'+i,size:i+1,
        }));
        progress(rows.slice(0,2));
        return rows;
      },
      async getEpisodes(stream) {
        await PotokSDK.storage.local.getItem('fixture');
        if (stream.title === 'Show 3') return {episodes:[{id:0,fileName:'Movie.mkv'}]};
        return {episodes};
      },
      async getPlaybackInfo({activeEpisodeId,episodes}) {
        return {playlistIndex:episodes.findIndex(e => String(e.id) === activeEpisodeId),
          playlist:episodes.map(({id}) => ({id,streamUrl:'https://test.invalid/file/'+id}))};
      }
    });`},
  format:'esm',target:'es2020',bundle:true,external:['potok-sdk'],write:false,
}).outputFiles[0].text;
const resources = new Map([['https://test.invalid/manifest.json',JSON.stringify(manifest)],['https://test.invalid/index.js',source]]);
globalThis.fetch = async request => {
  assert.ok(resources.has(request.url), 'Offline test: unexpected resource');
  return Object.defineProperty(new Response(resources.get(request.url)), 'url', {value:request.url});
};
initSync({module:readFileSync(new URL('../../../web/node_modules/@potok/plugin-core-web/dist/wasm/potok_core_web_runtime_bg.wasm',import.meta.url))});
const core = new WebCore(false);
const store = new RenderSessionStore();
const effects = [];
const frames = [];
const opened = [];
let serial = 0, pluginInstanceId, session;
async function send(command) {
  const pending = await core.handle({...command,requestId:`page-${++serial}`});
  for (const e of pending) {
    if (e.type === 'pluginReady') pluginInstanceId = e.pluginInstanceId;
    if (e.type.endsWith('Error')) throw Error(`${e.code} ${e.message}`);
    if (e.type === 'renderSnapshot' || e.type === 'renderPatch') {
      session = store.consume(e);
      frames.push(session.tree);
    }
    if (e.type !== 'effectRequest') continue;
    assert.notEqual(e.capability,'http-proxy');
    assert.notEqual(e.capability,'http-direct');
    effects.push(e);
    if (e.capability === 'playback' && e.operation === 'open') opened.push(session.tree);
    if (e.capability !== 'timers') pending.push(...await core.handle({
      type:'resolveEffect',pluginInstanceId:e.pluginInstanceId,effectId:e.effectId,result:{type:'success',value:null},
    }));
  }
}
function nodes(tree) { return [tree,...(tree.children || []).flatMap(nodes)]; }
const count = cls => nodes(session.tree).filter(n => n.props?.className?.split(' ').includes(cls)).length;
async function click(id) {
  const node = nodes(session.tree).find(n => n.id === id);
  assert.ok(node,id);
  await send({type:'renderEvent',target:session.target,generation:session.generation,nodeId:id,eventName:'onClick',payload:null});
}
try {
  await send({type:'install',manifestUrl:'https://test.invalid/manifest.json'});
  const language = process.argv.includes('--en') ? 'en' : 'ru';
  await send({type:'start',pluginId:manifest.id,profileId:'fixture',grantedCapabilities:reviewedPermissions,context:{language,platform:'web'}});
  assert.ok(pluginInstanceId);
  const contribution = effects.find(e => e.capability === 'slots').payload;
  const source = {id:manifest.id,pluginId:manifest.id,supportedTypes:['movie','tv']};
  const {page} = resolveStreamRoute(manifest.id,'tv',[source],[{pluginId:manifest.id,contribution}]);
  assert.equal(page.contribution.id,manifest.slots.find(s => s.slotName === 'extension-page').id);
  const part = {id:'mal:1',title:'Show',mediaType:'series',isAnime:true,externalIds:{},videos:[]};
  const media = {titleId:'mal:1',mediaId:'mal:2',type:'series',parts:[part,{...part,id:'mal:2'}]};
  const query = {type:'tv',titleId:media.titleId,mediaId:media.mediaId};
  const returnTo = '/media/series/mal%3A1?g=mal%3A2';
  const streamPage = streamPageAccess(returnTo,null,false,false,true);
  const render = props => send({type:'invoke',pluginInstanceId,service:`slot:${page.contribution.id}`,method:'render',payload:[props]});
  await render({query,streamPage,loadingMediaDetails:true});
  assert.equal(count('skeleton-loading'),1);
  assert.equal(count('stream-skeleton-row'),4);
  assert.equal(effects.filter(e => e.capability === 'storage').length,0);
  const context = verifiedStreamContext(query,media,{...part,related:[{...media.parts[1],kpRating:7.6}]});
  await render({query,context,media,streamPage,loadingMediaDetails:false});
  assert.ok(nodes(session.tree).some(n => n.props?.text === 'КП 7.6'));
  const css = effects.find(e => e.capability === 'custom-css' && e.operation === 'inject')?.payload;
  assert.ok(css.css.includes('.potok-torrent-page'));
  assert.ok(frames.some(tree => nodes(tree).filter(n => n.props?.className === 'stream-skeleton-row').length === 4));
  assert.ok(nodes(session.tree).some(n => n.props?.text === (language === 'ru' ? '11 источников' : '11 sources')));
  assert.equal(count('stream-row'),11);
  assert.equal(nodes(session.tree).find(n=>n.id==='filters').type,'Select');
  await send({type:'renderEvent',target:session.target,generation:session.generation,nodeId:'filters',
    eventName:'onChange',payload:['quality:1080p']});
  assert.equal(count('stream-row'),5);
  // An event can still be dispatched by ID even if its button moved to a different card.
  function checkCards(indices) {
    const cards = nodes(session.tree).filter(n=>n.props?.className?.split(' ').includes('stream-row'));
    assert.deepEqual(cards.map(card=>nodes(card).find(n=>n.type==='Heading').props.text),
      indices.map(i=>`Show ${i}`));
    assert.deepEqual(cards.map(card=>card.children.filter(n=>/^(release|bindings)-/.test(n.id)).map(n=>n.id)),
      indices.map(i=>[`release-${i}`,`bindings-${i}`]));
  }
  checkCards([1,3,5,7,9]);
  const sort = payload=>send({type:'renderEvent',target:session.target,generation:session.generation,
    nodeId:'sort',eventName:'onChange',payload});
  await sort('sizeDesc');
  checkCards([9,7,5,3,1]);
  await sort('seedersDesc');
  checkCards([1,3,5,7,9]);
  await click('release-1');
  const modal = frames.flatMap(nodes).find(n => n.type === 'Modal');
  assert.equal(modal.props.className,'potok-torrent-page torrent-loading-modal-container potok-modal-backdrop-standard');
  assert.ok(sdkClass(modal,'sdk-modal').split(' ').includes('potok-modal-backdrop-standard'));
  assert.equal(nodes(modal).filter(n => n.props?.className?.split(' ').includes('potok-torrent-page')).length,1);
  const selector = () => nodes(session.tree).find(n => n.type === 'EpisodeSelector');
  assert.equal(session.tree.type,'InlinePlayer');
  assert.equal(selector().props.presentation,'panel');
  const rows = selector().props.episodes;
  assert.equal(rows.length,8);
  assert.equal(rows[0].progressId,'file:0');
  const event = (eventName,payload) => send({type:'renderEvent',target:session.target,
    generation:session.generation,nodeId:selector().id,eventName,payload});
  await event('onReorder',[rows[1],rows[0],...rows.slice(2)]);
  assert.deepEqual(selector().props.episodes.slice(0,2).map(e=>e.id),['item-1','item-0']);
  await render({query,context,media,streamPage:streamPageAccess(returnTo,'guest',false,false,true)});
  assert.ok(!selector().events.includes('onReorder'));
  await render({query,context,media,streamPage});
  await event('onPlay',{episode:rows[1]});
  const panel = effects.find(e => e.operation === 'presentEpisodes').payload;
  assert.equal(panel.episodes.length,8);
  assert.ok(!session.tree.children?.length);
  assert.equal(session.tree.type,'InlinePlayer');
  await send({type:'callback',pluginInstanceId,callbackId:panel.onReorderCallbackId,payload:panel.episodes.slice().reverse()});
  assert.equal(effects.filter(e => e.capability === 'playback' && e.operation === 'open').length,1);
  assert.ok(effects.some(e => e.operation === 'open' && e.payload.titleId === 'mal:1' && e.payload.playlist[0].id === 'item-1'));
  await send({type:'callback',pluginInstanceId,callbackId:panel.onCloseCallbackId,payload:null});
  assert.equal(count('stream-row'),5);
  const movie = {titleId:'mal:3',mediaId:'mal:3',type:'movie',parts:[{...part,id:'mal:3',mediaType:'movie'}]};
  const movieQuery = {titleId:movie.titleId,mediaId:movie.mediaId,type:'movie'};
  const movieReturn = '/media/movie/mal%3A3';
  await render({query:movieQuery,media:movie,context:verifiedStreamContext(movieQuery,movie),
    streamPage:streamPageAccess(movieReturn,null,false,false,true)});
  const before = effects.length;
  await click('release-3');
  const solo = effects.slice(before).filter(e=>e.operation === 'open' && e.capability === 'playback');
  assert.equal(solo.length,1);
  assert.equal(solo[0].payload.mount,'inline');
  assert.equal(solo[0].payload.titleId,movie.titleId);
  assert.ok(!effects.slice(before).some(e=>e.operation === 'presentEpisodes'));
  const soloTree = session.tree;
  for (const [tree,loading] of [[opened.at(-1),true],[soloTree,false]]) {
    const players = nodes(tree).filter(n=>n.type === 'InlinePlayer');
    assert.equal(players.length,1);
    assert.equal(players[0].props.loading,loading);
    assert.ok(!players[0].children?.length);
    assert.ok(players[0].events.includes('onClose'));
  }
  await send({type:'renderEvent',target:session.target,generation:session.generation,nodeId:'player',eventName:'onClose',payload:null});
  assert.equal(count('stream-row'),11);
  await click('back');
  assert.ok(effects.some(e => e.capability === 'navigation' && e.payload.target === movieReturn));
  if (process.argv.includes('--css')) await verifyHostCss(css,modal,soloTree);
  console.log('Offline WASM: catalog, CSS, filters, progress bindings, local and presented reorder, guest, playback and return passed');
} finally {
  core.free();
}

// Use the host's actual CSSOM scoping in an offline blank tab. The visual
// comparison runs separately through the Web renderer.
async function verifyHostCss(css,modal,soloTree) {
  const {chromium} = await import('../../../web/node_modules/@playwright/test/index.mjs');
  const host = buildSync({
    entryPoints:[fileURLToPath(new URL('../../../web/src/utils/extensions/potokCore/corePluginHostCss.ts',import.meta.url))],
    define:{'import.meta.env.DEV':'false'},format:'iife',globalName:'hostCss',bundle:true,write:false,
  }).outputFiles[0].text;
  const browser = await chromium.launch();
  try {
    const tab = await browser.newPage();
    await tab.route('**/*',route => route.abort());
    await tab.addScriptTag({content:host});
    const selectors = await tab.evaluate(({id,css,pluginId}) => {
      window.hostCss.injectPluginHostCss(pluginId,id,css);
      const style = document.querySelector(`style[data-potok-host-css="${pluginId}"]`);
      return [...style.sheet.cssRules].map(rule => rule.selectorText).filter(Boolean);
    },{...css,pluginId:manifest.id});
    const prefix = `[data-potok-plugin="${manifest.id}"] .potok-torrent-page`;
    assert.ok(selectors.some(s => s.includes(`${prefix} .stream-row`)));
    assert.ok(selectors.some(s => s.includes(`${prefix}.${modal.props.className.split(' ')[1]}`)));
    assert.ok(selectors.some(s => s.includes(`${prefix} .torrent-loading-modal__body`)));
    for (const file of ['media','extensions','player']) {
      await tab.addStyleTag({content:readFileSync(`${web}src/styles/${file}.css`,'utf8')});
    }
    // PlaybackStageLayout without a rail. The absolutely positioned player
    // contributes no intrinsic size. Compare against a bare host stage.
    const measurements = [];
    for (const width of [1440,1024,390]) {
      await tab.setViewportSize({width,height:900});
      const sizes = await tab.evaluate(({tree,id}) => {
        document.body.innerHTML = `<div class="extension-page-container" style="--topbar-height:58px;--space-xl:32px;--space-m:16px;--space-xxl:48px">
          <div class="streams-page-layout playback-workspace sdk-inline-player">
            <div class="streams-page-backdrop"></div><canvas class="streams-page-ambilight"></canvas>
            <div class="streams-page-shell streams-page-shell--workspace"><div class="streams-inline-workspace">
              <div class="streams-media-stage streams-media-stage--player"><div class="streams-media-stage__surface">
                <div class="web-player-overlay web-player-overlay--inline"></div>
              </div></div>
            </div></div>
          </div></div>`;
        const container = document.body.firstElementChild;
        container.dataset.potokPlugin = id;
        const player = container.firstElementChild;
        const measure = () => {
          const el = document.querySelector('.web-player-overlay');
          return [el.offsetWidth,el.offsetHeight];
        };
        const host = measure();
        let parent = container;
        while (tree.type !== 'InlinePlayer') {
          const wrapper = document.createElement('div');
          wrapper.className = tree.props.className;
          parent.append(wrapper);
          parent = wrapper;
          tree = tree.children[0];
        }
        player.className += ` ${tree.props.className}`;
        parent.append(player);
        return {host,plugin:measure()};
      },{tree:soloTree,id:manifest.id});
      console.log(width,sizes);
      measurements.push(sizes);
    }
    for (const sizes of measurements) {
      assert.ok(sizes.host.every(n=>n>0));
      assert.deepEqual(sizes.plugin,sizes.host);
    }
    console.log(`Chromium: ${selectors.length} top-level selectors; browser and modal scoped by Web host`);
  } finally { await browser.close(); }
}
