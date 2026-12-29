import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PotokSDK as sdk } from 'potok-sdk';
import { registrations } from './fixtures/sdk.mjs';

const manifest = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url)));
test('page can install CSS and start playback without a second source or action', () => {
  for (const permission of ['custom-css', 'playback']) assert.ok(manifest.permissions.includes(permission), permission);
  assert.deepEqual(manifest.slots.filter(s => s.slotName === 'extension-page').map(s => s.id), ['potok-torrents']);
  assert.equal(manifest.slots.filter(s => s.slotName === 'media-actions').length, 1);
});

const media = { titleId: 'mal:269', mediaId: 'mal:60636', type: 'series',
  parts: [{id:'mal:60636', title:'Bleach', mediaType:'series', videos:[{id:'v:1', episode:1, title:'One'}]}] };
const props = { context:{media}, mediaType:'tv', mediaId:42, season:0,episode:2, streamPage:{
  version:1, canPlay:true, canEdit:true, canReorder:true, returnTo:'/media/tv/42',
} };
const files = ['0','5','7'].map(id => ({id, fileName:`file-${id}.mkv`, resolutionState:'unresolved',
  url:'https://test.invalid/private',headers:{private:true}}));
const streams = [{title:'A 720p', seeds:1, size:300, tracker:'A'}, {title:'B 1080p', seeds:2, size:100, tracker:'B'}];
const tick = () => new Promise(resolve => setImmediate(resolve));
function nodes(tree) { return [tree, ...tree.children.flatMap(nodes)]; }
async function setup(overrides = {}, initialProps = {}) {
  const {registerTorrentUI} = await import('../ui/index.js');
  let tree, url, panel, info, resolve, binding;
  Object.assign(sdk.ui, {
    node:(type, props, children = []) => ({type, props, children}),
    render:next => { tree = next; },
    navigateTo:target => { url = target; },
    presentEpisodes:value => { panel = value; }, dismissEpisodes:() => { panel = null; },
    playVideo:value => { info = value; }, stopVideo() {},
  });
  const page = registerTorrentUI({
    id:manifest.id,
    search:async () => streams, getEpisodes:async () => ({episodes:files, parsingSuspect:true}),
    getPlaybackInfo:async input => {
      resolve = input;
      return {playlistIndex:0, playlist:[{id:input.activeEpisodeId, streamUrl:'https://example.invalid/a'}]};
    },
    saveEpisodeBinding:async (_, __, value) => { binding = value; },
    ...overrides,
  });
  assert.equal(page.open({...props, streamPage:undefined}), false);
  assert.equal(url, undefined);
  assert.equal(page.open(props), true);
  assert.match(url, /^\/extensions\/potok-torrents\?/);
  const query = Object.fromEntries(new URL(url, 'https://test.invalid').searchParams);
  assert.equal(query.titleId, 'mal:269');
  assert.equal(query.tmdbId,undefined);
  assert.equal(query.season,'0');
  assert.equal(query.episode,'2');
  assert.ok(!url.includes('videos'));
  const slot = registrations.slots.at(-1);
  function render(streamPage = props.streamPage) {
    tree = slot.render({query, streamPage, ...initialProps}).layout;
  }
  render();
  const initial = tree;
  const byClass = cls => nodes(tree).filter(n => n.props.className?.split(' ').includes(cls));
  async function click(id) {
    const node = nodes(tree).find(n => n.props.id === id);
    assert.ok(node, id);
    await node.props.onClick();
    await tick();
  }
  const control = id => nodes(tree).find(n => n.props.id === id)?.props;
  return {render, click, byClass, control, initial, state:() => ({info, resolve, panel, binding, url, tree})};
}

