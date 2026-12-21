import test from 'node:test';
import assert from 'node:assert/strict';
import * as page from '../data/page.js';

const hash = 'a'.repeat(40);
const now = Date.UTC(2026,11,21,12);
const published = seconds=>new Date(now-seconds*1000).toISOString();
const day = 86400;

test('publication time follows Web 93be3d8 with and without Intl, including Russian plural forms',t=>{
  t.mock.method(Date,'now',()=>now);
  const cases = [
    [-3600,'через 3\u00a0600 секунд','in 3,600 seconds'],
    [-1,'через 1 секунду','in 1 second'],[0,'сейчас','now'],
    [1,'1 секунду назад','1 second ago'],[12,'12 секунд назад','12 seconds ago'],
    [22,'22 секунды назад','22 seconds ago'],[59,'59 секунд назад','59 seconds ago'],
    [60,'1 минуту назад','1 minute ago'],[1260,'21 минуту назад','21 minutes ago'],
    [3599,'59 минут назад','59 minutes ago'],[3600,'1 час назад','1 hour ago'],
    [day-1,'23 часа назад','23 hours ago'],[day,'вчера','yesterday'],[2*day,'позавчера','2 days ago'],
    [11*day,'11 дней назад','11 days ago'],[21*day,'21 день назад','21 days ago'],
    [30*day+day-1,'в этом месяце','this month'],[31*day,'в прошлом месяце','last month'],
    [61*day,'2 месяца назад','2 months ago'],[365*day-1,'11 месяцев назад','11 months ago'],
    [365*day,'в прошлом году','last year'],[729*day,'в прошлом году','last year'],
    [730*day,'2 года назад','2 years ago'],[5*365*day,'5 лет назад','5 years ago'],
  ];
  function verify() {
    for (const [seconds,ru,en] of cases) {
      assert.equal(page.formatPublishDate(published(seconds),'ru-RU'),ru,`ru: ${seconds}`);
      assert.equal(page.formatPublishDate(published(seconds),'en-US'),en,`en: ${seconds}`);
    }
    assert.equal(page.formatPublishDate('unknown'),'unknown');
    assert.equal(page.formatPublishDate(''),'');
  }
  verify();
  assert.equal(page.formatPublishDate(published(day),'fr-FR'),'hier');
  const intl = globalThis.Intl;
  try {
    globalThis.Intl = undefined;
    verify();
    assert.equal(page.formatPublishDate(published(day),'fr-FR'),'2026-12-20');
    assert.equal(page.formatPublishDate(published(365*day)),'в прошлом году');
  } finally { globalThis.Intl = intl; }
});
const streams = [
  {hash,title:'Show S01 1080p WEB-DL HDR (2023)',seeds:2,size:1024,seasons:[1,2],provider:'A',
    magnet:'magnet:?private',override:{label:'stale'}},
  {title:'Opaque',seeds:7,size:512,provider:'B',url:'https://private.invalid'},
];

test('rows retain live values and filter/sort like Web, with private references outside UI',()=>{
  const {rows,seasons,trackers} = page.buildStreamList(streams,{locale:'en'});
  assert.deepEqual(seasons,[1,2]);
  assert.deepEqual(trackers,['A','B']);
  assert.equal(rows[0].raw,streams[1]);
  assert.equal(rows[1].ui.sizeLabel,'1 kB');
  assert.deepEqual(rows[1].ui.badges,['1080p','WEB-DL','HDR','2023']);
  assert.doesNotMatch(JSON.stringify(rows.map(r=>r.ui)),/private|stale|override/);
  const filtered = page.buildStreamList(streams,{seasonFilter:'none',lastSelected:{hash},busyStream:streams[0]});
  assert.equal(filtered.count,1);
  assert.equal(filtered.rows[0].ui.isLastSelected,true);
  assert.equal(filtered.rows[0].ui.isBusy,true);
  assert.equal(filtered.rows[0].ui.seeders,2);
  assert.equal(page.buildStreamList(streams,{qualityFilter:'720p',loading:true}).showSkeletons,true);
  assert.equal(page.buildStreamList([]).showEmpty,true);
});

test('MAL context, canonical groups, duplicate exclusion and scoped anchor preserve identities',()=>{
  const media = {titleId:'mal:1',mediaId:'mal:2',parts:[{id:'mal:2',title:'Second',externalIds:{tmdb:13},
    videos:[{id:'v',season:1,episode:2,title:'My episode',isFiller:true},{id:'dup'},{id:'dup'}]}]};
  const context = page.mediaContext({mediaType:'tv',context:{media}});
  assert.equal(context.workId,'mal:1');
  assert.equal(context.tmdbId,13);
  assert.equal(context.title,'Second');
  const layout = page.bindingLayout(media,'en');
  assert.equal(layout.groups[0].episodes.length,1);
  const target = layout.groups[0].episodes[0].target;
  assert.deepEqual(target,{workId:'mal:1',entryId:'mal:2',episodeId:'v'});
  const sections = page.buildEpisodeSourceSections([{id:'0',resolutionState:'unresolved'},
    {id:'7',mediaId:'mal:2',resolutionState:'resolved'},{id:'9',resolutionState:'ambiguous'}]);
  assert.deepEqual(sections.map(s=>s.key),['arm:mal:2','_']);
  assert.equal(sections[1].rawFirstEp,undefined);
  assert.deepEqual(page.buildEpisodeBindingOverride({target,sections,editingSectionKey:'_'}),
    {fileId:'0',mode:'anchor',armTarget:target,scopeFileIds:['0','9']});
});
