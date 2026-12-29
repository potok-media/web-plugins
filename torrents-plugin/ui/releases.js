import { button, col, heading, iconButton, image, node, row, text, titleSearch } from './nodes.js';
import { t } from './labels.js';
import { defaults, formatPublishDate, isSameStream, quickChoices, releaseInfo, results, seeds, size, sorters, tracker } from '../data/page.js';

export function skeletons() {
  const pulse = cls => col(`skeleton-pulse skeleton-${cls}`);
  return Array.from({length:4},()=>row('stream-skeleton-row',pulse('badge'),
    col('skeleton-copy',pulse('title'),pulse('text-small')),pulse('size')));
}

const qualityName = value => ({all:t('all'),'2160p':'4K','480p':'SD'})[value] || value;
const join = values => values.filter(Boolean).join(' · ');
const mark = choice => text('choice-mark',`${{best:'☆',light:'↓',ultra:'◇'}[choice.kind]}  ${t(choice.label)}`);

function quickSection(choices,info,s,a) {
  if(!choices.length) return null;
  const {seasonNumbers,start,end}=info[choices[0].entry.index];
  const episodes=s.context.type==='tv' && join([
    t('seasonNumber',{count:seasonNumbers[0]}),`${t('episode')} ${start}${end!==start?`–${end}`:''}`,
  ]);
  return col('source-picks',
    button('toggle-quick','quick-toggle',join([t('quick'),episodes]),()=>a.change({hideQuick:!s.hideQuick}),
      s.hideQuick?'chevron-down':'chevron-up'),
    !s.hideQuick && row('quick-list',choices.map(c=>quickCard(c,info[c.entry.index],s,a))));
}

function quickCard({entry:{item,index},...choice}, info, s, a) {
  const details=join([qualityName(info.quality),info.format,info.range]);
  const summary=join([size(item),`↑ ${seeds(item)}`,info.voices.join(', ')]);
  return col(`quick-choice choice-${choice.kind}`,mark(choice),
    text('quick-format',details || tracker(item)),text('quick-meta',summary),
    button(`quick-${index}`,'stream-row-hit',join([t(choice.label),details,summary,item.title]),
      ()=>a.inspect(item),undefined,!!s.busy));
}