const modern = {...props.streamPage,features:{reorder:1}};
for(const isTV of [false,true]) test(`manual search, refresh and clear (TV=${isTV})`,async t=>{
  const previous=sdk.platform;
  sdk.platform={isTV};
  t.after(()=>{sdk.platform=previous;});
  const calls=[];
  const p=await setup({search:async q=>{calls.push([q.title,q.manualTitle]);return [];}});
  await tick();
  p.control('search-title').onChange('  Shinigami  ');
  assert.equal(calls.length,1);
  await p.click('search-submit');
  if(!isTV) await p.click('refresh');
  await p.control('search-title').onClear();
  assert.deepEqual(calls.map(c=>c[1]),isTV?[undefined,'Shinigami',undefined]:
    [undefined,'Shinigami','Shinigami',undefined]);
  assert.ok(calls.every(c=>c[0]==='Bleach'));
});
test('setup error opens settings and hides previous releases',async()=>{
  const p=await setup({search:async()=>{throw Object.assign(Error('private'),{
    reason:'setup',missingSearch:true,missingPlayer:true,
  });}});
  await tick();
  const tree=JSON.stringify(p.state().tree);
  assert.match(tree,/источник поиска/);
  assert.match(tree,/сервис воспроизведения/);
  assert.doesNotMatch(tree,/private|torrent-page:empty/);
  await p.click('setup');
  assert.equal(p.state().url,'/settings?section=config-potok-torrents');
});

test('TV setup alert explains missing player and opens plugin settings',async t=>{
  const previous=sdk.platform;
  sdk.platform={isTV:true,current:'androidTv'};
  t.after(()=>{sdk.platform=previous;});
  const p=await setup({search:async()=>{throw {reason:'setup',missingPlayer:true};}});
  await tick();
  const alert=p.control('tv-error');
  assert.match(alert.text,/сервис воспроизведения/);
  assert.doesNotMatch(alert.text,/источник поиска/);
  assert.equal(p.control('tv-empty'),undefined);
  alert.onAction();
  assert.equal(p.state().url,'/settings?section=config-potok-torrents');
});

test('failed search service is visible alongside working results',async()=>{
  const p=await setup({search:async(_,progress,warn)=>{
    warn({service:'JacRed',reason:'auth',status:403});
    return streams;
  }});
  await tick();
  assert.match(JSON.stringify(p.state().tree),/JacRed.*403/);
  assert.ok(p.control('release-0'));
});
const selector = p => nodes(p.state().tree).find(n => n.type === 'EpisodeSelector')?.props;
const orderedIds = p => selector(p).episodes.map(e=>e.id);
const choose = async (p,id) => {
  await selector(p).onPlay({episode:{id}});
  await tick();
};

test('native player owns the only selector and receives public episode identities before playback', async () => {
  const p = await setup();
  await tick();
  await p.click('release-1');
  const stage = p.state().tree;
  assert.equal(stage.type,'InlinePlayer');
  assert.deepEqual(stage.children.map(n=>n.type),['EpisodeSelector']);
  assert.equal(selector(p).presentation,'panel');
  assert.equal(selector(p).title,media.parts[0].title);
  assert.equal(selector(p).isOpen,true);
  assert.deepEqual(orderedIds(p),['0','5','7']);
  assert.equal(selector(p).episodes[0].fileName,'file-0.mkv');
  assert.doesNotMatch(JSON.stringify(stage),/private|headers|file-card-row/);
  await choose(p,'unknown');
  assert.equal(p.state().resolve,undefined);
  selector(p).onClose();
  assert.equal(p.byClass('stream-row').length,2);
});

test('native reorder preserves numeric zero, hidden items, private data and rejects stale snapshots',async () => {
  const episodes = Array.from({length:44},(_,id) => ({id,season:id<2 ? 0 : 1,fileName:`${id}.mkv`,secret:id}));
  const p = await setup({getEpisodes:async () => ({episodes})});
  await tick();
  p.render(modern);
  await p.click('release-0');
  const {onReorder,episodes:rows} = selector(p);
  assert.equal(rows.length,44);
  onReorder([rows[1],rows[2],{id:'0',secret:'forged'},...rows.slice(3)]);
  onReorder(rows);
  assert.deepEqual(orderedIds(p).slice(0,4),['1','2','0','3']);
  await choose(p,0);
  assert.equal(p.state().resolve.episode.secret,0);
  assert.equal(p.state().resolve.episodes.length,44);
  assert.equal(p.state().panel.canReorder,false);
  assert.equal(p.state().panel.onReorder,undefined);
  assert.equal(p.state().tree.children.length,0);
});

