// Offline visual smoke test: node --import ./tests/registerSdk.mjs tests/browserLayout.mjs
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {chromium} from '../../../web/node_modules/playwright/index.mjs';
import {buildSync} from '../../../web/node_modules/esbuild/lib/main.js';
import {PotokSDK} from 'potok-sdk';
import {defaults} from '../data/page.js';
import {torrentPageCss} from '../ui/styles.js';

const web=resolve('../../web');
const read=file=>readFileSync(`${web}/src/${file}`,'utf8');
const translations={};
PotokSDK.i18n.registerTranslations=dict=>Object.assign(translations,dict.ru['torrent-page']);
PotokSDK.i18n.t=(key,values)=>String(translations[key.split(':')[1]]||`${values?.count} источников`);
const events=new Map();
let sequence=0;
PotokSDK.ui.node=(type,props,children)=>{
  const id=props.id||`node-${sequence++}`;
  const handlers={};
  for(const name of ['onClick','onChange']) if(props[name]){
    events.set(id,props[name]);
    handlers[name]=id;
  }
  return {id,type,props,events:handlers,children};
};
const {browser}=await import('../ui/releases.js');
const {col}=await import('../ui/nodes.js');
const state={...defaults,access:{canEdit:true},context:{type:'tv',title:'Гарри Поттер',originalTitle:'Harry Potter',
  backdropSrc:'https://test.invalid/art.webp'},sort:'seedersDesc',limit:40,streams:[
  {title:'Гарри Поттер S01E02 WEB-DL 1080p',seeds:1322,size:9e9,voices:['Movie Dubbing']},
  {title:'Гарри Поттер S01E02 WEBRip 720p',seeds:29,size:4e9,voices:['ViruseProject']},
  {title:'Гарри Поттер S01E02 WEB-DL 2160p HDR',seeds:1260,size:16e9,voices:['Movie Dubbing']},
  {title:'ДлинноеНазвание'.repeat(12),voices:['Озвучка'.repeat(18)],tracker:'Источник'.repeat(12),quality:'480'},
  ...Array.from({length:15},(_,i)=>({title:`Серия ${i}`,quality:'720'})),
].map(item=>({tracker:'rutor',season:1,...item}))};
const bundle=buildSync({
  stdin:{resolveDir:web,loader:'tsx',contents:`
    import React from 'react';
    import {createRoot} from 'react-dom/client';
    import {MemoryRouter} from 'react-router-dom';
    import {ComponentRenderer} from './src/modules/extensions/components/renderers/ComponentRenderer';
    import {injectPluginHostCss} from './src/utils/extensions/potokCore/corePluginHostCss';
    import {ExtensionRegistry} from './src/utils/extensions/ExtensionRegistry';
    ExtensionRegistry.triggerUIEvent=(_,id,value)=>window.dispatchPlugin(id,value);
    const root=createRoot(document.querySelector('[data-potok-plugin]'));
    window.draw=tree=>root.render(<MemoryRouter><ComponentRenderer schema={tree} pluginId="potok-torrents"/></MemoryRouter>);
    window.inject=css=>injectPluginHostCss('potok-torrents','torrent-page',css);
  `},
  alias:{'@':`${web}/src`},define:{'import.meta.env':'{}','import.meta.url':'"https://test.invalid/"','process.env.NODE_ENV':'"production"'},
  jsx:'automatic',format:'iife',bundle:true,write:false,outdir:'out',loader:{'.svg':'dataurl','.woff2':'dataurl'},
}).outputFiles.find(f=>f.path.endsWith('.js')).text;
const engine=await chromium.launch();
try {
  const page=await engine.newPage({hasTouch:true});
  page.setDefaultTimeout(3500);
  page.on('pageerror',err=>console.error(err.message));
  await page.route('**/*',route=>{
    const path=new URL(route.request().url()).pathname;
    if(path==='/')return route.fulfill({contentType:'text/html',body:'<!doctype html>'});
    if(path==='/playback-queue.css')return route.fulfill({contentType:'text/css',body:read('styles/playback-queue.css')});
    if(/^\/assets\/icons\/[\w-]+\.svg$/.test(path))return route.fulfill({path:`${web}/public${path}`});
    if(path==='/art.webp')return route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900"/>'});
    return route.abort();
  });
  await page.goto('https://test.invalid/');
  await page.setContent(`<style>body{margin:0;background:var(--bg-window);font-family:var(--font-family)}
    *{box-sizing:border-box}.app-container{position:relative;padding-top:var(--topbar-height)}</style>
    <div class="app-container with-wallpaper"><div class="wallpaper"><span></span><span></span></div>
    <div class="extension-page-container" data-potok-plugin="potok-torrents"></div></div>`);
  for(const file of ['styles/variables','styles/kit-tokens','styles/ui','styles/interactions','styles/media',
    'modules/extensions/styles/extensions','core/layout/theme-backdrop','core/layout/cosmos']){
    await page.addStyleTag({content:read(`${file}.css`)});
  }
  let inspected;
  const draw=async()=>{
    sequence=0;
    events.clear();
    const tree=col('potok-torrent-page',browser(state,{
      change:patch=>Object.assign(state,patch),inspect:item=>{inspected=item;},search(){},back(){},
    }));
    await page.evaluate(tree=>window.draw(tree),JSON.parse(JSON.stringify(tree)));
  };
  await page.exposeFunction('dispatchPlugin',async(id,value)=>{
    events.get(id)?.(value);
    await draw();
  });
  await page.addScriptTag({content:bundle});
  await page.evaluate(css=>window.inject(css),torrentPageCss);
  await draw();
  await page.waitForSelector('.stream-row');
  for(const [width,height,theme,wall] of [[1440,900,'nordicFrost',''],[1024,768,'graphite',''],
    [768,1024,'system','ink'],[412,915,'graphite',''],[390,844,'sageMuted','forest'],[320,640,'amberGold','sunset'],[844,390,'cosmos','']]){
    await page.setViewportSize({width,height});
    await page.evaluate(([theme,wall])=>{
      document.documentElement.dataset.theme=theme;
      document.querySelector('.wallpaper').className=`wallpaper wallpaper--${wall}`;
    },[theme,wall]);
    const failures=await page.evaluate(()=>[...document.querySelectorAll('.streams-page-layout,.stream-row,.quick-choice,.streams-header-actions,.source-hero,.source-search,.source-search button,.source-query')]
      .filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>[el.className,el.scrollWidth,el.clientWidth]));
    if(process.env.PREVIEW_DIR)await page.screenshot({path:`${process.env.PREVIEW_DIR}/plugin-${width}.jpg`});
    assert.deepEqual(failures,[],`${width}: ${JSON.stringify(failures)}`);
    const search=await page.locator('.source-search').evaluate(row=>{
      const button=row.querySelector('.filter-btn-trigger');
      const field=row.querySelector('input').getBoundingClientRect();
      const label=document.createRange();
      label.selectNodeContents(document.createTreeWalker(button,NodeFilter.SHOW_TEXT).nextNode());
      return {lines:label.getClientRects().length,button:button.offsetWidth,field:field.width};
    });
    assert.ok(search.lines===1 && search.button>=44 && search.field>60,`${width}: ${JSON.stringify(search)}`);
    const root=page.locator('.streams-page-layout--browser');
    assert.equal(await root.evaluate(n=>getComputedStyle(n).backgroundColor),'rgba(0, 0, 0, 0)');
    const first=page.locator('.stream-row').first();
    const radius=()=>first.evaluate(n=>getComputedStyle(n).borderRadius);
    const before=await radius();
    assert.notEqual(before,'0px');
    await first.hover();
    assert.equal(await radius(),before);
    const offsets=()=>first.evaluate(row=>['.source-details','.stream-binding-action'].map(selector=>{
      const rect=row.querySelector(selector).getBoundingClientRect();
      return rect.top+rect.height/2-row.getBoundingClientRect().top;
    }));
    const closed=await offsets();
    await first.locator('.source-details').tap();
    await first.locator('.source-original').waitFor();
    const opened=await offsets();
    assert.ok(opened.every((y,i)=>Math.abs(y-closed[i])<1),`${width}: ${closed} -> ${opened}`);
    await first.locator('.source-details').tap();
    await first.locator('.source-original').waitFor({state:'detached'});
    await root.evaluate(n=>n.scrollTop=0);
    console.log(width,theme,'OK');
  }
  await page.setViewportSize({width:390,height:844});
  await page.locator('.quick-toggle').tap();
  await page.waitForSelector('.quick-list',{state:'detached'});
  await page.locator('.torrent-filters button').tap();
  await page.getByRole('menuitemcheckbox',{name:'WEB-DL',exact:true}).tap();
  await page.waitForFunction(()=>document.querySelectorAll('.stream-row').length===2);
  await page.keyboard.press('Escape');
  await page.locator('.source-clear').tap();
  await page.waitForFunction(()=>document.querySelectorAll('.stream-row').length===19);
  await page.locator('.stream-row').last().scrollIntoViewIfNeeded();
  assert.ok(await page.locator('.stream-row').last().evaluate(n=>n.getBoundingClientRect().bottom<=innerHeight-60));
  await page.locator('.source-details').first().tap();
  await page.waitForSelector('.source-original');
  await page.locator('.quality-tab').filter({hasText:'1080p'}).tap();
  await page.waitForFunction(()=>document.querySelectorAll('.stream-row').length===1);
  assert.equal(await page.locator('.stream-row').count(),1);
  await page.locator('.stream-row-hit').last().tap();
  assert.equal(inspected,state.streams[0]);
} finally {
  await engine.close();
}
