import { button, col, heading, iconButton, image, node, row, text } from './nodes.js';
import { t } from './labels.js';
import { defaults, formatPublishDate, isSameStream, releaseTags, results, seasons, seeds, size, sorters, tracker, voiceLabels } from '../data/page.js';

export function skeletons() {
  const pulse = cls => col(`skeleton-pulse ${cls}`);
  return Array.from({length:4}, () => col('stream-skeleton-row',
    row('stream-header-row',
      col('stream-skeleton-header-left', pulse('skeleton-title'),
        row('skeleton-badge-row', Array.from({length:3}, () => pulse('skeleton-badge')))),
      pulse('skeleton-size')),
    row('stream-footer-row stream-skeleton-footer-separator',
      row('skeleton-footer-left', pulse('skeleton-text-small'), pulse('skeleton-text-xs')),
      row('skeleton-footer-right', pulse('skeleton-text-xs'), pulse('skeleton-text-xs')))));
}

function release({item,index}, s, a) {
  const busy = isSameStream(s.stream,item) && s.busy;
  const last = isSameStream(s.last,item);
  const title = item.title || tracker(item) || t('tracker');
  const voices = voiceLabels(item);
  const tags = [...new Set(releaseTags(item))].slice(0, 6);
  const stat = (key, value, icon, color) => row(`stream-stat-item ${key}`,
    text('stat-label', t(key)), text(`stat-icon ${color}`, icon), text('stream-peer-num', value));
  const stats = [item.seeds,item.seeders,item.peers,item.leechers].some(n => n != null);
  const card = col(`stream-row${last ? ' stream-row--last' : ''}${busy ? ' stream-row--busy stream-row--active' : ''}`,
    row('stream-header-row',
      col('stream-row-header-left', heading('stream-title-text stream-row-title', title, 3),
        last && index < 0 && !s.searching && text('stream-row-last-hint',t('missing'))),
      size(item) && text('stream-size-badge stream-size-badge-fixed', size(item))),
    (tags.length || voices.length) ? row('stream-badges-row',
      tags.map(v => text('stream-tag-badge', v)),
      voices.length > 0 && text('stream-voices', voices.join(' · '))) : null,
    row('stream-footer-row stream-row-footer-separator',
      row('stream-footer-left', item.publishDate && text('stream-date', formatPublishDate(item.publishDate)),
        tracker(item) && text('tracker-name', tracker(item))),
      row('stream-footer-right', busy && col('stream-row-busy-spinner',col('spinner-outer')),
        stats ? [stat('seeds', seeds(item), '▲', 'green'),stat('peers', item.peers ?? item.leechers ?? 0,'▼','grey')]
          : row('stream-play-action',text('stream-play-icon','▶'),text('stream-watch',t('watch'))))),
    button(`release-${index}`, 'stream-row-hit', title, () => a.inspect(item), undefined, !!s.busy),
    s.access.canEdit && iconButton(`bindings-${index}`, 'stream-binding-action', 'pencil',
      `${t('edit')}: ${title}`, () => a.inspect(item,true), !!s.busy));
  return last ? col('stream-row-last-shell', text('stream-row-last-caption',t('last')), card) : card;
}

function toolbar(s, a, count) {
  const available = [...new Set(s.streams.flatMap(seasons))].sort((a,b) => a-b).map(String);
  const trackers = [...new Set(s.streams.map(tracker).filter(Boolean))];
  const active = Object.keys(defaults).some(k => s[k] !== defaults[k]);
  function options(key, values, label) {
    return values.map((value,i) => button(`${key}-${key === 'tracker' ? i : value}`,
      `filter-popover-item${s[key] === value ? ' active' : ''}`, label(value),
      () => a.change({[key]:value, menu:key === 'sort' ? null : s.menu,limit:40}), s[key] === value ? 'check' : undefined));
  }
  const toggle = menu => () => a.change({menu:s.menu === menu ? null : menu});
  const header = row('streams-results-header',
    iconButton('mobile-back','streams-header-back','arrow-left',t('back'),a.back),
    text('streams-results-count', t('count',{count})),
    row('streams-header-actions',
      button('refresh','filter-btn-trigger',s.searching
        ? `${t('cancel')} ${Math.floor(s.remaining/60)}:${String(s.remaining%60).padStart(2,'0')}` : t('refresh'),
        a.search,s.searching ? 'x' : 'rotate-cw'),
      col('filter-popover-wrapper',
        button('sort','filter-btn-trigger',t(s.sort),toggle('sort'),
          {seedersDesc:'flame',publishDateDesc:'calendar',sizeDesc:'circle-arrow-up',sizeAsc:'circle-arrow-down'}[s.sort])),
      col('filter-popover-wrapper',
        button('filters','filter-btn-trigger filter-btn-trigger-relative',t('filters'),toggle('filters'),'funnel'),
        active && col('filter-badge-dot'))));
  // Keep the choices in normal flow: positioned release buttons otherwise cover the menu.
  if (s.menu === 'sort') return [header,
    row('torrent-choices filter-popover-menu-sort',options('sort',Object.keys(sorters),t))];
  if (s.menu !== 'filters') return header;
  const group = (key, values, label) => row('filter-choice-group',
    text('filter-section-title',t(key)),options(key,values,label));
  return [header, col('torrent-choices filter-popover-menu-filter',
    group('quality',['all','2160p','1080p','720p','480p'], v => v === 'all' ? t('allQuality') : v),
    available.length > 0 && group('season',['all',...available,'none'],
      v => available.includes(v) ? t('seasonNumber',{count:Number(v)}) : t(v === 'all' ? 'allSeasons' : v)),
    group('tracker',['all',...trackers], v => v === 'all' ? t('allTrackers') : v),
    active && button('reset','popover-reset-btn',t('reset'),() => a.change({...defaults,menu:null})))];
}