test('guest, invalid payloads and replaced releases cannot use a stale move',async () => {
  const p = await setup();
  await tick();
  await p.click('release-1');
  const old = selector(p);
  for (const payload of [null,{},[],[{id:0},{id:0},{id:7}]]) old.onReorder(payload);
  assert.deepEqual(orderedIds(p),['0','5','7']);
  p.render({...modern,canReorder:false,canPlay:false});
  assert.equal(selector(p).onReorder,undefined);
  await old.onPlay({episode:{id:5}});
  assert.equal(p.state().resolve,undefined);
  p.render(modern);
  old.onReorder(old.episodes.reverse());
  assert.deepEqual(orderedIds(p),['0','5','7']);
  const stale = selector(p);
  stale.onClose();
  await p.click('release-1');
  stale.onReorder(stale.episodes.reverse());
  await stale.onPlay({episode:{id:0}});
  assert.equal(p.state().resolve,undefined);
  assert.deepEqual(orderedIds(p),['0','5','7']);
});

test('a complete list with unresolved URLs cannot advertise active reordering or resolve adjacent files',async () => {
  const starts = [];
  const p = await setup({getPlaybackInfo:async ({episodes,activeEpisodeId}) => {
    starts.push(activeEpisodeId);
    return {playlistIndex:0,playlist:episodes.map(({id},i)=>({id,streamUrl:i ? '' : 'https://test.invalid/file'}))};
  }});
  await tick();
  p.render(modern);
  await p.click('release-1');
  await choose(p,'0');
  assert.equal(p.state().panel.canReorder,false);
  assert.equal(p.state().panel.onReorder,undefined);
  assert.equal(selector(p),undefined);
  assert.equal(p.control('move-1'),undefined);
  assert.deepEqual(starts,['0']);
});

test('full active queue is reordered by the presented panel only; host payload cannot replace private files',async () => {
  let resolutions = 0;
  const p = await setup({getPlaybackInfo:async ({episodes}) => {
    resolutions++;
    return {playlistIndex:0,playlist:episodes.map(({id})=>({id,streamUrl:`https://test.invalid/file/${id}`}))};
  }});
  await tick();
  p.render(modern);
  await p.click('release-1');
  const stale = selector(p);
  await choose(p,'0');
  assert.equal(p.state().tree.children.length,0);
  const active = p.state().panel;
  assert.equal(active.canReorder,true);
  stale.onReorder(stale.episodes.slice().reverse());
  active.onReorder([{id:'0'},{id:'0'},{id:'7'}]);
  active.onReorder([{id:'7',title:'forged'},{id:0},{id:'5'}]);
  assert.equal(resolutions,1);
  p.render({...modern,canReorder:false});
  active.onReorder(files);
  p.render(modern);
  await active.onPlay({id:'7'});
  assert.deepEqual(p.state().panel.episodes.map(e=>e.id),['7','0','5']);
  assert.equal(p.state().panel.episodes[0].fileName,'file-7.mkv');
  assert.equal(p.state().panel.episodes[0].title,'file-7.mkv');
  await active.onPlay({id:0});
  assert.equal(resolutions,2);
});

test('93be3d8 browser skeleton, sort, filter, return and manual playback retain opaque file identities', async () => {
  const p = await setup();
  assert.equal(nodes(p.initial).filter(n => n.props.className === 'stream-skeleton-row').length, 4);
  await tick();
  const titles = () => p.byClass('stream-row-title').map(n => n.props.text);
  assert.deepEqual(titles(), ['B 1080p','A 720p']);
  p.control('sort').onChange('sizeDesc');
  assert.deepEqual(titles(), ['A 720p','B 1080p']);
  p.control('filters').onChange(['quality:1080p']);
  assert.deepEqual(titles(), ['B 1080p']);
  await p.click('release-1');
  assert.equal(selector(p).episodes.length,3);
  await choose(p,'0');
  assert.equal(p.state().resolve.activeEpisodeId, '0');
  assert.equal(p.state().resolve.context.media.mediaId, 'mal:60636');
  assert.equal(p.state().info.mount, 'inline');
  assert.equal(p.state().panel.episodes.length, 3);
  assert.ok(p.state().panel.episodes.every(f => !('url' in f) && !('headers' in f)));
  p.state().panel.onClose();
  assert.deepEqual(titles(), ['B 1080p']);
  await p.click('back');
  assert.equal(p.state().url, '/media/tv/42');
});