function release({item,index}, info, choice, s, a) {
  const last=isSameStream(s.last,item);
  const title=item.title || tracker(item) || t('tracker');
  const compact=title.split(/\s\/\s|\s[\[(]|\sS\d+E\d+/i)[0].trim();
  const episodes=title.match(/(?:s\d+e\d+(?:-e?\d+)?|\d{1,2}[xх]\d+[-–]\d+|серии?:?\s*\d+[-–]\d+|\d+[-–]\d+ из \d+|\d+ серия)/i)?.[0];
  const subtitle=join([item.year,episodes,item.codec,/Dolby Vision|\bDV\b/i.test(title)&&'Dolby Vision',
    item.publishDate && formatPublishDate(item.publishDate)]);
  const count=item.seeds ?? item.seeders;
  const peers=item.peers ?? item.leechers;
  const label=join([title,info.voices.join(', '),tracker(item),size(item),
    count!=null && `${t('seeds')} ${count}`,peers!=null && `${t('peers')} ${peers}`]);
  const expanded=s.details===index;
  return node('VStack',`stream-row${last?' stream-row--last':''}${choice?` choice-${choice.kind}`:''}`,
    {id:`stream-card-${index}`,spacing:0},
    col('source-quality',text('stream-tag-badge',join([qualityName(info.quality),info.range]) || '—'),
      info.format && text('source-format',info.format)),
    col('source-name',heading('stream-row-title',compact || title,3),subtitle && text('source-meta',subtitle),
      last && text('source-last',t('lastUsed')),choice && mark(choice),
      last && index<0 && !s.searching && text('stream-row-last-hint',t('missing'))),
    text('stream-voices',info.voices.join(' · ') || t('unknown')),
    text('tracker-name',tracker(item) || '—'),text('source-size',size(item) || '—'),
    text('source-seeds',count==null?'—':`↑ ${count}`),
    expanded && text('source-original',join([title,peers!=null && `${t('peers')} ${peers}`])),
    button(`release-${index}`,'stream-row-hit',label,()=>a.inspect(item),undefined,!!s.busy),
    iconButton(`details-${index}`,'source-details',expanded?'x':'info',
      `${t(expanded?'close':'options')}: ${title}`,()=>a.change({details:expanded?null:index}),!!s.busy),
    s.access.canEdit && iconButton(`bindings-${index}`,'stream-binding-action','pencil',
      `${t('edit')}: ${title}`,()=>a.inspect(item,true),!!s.busy));
}

function toolbar(s,a,count,info) {
  const unique=values=>[...new Set(values.filter(Boolean))];
  const available=unique(info.flatMap(i=>i.seasonNumbers)).sort((a,b)=>a-b).map(String);
  const qualities=['all','2160p','1080p','720p','480p'];
  const options=[],selected=[],filters=new Map();
  function group(key,values,label) {
    if(options.length) options.push({type:'divider'});
    options.push({type:'header',label:t(key)});
    for(const value of values) {
      const id=`${key}:${value}`;
      filters.set(id,{key,value});
      options.push({value:id,label:label(value)});
    }
    if(s[key]!==defaults[key]) selected.push(`${key}:${s[key]}`);
  }
  group('quality',qualities,v=>v==='all'?t('allQuality'):qualityName(v));
  if(available.length || s.season!=='all') group('season',['all',...available,'none'],
    v=>available.includes(v)?t('seasonNumber',{count:Number(v)}):t(v==='all'?'allSeasons':v));
  group('tracker',['all',...unique(s.streams.map(tracker))],v=>v==='all'?t('allTrackers'):v);
  for(const key of ['format','voice','range']) {
    const values=unique(info.flatMap(i=>key==='voice'?i.voices:i[key]));
    if(values.length || s[key]!=='all') group(key,['all',...values.sort()],v=>v==='all'?t('all'):v);
  }
  function changeFilters(ids) {
    if(!Array.isArray(ids)) return;
    const next={...defaults};
    for(const id of ids) {
      const filter=filters.get(id);
      if(filter) next[filter.key]=filter.value;
    }
    a.change({...next,limit:40});
  }
  return col('source-tools',row('streams-results-header',
    text('streams-results-count',t('count',{count})),
    row('quality-tabs',qualities.filter(q=>q==='all'||q===s.quality||info.some(i=>i.quality===q))
      .map(q=>button(`quality-${q}`,`quality-tab${q===s.quality?' active':''}`,qualityName(q),
        ()=>a.change({quality:q,limit:40})))),
    row('streams-header-actions',
      node('Select','torrent-sort',{
        id:'sort',variant:'glass',selected:s.sort,resetValue:s.sort,
        icon:{seedersDesc:'flame',publishDateDesc:'calendar',sizeDesc:'circle-arrow-up',sizeAsc:'circle-arrow-down'}[s.sort],
        options:Object.keys(sorters).map(value=>({value,label:t(value)})),
        onChange:sort=>{if(Object.hasOwn(sorters,sort)) a.change({sort,limit:40});},
      }),
      node('Select','torrent-filters',{
        id:'filters',variant:'glass',icon:'funnel',label:t('filters'),multiple:true,
        options,selected,closeOnSelect:false,resetLabel:t('reset'),resetValue:[],onChange:changeFilters,
      }),
      s.searching?button('refresh','filter-btn-trigger',
        `${t('cancel')} ${Math.floor(s.remaining/60)}:${String(s.remaining%60).padStart(2,'0')}`,a.search,'x')
        :iconButton('refresh','source-refresh','rotate-cw',t('refresh'),a.search))),
    selected.length>0 && row('source-active',
      text('source-meta',join(selected.map(id=>options.find(o=>o.value===id)?.label))),
      button('clear-filters','source-clear',t('reset'),()=>changeFilters([]))));
}

export function browser(s,a) {
  const m=s.context;
  const info=s.streams.map(releaseInfo);
  const list=results(s,info);
  const pinned=s.streams.findIndex(item=>isSameStream(item,s.last));
  const showLast=s.last && (list.some(e=>e.index===pinned)||(!s.manualTitle && Object.keys(defaults).every(k=>s[k]===defaults[k])));
  const choices=s.searching?[]:quickChoices(list,info,m);
  const visible=list.filter(entry=>entry.index!==pinned).slice(0,s.limit);
  const empty=(label,action,fn)=>col('stream-empty-state',
    text('stream-empty-state-text',label),
    action && button(action==='setup'?'setup':'retry','stream-empty-retry',t(action),fn));
  const render=entry=>release(entry,info[entry.index] || releaseInfo(entry.item),
    choices.find(c=>c.entry.index===entry.index),s,a);
  const hero=col(`source-hero${s.access.loadingMediaDetails?' skeleton-loading':''}`,
    image('streams-page-backdrop',m.backdropSrc || m.posterSrc),
    iconButton('back','source-back','arrow-left',t('back'),a.back),
    heading(`source-title${m.posterSrc?'':' streams-poster-fallback'}`,m.title || ''),
    row('source-caption',m.originalTitle && m.originalTitle!==m.title && text('',m.originalTitle),
      m.year && text('',m.year),m.imdbRating && text('',`IMDb ${Number(m.imdbRating).toFixed(1)}`),
      m.kpRating && text('kp-rating-badge',`КП ${Number(m.kpRating).toFixed(1)}`),m.ageRating && text('',m.ageRating)));
  return col('streams-page-layout streams-page-layout--browser',hero,
    col('streams-results-track',
      titleSearch(s,a),
      !s.setup && toolbar(s,a,list.length,info),
      s.warnings?.map(text=>node('Alert','',{variant:'warning',text})),
      s.setup?empty(s.error,'setup',a.setup):
        s.error && empty(s.error,'retry',s.stream?()=>a.inspect(s.stream):a.search),
      quickSection(choices,info,s,a),
      (visible.length || showLast) && row('source-columns',
        ['quality','title','voice','tracker','size','sharing'].map(key=>text(`column-${key}`,t(key)))),
      showLast && render({item:s.streams[pinned] || s.last,index:pinned}),
      visible.map(render),
      list.length>visible.length+Number(list.some(e=>e.index===pinned)) &&
        button('more','filter-btn-trigger',t('more'),()=>a.change({limit:s.limit+40})),
      s.searching && skeletons(),
      !s.error && !s.searching && !list.length && !showLast &&
        (s.access.sourcesEmpty?empty(t('noSources'),'extensions',a.settings):empty(t('empty')))));
}
