// Offline integration: node tests/browserLayout.mjs (requires the adjacent web checkout).
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {once,EventEmitter} from 'node:events';
import {buildSync} from '../../../web/node_modules/esbuild/lib/main.js';
import {chromium} from '../../../web/node_modules/playwright/index.mjs';
import {initSync,WebCore} from '../../../web/node_modules/@potok/plugin-core-web/dist/wasm/potok_core_web_runtime.js';

const web=resolve('../../web');
const storeModule=buildSync({
  stdin:{resolveDir:web,contents:`
    export {RenderSessionStore} from './node_modules/@potok/plugin-core-web/dist/render-session-store.js';
    export {projectReactRenderSnapshot,decodeReactRenderEventRoute} from './src/utils/extensions/potokCore/ReactRenderAdapter.ts';
  `},
  bundle:true,format:'esm',write:false,
}).outputFiles[0].contents;
const {RenderSessionStore,projectReactRenderSnapshot,decodeReactRenderEventRoute}=
  await import(`data:text/javascript;base64,${Buffer.from(storeModule).toString('base64')}`);
const manifest=JSON.parse(readFileSync('plugin/manifest.json','utf8'));
const source=buildSync({
  stdin:{resolveDir:resolve('plugin'),contents:`
    import './i18n.js';
    import {PotokSDK as sdk} from 'potok-sdk';
    import {sourceRegistry as registry} from './sources/registry.js';
    import {createPageState} from './app/state.js';
    import {createAppController} from './app/controller.js';
    import {buildPage} from './ui/page.js';
    import {installStyles} from './ui/styles.js';
    import {t} from './ui/sdk.js';
    installStyles();
    const state=createPageState();
    let results;
    const controller=createAppController({state,registry,ui:sdk.ui,translate:t,
      searchService:{search:async()=>({items:results,errors:{}})},
      playbackService:{play:async()=>({})},
      episodeService:{fetchGroupedEpisodes:async()=>({episodes:[{id:'one'}]})}});
    const draw=()=>buildPage({state,registry,actions:controller.actions});
    controller.setRenderer(()=>sdk.ui.render(draw(),'potok-online-balancers'));
    sdk.registerSlotContribution({id:'potok-online-balancers',slotName:'extension-page',
      render(props){
        results=props.items;
        controller.applyRoute({query:{q:props.query},streamPage:{returnTo:'/media/series/123?g=two'}});
        return {label:'Online',layout:draw()};
      }});
  `},bundle:true,format:'esm',external:['potok-sdk'],write:false,
}).outputFiles[0].text;
globalThis.fetch=async request=>{
  const url=request.url;
  assert.ok(['https://test.invalid/manifest.json','https://test.invalid/index.js'].includes(url));
  return Object.defineProperty(new Response(url.endsWith('.json')?JSON.stringify(manifest):source),'url',{value:url});
};
initSync({module:readFileSync(`${web}/node_modules/@potok/plugin-core-web/dist/wasm/potok_core_web_runtime_bg.wasm`)});
const core=new WebCore(false),store=new RenderSessionStore();
let session,pluginInstanceId,css,serial=0;
const navigation=new EventEmitter();
async function send(command){
  const events=await core.handle({...command,requestId:`test-${++serial}`});
  for(const event of events){
    if(event.type.endsWith('Error'))throw Error(`${event.code}: ${event.message}`);
    if(event.type==='pluginReady')pluginInstanceId=event.pluginInstanceId;
    if(event.type==='renderSnapshot'||event.type==='renderPatch')session=store.consume(event);
    if(event.type!=='effectRequest')continue;
    if(event.capability==='custom-css')css=event.payload;
    if(event.capability==='navigation')navigation.emit('navigate',event.payload);
    events.push(...await core.handle({type:'resolveEffect',pluginInstanceId:event.pluginInstanceId,
      effectId:event.effectId,result:{type:'success',value:null}}));
  }
}
const host=buildSync({
  stdin:{resolveDir:web,loader:'tsx',contents:`
    import React from 'react';
    import {createRoot} from 'react-dom/client';
    import {MemoryRouter} from 'react-router-dom';
    import {PlaybackContext} from './src/context/PlaybackContext';
    import {ComponentRenderer} from './src/modules/extensions/components/renderers/ComponentRenderer';
    import {injectPluginHostCss} from './src/utils/extensions/potokCore/corePluginHostCss';
    import {ExtensionRegistry} from './src/utils/extensions/ExtensionRegistry';
    ExtensionRegistry.triggerUIEvent=(_,id,value)=>window.dispatchPlugin(id,value);
    const root=createRoot(document.querySelector('[data-potok-plugin]'));
    window.draw=tree=>root.render(<MemoryRouter><PlaybackContext.Provider value={{activePlayback:null}}>
      <ComponentRenderer schema={tree} pluginId="potok-online-balancers"/>
    </PlaybackContext.Provider></MemoryRouter>);
    window.inject=({id,css})=>injectPluginHostCss('potok-online-balancers',id,css);
  `},
  alias:{'@':`${web}/src`},define:{'import.meta.env':'{}','import.meta.url':'"https://test.invalid/"','process.env.NODE_ENV':'"production"'},
  jsx:'automatic',format:'iife',bundle:true,write:false,outdir:'out',loader:{'.svg':'dataurl','.woff2':'dataurl'},
}).outputFiles.find(f=>f.path.endsWith('.js')).text;
const browser=await chromium.launch();
try {
  await send({type:'install',manifestUrl:'https://test.invalid/manifest.json'});
  await send({type:'start',pluginId:manifest.id,profileId:'fixture',context:{
    language:'ru',platform:'web',plugin:{id:manifest.id,apiBase:'https://test.invalid',baseUrl:'https://test.invalid/plugin'},
  },
    grantedCapabilities:['http-proxy','ui-notifications','custom-css','storage','clipboard','external-url','playback','navigation','i18n','slots','streams','timers']});
  const title='Провожающая в последний путь Фрирен';
  const items=['AniBaza','KoeKak','VoiceLand','Манипулятор.Subtitles'].map((voice,i)=>({
    providerId:'kodik',provider:'Kodik',sourceId:`serial-${i}`,title,quality:'720p',voice,year:2023,poster:'https://test.invalid/art.webp',
  }));
  items.push({providerId:'collaps',provider:'Collaps',sourceId:'123',title,quality:'2160p'},
    {providerId:'aniliberty',provider:'AniLibria',sourceId:'9542',title,quality:'1080p'},
    {providerId:'animedia',provider:'AniMedia',sourceId:'another',title:title+' 2',year:2026,quality:'1080p'});
  await send({type:'invoke',pluginInstanceId,service:`slot:${manifest.id}`,method:'render',payload:[{
    query:title,items,
  }]});
  const page=await browser.newPage({hasTouch:true});
  page.setDefaultTimeout(4500);
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  await page.route('**/*',route=>{
    const path=new URL(route.request().url()).pathname;
    if(path==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html>'});
    if(/^\/assets\/icons\/[\w-]+\.svg$/.test(path))return route.fulfill({path:`${web}/public${path}`});
    if(path==='/art.webp')return route.fulfill({path:'plugin/logos/kodik.png',contentType:'image/png'});
    if(/^\/plugin\/logos\/[a-z]+\.png$/.test(path))return route.fulfill({path:`.${path}`});
    return route.abort();
  });
  await page.goto('https://test.invalid/');
  await page.setContent(`<style>body{margin:0;background:var(--bg-window);font-family:var(--font-family)}
    *{box-sizing:border-box}</style><div class="app-container with-wallpaper">
    <div class="extension-page-container" data-potok-plugin="${manifest.id}"></div></div>`);
  for(const file of ['styles/variables','styles/kit-tokens','styles/layout','styles/ui','styles/interactions','styles/media',
    'modules/extensions/styles/extensions','components/playback/playback-stage','core/layout/theme-backdrop','core/layout/cosmos']){
    const content=readFileSync(`${web}/src/${file}.css`,'utf8').replace(/@import[^;]+;/g,'');
    await page.addStyleTag({content});
  }
  const draw=()=>page.evaluate(tree=>window.draw(tree),projectReactRenderSnapshot(session));
  await page.exposeFunction('dispatchPlugin',async(id,value)=>{
    const route=decodeReactRenderEventRoute(id);
    assert.ok(route,id);
    await send({type:'renderEvent',...route,generation:session.generation,payload:value});
    await draw();
  });
  await page.addScriptTag({content:host});
  await page.evaluate(css=>window.inject(css),css);
  await draw();
  await page.waitForSelector('.online-source-row');
  const mark = page.locator('.online-source-row').filter({hasText:'AniLibria'}).locator('.online-monogram');
  const image = mark.locator('img');
  await image.scrollIntoViewIfNeeded();
  await image.evaluate(img=>img.decode());
  assert.equal(await image.getAttribute('src'),'https://test.invalid/plugin/logos/aniliberty.png');
  assert.equal(await mark.locator('.online-initials').isVisible(),false);
  for(const [width,height,theme] of [[1440,900,'nordicFrost'],[1024,768,'graphite'],[768,1024,'system'],
    [390,844,'sageMuted'],[320,640,'amberGold'],[844,390,'cosmos']]){
    await page.setViewportSize({width,height});
    await page.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
    const box=await mark.boundingBox();
    const art=await image.boundingBox();
    assert.ok(box.width===box.height && art.width>=24 && art.width<=box.width);
    assert.ok(Math.abs(art.x+art.width/2-box.x-box.width/2)<1 && Math.abs(art.y+art.height/2-box.y-box.height/2)<1);
    if(process.env.PREVIEW_DIR)await page.screenshot({path:`${process.env.PREVIEW_DIR}/balancers-${width}.jpg`});
    const overflow=await page.evaluate(()=>[...document.querySelectorAll('.online-page,.online-hero,.online-workspace,.online-source-row,.online-filters-row')]
      .filter(n=>n.scrollWidth>n.clientWidth+1).map(n=>n.className));
    assert.deepEqual(overflow,[],`${width}: ${overflow}`);
    console.log(width,theme,'OK');
  }
  await page.setViewportSize({width:390,height:844});
  await image.evaluate(img=>img.dispatchEvent(new Event('error')));
  await mark.locator('.online-initials').waitFor({state:'visible'});
  const tap=selector=>page.locator(selector).first().tap();
  const backToCard=async()=>{
    const [result]=await Promise.all([once(navigation,'navigate',{signal:AbortSignal.timeout(5500)}),tap('.online-back')]);
    assert.match(JSON.stringify(result),/media\/series\/123\?g=two/);
  };
  await tap('.online-source-hit');
  await page.waitForSelector('.online-subrow');
  assert.equal(await page.locator('.online-subrow').count(),4);
  await tap('.online-subrow .online-source-hit');
  const closePlayer=async()=>{
    const stage=projectReactRenderSnapshot(session);
    assert.equal(stage.type,'InlinePlayer');
    await page.evaluate(id=>window.dispatchPlugin(id),stage.events.onClose);
  };
  await page.waitForSelector('.online-playback-workspace',{state:'attached'});
  await closePlayer();
  await page.waitForSelector('.online-pinned');
  await tap('.online-pinned .online-source-hit');
  await page.waitForSelector('.online-playback-workspace',{state:'attached'});
  for(const width of [1440,844,320,390]){
    await page.setViewportSize({width,height:width===844?390:844});
    assert.equal(await page.locator('.online-player-nav,.online-back,.online-switch').count(),0);
  }
  await closePlayer();
  await page.waitForSelector('.online-pinned');
  await tap('.online-related-hit');
  await page.waitForFunction(()=>document.querySelector('.online-title')?.textContent.endsWith(' 2'));
  await backToCard();
  assert.deepEqual(errors,[]);
}finally{
  await browser.close();
  core.free();
}