test('direct MAL URL waits for the verified catalog and survives rerender without a second search', async () => {
  const {registerTorrentUI} = await import('../ui/index.js');
  const calls = [];
  let destination;
  sdk.ui.navigateTo = path => { destination = path; };
  const id = 'fixture-source';
  registerTorrentUI({id,search:async context => {calls.push(context); return streams;}});
  const slot = registrations.slots.at(-1);
  assert.equal(slot.id,id);
  const query = {type:'tv',titleId:media.titleId,mediaId:media.mediaId,videoId:'v:1'};
  const streamPage = {...props.streamPage,returnTo:'/media/series/mal%3A269?g=mal%3A60636'};
  slot.render({query,streamPage,loadingMediaDetails:true});
  await tick();
  assert.equal(calls.length,0);
  const context = {media:{...media,videoId:'v:1'},type:'tv',tmdbId:0,season:0,episode:1};
  slot.render({query,streamPage,context});
  await tick();
  const {layout} = slot.render({query,streamPage:{...streamPage,canPlay:false},context});
  assert.equal(calls.length,1);
  assert.deepEqual([calls[0].workId,calls[0].entryId,calls[0].episodeId,calls[0].tmdbId,calls[0].season],
    ['mal:269','mal:60636','v:1',undefined,0]);
  nodes(layout).find(n=>n.props.id === 'back').props.onClick();
  assert.equal(destination,streamPage.returnTo);
});

test('binding dialog groups scope choices and keeps long filenames on both steps',async()=>{
  const fileName='Очень длинное имя.S01E01.'+'x'.repeat(100)+'.mkv';
  const p=await setup({getEpisodes:async()=>({episodes:files.map(f=>({...f,fileName,season:1}))})});
  await tick();
  await p.click('bindings-0');
  assert.equal(p.byClass('torrent-binding-modal')[0].type,'Modal');
  assert.equal(p.control('binding-file').options[0].label,fileName);
  assert.deepEqual(p.byClass('binding-choice').map(n=>n.props.id),['pin','anchor','bind-season']);
  await p.click('pin');
  assert.equal(p.byClass('binding-filename')[0].props.text,fileName);
  assert.ok(p.control('apply-binding'));
  await p.click('picker-back');
  assert.equal(p.control('binding-file').selected,'0');
  await p.click('cancel-binding');
  assert.equal(p.byClass('torrent-binding-modal').length,0);
});

test('MAL anchor binds only the selected tail, guest cannot launch a file', async () => {
  const p = await setup();
  await tick();
  await p.click('bindings-1');
  p.control('binding-file').onChange('5');
  await p.click('anchor');
  await p.click('apply-binding');
  assert.deepEqual(p.state().binding, {fileId:'5', mode:'anchor', scopeFileIds:['5','7'],
    armTarget:{workId:'mal:269',entryId:'mal:60636',episodeId:'v:1'}});
  p.render({...props.streamPage, canPlay:false, canReorder:false});
  await choose(p,'5');
  assert.equal(p.state().resolve, undefined);
});

test('inspection offers cancellation only at 8s, ignores early close and discarded results', async t => {
  t.mock.timers.enable({apis:['setTimeout']});
  let finish;
  const p = await setup({getEpisodes:() => new Promise(resolve => { finish = resolve; })});
  await tick();
  const pending = p.click('release-0');
  await tick();
  const [modal] = p.byClass('torrent-loading-modal-container');
  assert.equal(modal.type,'Modal');
  assert.deepEqual(p.byClass('potok-modal-backdrop-standard'),[modal]);
  assert.equal(modal.props.closeOnBackdrop,false);
  modal.props.onClose();
  t.mock.timers.tick(7999);
  assert.equal(p.control('cancel'),undefined);
  assert.equal(p.control('cancel-x'),undefined);
  t.mock.timers.tick(1);
  assert.ok(p.control('cancel-x'));
  assert.ok(modal.props.className.split(' ').includes('potok-torrent-page'));
  assert.equal(p.byClass('torrent-loading-modal')[0].props.className,'torrent-loading-modal');
  await p.click('cancel');
  finish({episodes:[files[0]]});
  await pending;
  assert.equal(p.byClass('stream-row').length, 2);
  assert.equal(p.state().info, undefined);
});