export function browser(s,a) {
  const m = s.context;
  const list = results(s);
  const pinned = s.streams.findIndex(item => isSameStream(item,s.last));
  const empty = (label, action, fn) => col('stream-empty-state stream-empty-state--padded',
    node('Icon','stream-empty-icon',{name:'shield-alert',size:40,opacity:0.5}),
    text('stream-empty-state-text stream-empty-state-text--center',label),
    action && button('retry','stream-empty-retry',t(action),fn));
  const visible = list.filter(entry => entry.index !== pinned).slice(0,s.limit);
  const contents = col('stream-list-container stream-list-container--gap',
    toolbar(s,a,list.length),
    col('streams-results-list',col('streams-results-track',
      s.error && empty(s.error,'retry',s.stream ? () => a.inspect(s.stream) : a.search),
      s.last && release({item:s.streams[pinned] || s.last,index:pinned},s,a),
      visible.map(entry => release(entry,s,a)),
      list.length > visible.length + Number(list.some(entry => entry.index === pinned)) &&
        button('more','filter-btn-trigger',t('more'),() => a.change({limit:s.limit + 40})),
      s.searching && skeletons(),
      !s.error && !s.searching && !list.length && !s.last &&
        (s.access.sourcesEmpty ? empty(t('noSources'),'extensions',a.settings) : empty(t('empty'))))));
  return col('streams-page-layout streams-page-layout--browser',
    image('streams-page-backdrop',m.backdropSrc) || col('streams-page-backdrop'),
    col('streams-page-shell streams-page-shell--browser',col('streams-browser-layout',
      !s.access.loadingMediaDetails && row('streams-mobile-media-header',image('streams-mobile-media-header__poster',m.posterSrc),
        col('streams-mobile-media-header__info',heading('streams-mobile-media-header__title',m.title),
          m.originalTitle && text('streams-mobile-media-header__subtitle',m.originalTitle))),
      s.access.loadingMediaDetails ? col('streams-page-sidebar skeleton-loading',
        iconButton('back','streams-sidebar-back-btn','arrow-left',t('back'),a.back),
        col('streams-sidebar-poster skeleton skeleton--tall')) : col('streams-page-sidebar',
        iconButton('back','streams-sidebar-back-btn','arrow-left',t('back'),a.back),
        col('streams-sidebar-poster',image('streams-poster-image',m.posterSrc,m.title)
          || row('streams-poster-placeholder',node('Icon','streams-poster-icon',{name:'image-off',size:16}),
            text('streams-poster-fallback',m.title || ''))),
        heading('streams-sidebar-title',m.title),
        m.originalTitle && text('streams-sidebar-subtitle',m.originalTitle),
        row('streams-sidebar-badges',m.imdbRating && row('rating-badge',node('Icon','streams-star',{name:'star',size:12}),text('rating-value',Number(m.imdbRating).toFixed(1))),
          m.kpRating && text('kp-rating-badge',`КП ${Number(m.kpRating).toFixed(1)}`),
          m.ageRating && text('media-glass-pill age-pill',m.ageRating)),
        m.overview && text('streams-sidebar-overview',m.overview)),
      col('streams-page-content streams-page-content--browser',col('streams-scroll-area',contents)))));
}