test('inspection timeout is cleared on failure, success and route replacement',async t => {
  const timers = new Map();
  t.mock.method(globalThis,'setTimeout',(fn,ms) => {
    assert.equal(ms,8000);
    timers.set(fn,ms);
    return fn;
  });
  t.mock.method(globalThis,'clearTimeout',fn => timers.delete(fn));
  let finish;
  const p = await setup({getEpisodes:() => new Promise(resolve => {finish = resolve;})});
  await tick();
  const first = p.click('release-1');
  const [late] = timers.keys();
  finish({episodes:[]});
  await first;
  assert.equal(timers.size,0);
  const second = p.click('retry');
  assert.equal(timers.size,1);
  late();
  assert.equal(p.control('cancel'),undefined);
  finish({episodes:files});
  await second;
  assert.equal(timers.size,0);
  selector(p).onClose();
  const third = p.click('release-1');
  assert.equal(timers.size,1);
  p.render({...props.streamPage,sourcesEmpty:true});
  assert.equal(timers.size,0);
  finish({episodes:[files[0]]});
  await third;
  assert.equal(p.state().info,undefined);
});

test('native selector receives progress identities without private watch state',async () => {
  const episodes = Array.from({length:42},(_,i) => ({
    id:String(i),progressId:`hash:${i}`,fileName:`${i}.mkv`,season:1,
    mediaId:'mal:60636',videoId:`v:${i}`,resolutionState:i ? 'unresolved' : 'resolved',
    isWatched:true,progressSeconds:123,durationSeconds:2400,
  }));
  const p = await setup({getEpisodes:async () => ({episodes})});
  await tick();
  p.render({...modern,features:{reorder:1,playbackProgress:1}});
  await p.click('release-0');
  const panel = selector(p);
  assert.equal(panel.episodes.length,42);
  assert.equal(panel.episodes[0].progressId,'hash:0');
  assert.equal(panel.episodes[0].videoId,'v:0');
  assert.equal(panel.episodes[1].progressId,'hash:1');
  assert.doesNotMatch(JSON.stringify(panel),/isWatched|progressSeconds|durationSeconds|02:03/);
  await choose(p,'1');
  assert.doesNotMatch(JSON.stringify(p.state().panel),/isWatched|progressSeconds|durationSeconds/);
});

test('comparison separates web formats, numeric resolution, HDR and voice; picks follow filters',async () => {
  const p=await setup({search:async()=>[
    {title:'Bleach S01E02 WEB-DL',quality:'1080',tags:['SDR'],voices:['Studio'],size:400,seeds:90},
    {title:'Bleach S01E02 WEB-DLRip',quality:'720',size:200,seeds:70},
    {title:'Bleach S01E02 WEB-DL HDR',quality:'2160',size:800,seeds:40},
    {title:'Bleach S01E03 WEB-DL',quality:'1080',size:150,seeds:10},
  ]});
  await tick();
  assert.equal(p.byClass('quick-choice').length,3);
  await p.click('toggle-quick');
  assert.equal(p.byClass('quick-choice').length,0);
  assert.equal(p.byClass('stream-row').length,4);
  await p.click('toggle-quick');
  assert.equal(p.byClass('quick-choice').length,3);
  assert.ok(p.control('filters').options.some(o=>o.value==='format:WEB-DLRip'));
  p.control('filters').onChange(['format:WEB-DL','voice:Studio','range:SDR','quality:1080p']);
  assert.equal(p.byClass('stream-row').length,1);
  assert.ok(p.control('release-0'));
  assert.equal(p.byClass('quick-choice').length,0);
  await p.click('quality-2160p');
  assert.equal(p.byClass('stream-row').length,0);
  await p.click('clear-filters');
  assert.equal(p.byClass('stream-row').length,4);
});

test('quick picks compare equivalent season packs and keep other episodes out',async()=>{
  const {quickChoices,releaseInfo,results}=await import('../data/page.js');
  const streams=[
    {title:'Гарри Поттер / Harry Potter [01x01-02 из 08] (2026) WEB-DL 1080p',size:900,seeds:1322},
    {title:'Гарри Поттер 1 сезон (1-2 из 8) / Harry Potter (2026) WEBRip 720p',size:420,seeds:29},
    {title:'Гарри Поттер / Harry Potter [01х01-02 из 08] (2026) WEB-DL 2160p',size:1600,seeds:1260},
    {title:'Гарри Поттер / Harry Potter [01x03-04 из 08] (2026) WEB-DL 1080p',size:600,seeds:1900},
  ];
  const info=streams.map(releaseInfo);
  const list=results({streams,season:'1'},info);
  assert.equal(list.length,4);
  assert.deepEqual(quickChoices(list,info,{type:'tv',season:1,episode:2}).map(c=>c.entry.index),[0,1,2]);
});

test('filter content matches the three Web sections; catalog KP rating and backdrop are retained',async () => {
  const part = {...media.parts[0],kpRating:7.6,backdropSrc:'https://test.invalid/cloud.jpg'};
  const p = await setup({search:async () => streams.map(s=>({...s,season:1}))},
    {context:{media:{...media,parts:[part]}}});
  await tick();
  assert.equal(p.byClass('kp-rating-badge')[0].props.text,'КП 7.6');
  assert.equal(p.byClass('streams-page-backdrop')[0].props.src,part.backdropSrc);
  const filters = () => p.control('filters');
  assert.deepEqual(nodes(p.state().tree).filter(n=>n.type==='Select').map(n=>n.props.id),['sort','filters']);
  assert.equal(filters().options.filter(o=>o.type==='header').length,3);
  assert.equal(filters().multiple,true);
  assert.deepEqual(filters().selected,[]);
  assert.equal(p.byClass('streams-search').length,0);
  filters().onChange(['quality:720p','season:1','tracker:A']);
  assert.equal(p.byClass('stream-row').length,1);
  filters().onChange([...filters().selected,'quality:1080p']);
  assert.deepEqual(filters().selected,['quality:1080p','season:1','tracker:A']);
  assert.equal(p.byClass('stream-row').length,0);
  filters().onChange(filters().resetValue);
  assert.equal(p.byClass('torrent-choices').length,0);
  assert.equal(p.byClass('stream-row').length,2);
});

test('only explicit release selection starts a sole unidentified file, exactly once', async () => {
  let finish;
  const starts = [];
  const p = await setup({
    getEpisodes:() => new Promise(resolve => {finish = resolve;}),
    getPlaybackInfo:async input => {
      starts.push(input.activeEpisodeId);
      return {playlistIndex:0,playlist:[{id:'0',streamUrl:'https://test.invalid/file'}]};
    },
  });
  await tick();
  assert.deepEqual(starts,[]);
  const pending = p.click('release-0');
  await tick();
  assert.deepEqual(starts,[]);
  finish({episodes:[files[0]],parsingSuspect:true});
  await pending;
  assert.deepEqual(starts,['0']);
  assert.equal(p.state().info?.mount,'inline');
  assert.equal(p.state().panel,undefined);
  assert.equal(p.state().tree.type,'InlinePlayer');
  p.render();
  assert.equal(p.state().tree.type,'InlinePlayer');
  assert.deepEqual(starts,['0']);
});

test('binding refresh from many files to one never launches playback', async () => {
  let inspections = 0;
  const p = await setup({getEpisodes:async () => ({episodes:++inspections === 1 ? files : [files[0]]})});
  await tick();
  await p.click('bindings-0');
  await p.click('pin');
  await p.click('apply-binding');
  assert.equal(inspections,2);
  assert.equal(selector(p).episodes.length,1);
  assert.equal(selector(p).presentation,'modal','a one-item inline rail would be hidden');
  assert.equal(p.state().resolve,undefined);
});

test('opening bindings on a single file does not autoplay; guests cannot open them',async () => {
  const p = await setup({getEpisodes:async()=>({episodes:[files[0]]})});
  await tick();
  await p.click('bindings-0');
  assert.ok(p.control('pin'));
  assert.equal(p.state().info,undefined);
  await p.click('cancel-binding');
  p.render({...props.streamPage,canEdit:false});
  assert.equal(p.control('bindings-0'),undefined);
});

test('a failed source switch keeps the native panel usable for a retry',async () => {
  const started = [];
  const p = await setup({getPlaybackInfo:async ({activeEpisodeId:id})=>{
    started.push(id);
    if (id === '5') throw Error('unavailable');
    return {playlistIndex:0,playlist:[{id,streamUrl:'https://test.invalid/file'}]};
  }});
  await tick();
  await p.click('release-1');
  await choose(p,'0');
  await p.state().panel.onPlay({id:'5'});
  await p.state().panel.onPlay({id:'7'});
  assert.deepEqual(started,['0','5','7']);
});

test('metadata cancel returns once and late catalog data cannot start a search', async () => {
  let calls = 0;
  const initial = {loadingMediaDetails:true};
  const p = await setup({search:async () => { calls++; return streams; }},initial);
  const cancel = p.control('refresh');
  assert.equal(cancel.disabled,false);
  await p.click('refresh');
  assert.equal(p.state().url,props.streamPage.returnTo);
  initial.loadingMediaDetails = false;
  p.render();
  await tick();
  assert.equal(calls,0);
  await p.click('refresh');
  assert.equal(calls,1);
  cancel.onClick();
  assert.equal(p.byClass('stream-row').length,2);
});

test('returning to the same route starts a fresh search and ignores the earlier response',async () => {
  let finish;
  const p = await setup({search:() => finish ? streams : new Promise(resolve => {finish = resolve;})});
  await tick();
  await p.click('back');
  p.render();
  await tick();
  finish([]);
  await tick();
  assert.equal(p.byClass('stream-row').length,2);
});

test('poster fallback and filter icons follow the Web sidebar and toolbar',async () => {
  const p = await setup();
  await tick();
  assert.equal(p.byClass('streams-poster-fallback')[0]?.props.text,'Bleach');
  assert.equal(p.control('filters').icon,'funnel');
  p.control('sort').onChange('sizeDesc');
  assert.equal(p.control('sort').icon,'circle-arrow-up');
  assert.equal(p.control('sort').selected,'sizeDesc');
  assert.ok(p.control('filters').options.some(o=>o.value==='quality:all'));
});

test('metadata skeleton, no source, empty and failed searches have separate actions', async () => {
  const pending = await setup({}, {loadingMediaDetails:true});
  assert.equal(pending.byClass('skeleton-loading').length,1);
  assert.equal(pending.byClass('stream-skeleton-row').length,4);
  assert.equal(pending.byClass('streams-mobile-media-header').length,0);
  const noSources = await setup({}, {streamPage:{...props.streamPage,sourcesEmpty:true}});
  await noSources.click('retry');
  assert.equal(noSources.state().url,'/settings?section=extensions');
  const empty = await setup({search:async () => []});
  await tick();
  assert.equal(empty.byClass('stream-empty-state').length,1);
  assert.equal(empty.byClass('stream-empty-retry').length,0);
  const failed = await setup({search:async () => { throw Error('private backend URL'); }});
  await tick();
  assert.equal(failed.byClass('stream-empty-retry').length,1);
  assert.ok(!JSON.stringify(failed.byClass('stream-empty-state')).includes('private backend URL'));
});

test('partial batches keep four skeletons; cancellation ignores late results', async () => {
  let finish;
  const p = await setup({search:(_,batch) => {
    batch([streams[0]]);
    return new Promise(resolve => {finish = resolve;});
  }},{streamPage:{...props.streamPage,searchStartedAt:Date.now()-4000}});
  await tick();
  assert.equal(p.byClass('stream-skeleton-row').length,4);
  assert.equal(p.byClass('stream-row').length,1);
  assert.match(p.control('refresh').text,/1:26/);
  await p.click('refresh');
  finish(streams);
  await tick();
  assert.equal(p.byClass('stream-row').length,1);
  assert.equal(p.byClass('stream-skeleton-row').length,0);
});

test('pinned result is merged by hash; tokens and display order survive reordering', async () => {
  const rows = streams.map((item,i) => ({...item,hash:String(i).repeat(40),voice:'Дубляж, Original, Субтитры'}));
  const p = await setup({search:async () => rows},{streamPage:{...props.streamPage,lastSelected:{hash:rows[0].hash,title:'old'}}});
  await tick();
  assert.equal(p.byClass('stream-row--last').length,1);
  assert.deepEqual(p.byClass('stream-row-title').map(n=>n.props.text),['A 720p','B 1080p']);
  assert.equal(p.byClass('stream-voices')[0].props.text,'Дубляж · Original · Субтитры');
  assert.deepEqual(p.byClass('stream-tag-badge').map(n=>n.props.text),['720p','1080p']);
  assert.equal(p.byClass('streams-mobile-media-header__poster').length,0);
  await p.click('release-0');
  const {episodes,onReorder} = selector(p);
  onReorder([episodes[1],episodes[0],episodes[2]]);
  await choose(p,'5');
  assert.deepEqual(p.state().resolve.episodes.map(f=>f.id),['5','0','7']);
  assert.equal(p.state().resolve.activeEpisodeId,'5');
});

test('permission revoked during resolution prevents the playback effect', async () => {
  let finish;
  const p = await setup({getPlaybackInfo:() => new Promise(resolve => {finish = resolve;})});
  await tick();
  await p.click('release-0');
  const pending = choose(p,'0');
  p.render({...props.streamPage,canPlay:false,canReorder:false,canEdit:false});
  finish({playlistIndex:0,playlist:[{id:'0',streamUrl:'https://test.invalid/file'}]});
  await pending;
  assert.equal(p.state().info,undefined);
  assert.equal(p.state().panel,undefined);
});

test('a successful play persists only the hash and restores without a backend', async t => {
  const saved = new Map();
  t.mock.method(sdk.storage.local,'getItem',async key => saved.get(key));
  t.mock.method(sdk.storage.local,'setItem',async (key,value) => saved.set(key,value));
  const release = {...streams[0],hash:'a'.repeat(40),backend:'torrentgo',magnet:'magnet:private',url:'https://test.invalid/private'};
  const p = await setup({search:async () => [release]});
  await tick();
  await p.click('release-0');
  assert.equal(saved.size,0);
  await choose(p,'5');
  assert.equal(saved.size,1);
  assert.deepEqual([...saved.values()],[release.hash]);
  let selected;
  const restored = await setup({search:async () => [],getEpisodes:async stream=>{
    selected=stream;
    return {episodes:files};
  }});
  await tick();
  assert.equal(restored.byClass('stream-row--last').length,1);
  assert.equal(restored.byClass('stream-row-last-hint').length,1);
  await restored.click('release--1');
  assert.deepEqual(selected,{hash:release.hash,title:'Bleach'});
});

test('legacy last release ignores old backend and uses the fresh search result',async t=>{
  const hash='b'.repeat(40);
  const old={hash,title:'old',backend:'torrentgo',torrentBackend:'torrentgo'};
  const live={hash,title:'new',backend:'torrserver'};
  t.mock.method(sdk.storage.local,'getItem',async()=>old);
  const migrate=t.mock.method(sdk.storage.local,'setItem',async()=>{});
  let selected;
  const p=await setup({search:async()=>[live],getEpisodes:async stream=>{
    selected=stream;
    return {episodes:files};
  }});
  await tick();
  assert.equal(p.byClass('stream-row').length,1);
  assert.equal(migrate.mock.calls[0].arguments[1],hash);
  await p.click('release-0');
  assert.deepEqual(selected,live);
  const missing=await setup({search:async()=>[],getEpisodes:async stream=>{
    selected=stream;
    return {episodes:files};
  }});
  await tick();
  await missing.click('release--1');
  assert.deepEqual(selected,{hash,title:'Bleach'});
});
