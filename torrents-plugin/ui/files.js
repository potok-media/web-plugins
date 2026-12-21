import { PotokSDK } from 'potok-sdk';
import { button, col, heading, iconButton, image, node, row, text } from './nodes.js';
import { t } from './labels.js';
import { reorderMode } from './reorder.js';

export function loading(s) {
  const cancel = s.cancelInspection;
  return node('Modal','potok-torrent-page torrent-loading-modal-container potok-modal-backdrop-standard',
    {open:true, onClose:cancel || (() => {}), closeOnBackdrop:false},
    col('torrent-loading-modal',
      cancel && node('IconButton','torrent-loading-modal__close',{id:'cancel-x',size:'sm',icon:'x',label:t('cancel'),onClick:cancel}),
      row('torrent-loading-modal__body',
        col('torrent-loading-modal__spinner',col('torrent-loading-modal__spinner-track')),
        col('torrent-loading-modal__copy',heading('torrent-loading-modal__title',t('loading'),2),
          text('torrent-loading-modal__release',s.stream.title),text('torrent-loading-modal__hint',t('wait')))),
      cancel && node('Button','torrent-loading-modal__cancel',{id:'cancel',variant:'secondary',text:t('cancel'),onClick:cancel})));
}

export function sourceSeason(file) {
  return file.rawEvidence?.season ?? file.rawSeason ?? file.season ?? null;
}

// QuickJS has no Intl. Keep calendar dates independent of the host time zone.
const monthsRu = 'января февраля марта апреля мая июня июля августа сентября октября ноября декабря'.split(' ');
const monthsEn = 'January February March April May June July August September October November December'.split(' ');
function airDate(value,withYear = false) {
  if (!value) return '';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  const month = date.getUTCMonth();
  const day = date.getUTCDate();
  const year = date.getUTCFullYear();
  return /^ru\b/i.test(PotokSDK.i18n.language)
    ? `${day} ${monthsRu[month]}${withYear ? ` ${year} г.` : ''}`
    : `${monthsEn[month]} ${day}${withYear ? `, ${year}` : ''}`;
}

function picker(s,a) {
  const {file} = s.editor;
  const groups = s.groups;
  const group = groups[s.group];
  if (s.busy === 'catalog') return col('picker-loading-container episode-picker-state',
    col('premium-spinner picker-spinner-margin',col('spinner-inner')),text('picker-loading-label',t('loading')));
  if (!group) return col('episode-picker-state',text('picker-loading-label',s.error || t('noTargets')),
    button('retry-catalog','filter-btn-trigger',t('retry'),() => a.edit(s.editor)));
  const target = (video,i) => {
    const title = video.title || video.name || `${t('episode')} ${video.episode ?? video.episodeNumber ?? i+1}`;
    const date = airDate(video.airDate || video.released,true);
    return col('episode-picker-card episode-picker-card--canonical',
      col('episode-card-preview-wrap',image('episode-card-image',video.thumbnail || video.stillPath || s.context.backdropSrc),
        text('episode-card-badge',video.episode ?? video.episodeNumber ?? i+1)),
      col('episode-card-info',text('episode-card-title',title),date && text('episode-card-date',date)),
      button(`target-${s.group}-${i}`,'file-card-hit',title,() => a.bind(group,video),undefined,!!s.busy));
  };
  return col('episode-picker-container',
    heading('picker-header-title',file.fileName || file.title || t('choose'),3),
    row('episode-picker-controls',col('season-select-wrapper',
      button('groups','season-select-trigger-btn',group.title,() => a.change({menu:s.menu ? null : 'groups'}),'chevron-down'),
      s.menu === 'groups' && col('season-popover-menu',groups.map((g,i) =>
        button(`group-${i}`,'season-popover-item',g.title,() => a.change({group:i, menu:null, targetLimit:48}),
          s.group === i ? 'check' : undefined))))),
    col('season-section',text('season-section-title',group.title),
      col('episode-grid',group.videos.slice(0,s.targetLimit).map(target)),
      group.videos.length > s.targetLimit && button('more-targets','filter-btn-trigger',t('more'),
        () => a.change({targetLimit:s.targetLimit + 48}))));
}

function progressItem(file) {
  const item = {};
  if (file.progressId) item.progressId = file.progressId;
  if (file.mediaId && file.videoId && (!file.resolutionState || file.resolutionState === 'resolved')) {
    item.mediaId = file.mediaId;
    item.videoId = file.videoId;
  }
  return item;
}

function progress(className, descriptor) {
  const result = PotokSDK.ui.components.PlaybackProgress?.(descriptor);
  if (result?.type === 'ProgressBar') {
    return {...result,props:{...result.props,className},children:[]};
  }
  // An older embedded runtime may expose only the underlying SDK primitive.
  return node('ProgressBar',className,{playbackProgress:descriptor});
}

function moveHandle(s,a,i,title,mode) {
  const snapshot = s.files;
  const legacy = mode === 'legacy';
  if (s.menu !== `move-${i}`) {
    return node('IconButton','file-card-drag-handle',{
      id:`move-${i}`,icon:'grip-vertical',label:t('order'),
      ...(!legacy && {reorderHandle:true}),
      onClick:() => {
        if (s.files === snapshot && mode === reorderMode(s)) a.change({menu:`move-${i}`});
      },
    });
  }
  function arrow(direction,delta) {
    const target = snapshot[i+delta];
    if (!target || (!legacy && i+delta >= s.fileLimit)) return null;
    const action = legacy
      ? {onClick:() => a.move(snapshot,mode,{sourceId:snapshot[i].id,targetId:target.id})}
      : {reorderHandle:direction};
    return node('IconButton','file-card-override-btn',{
      id:`${direction}-${i}`,icon:`arrow-${direction}`,label:`${t(direction)}: ${title}`,...action,
    });
  }
  return row('file-card-drag-handle',arrow('up',-1),arrow('down',1));
}

function fileCard(s,a,file,i,section,mode) {
  const id = String(file.id);
  const unknown = file.resolutionState && file.resolutionState !== 'resolved';
  const title = unknown && file.fileName ? file.fileName : file.title || file.fileName || `${t('episode')} ${i+1}`;
  const ordinal = file.displayOrdinal || file.episode;
  const ext = file.fileName?.match(/\.([a-z0-9]{2,5})$/i)?.[1];
  const subtitle = [file.groupTitle || (file.season != null && `${t('season')} ${file.season}`),airDate(file.airDate)].filter(Boolean).join(' • ');
  const saved = s.data.fileMap?.[id];
  const item = s.access.features?.playbackProgress === 1 && !s.editing ? progressItem(file) : null;
  const showProgress = item && (item.progressId || item.videoId);
  const edit = mode => () => a.edit({file,mode,section});
  const disabled = !!s.busy || !s.access.canPlay;
  return node('HStack',`file-card-row file-card-row--playlist${s.editing ? ' file-card-row--repair' : ''}${s.active === id ? ' is-active' : ''}`,
    {spacing:0,...(mode && mode !== 'legacy' && {reorderId:id})},
    col('file-card-banner',
      image('file-card-image',file.stillPath || s.context.backdropSrc || s.context.posterSrc) || col('file-card-preview-placeholder'),
      col('file-card-banner-overlay'),ordinal != null && text('file-card-bg-number',ordinal),
      showProgress && progress('file-card-badge-checked',{mode:'watched',item})),
    col('file-card-info-panel',heading('file-card-title',title,4),
      unknown && file.sizeLabel && text('file-card-title',file.sizeLabel),
      subtitle && (showProgress ? progress('file-card-subtitle',{mode:'empty',item,text:subtitle}) : text('file-card-subtitle',subtitle)),
      file.fileName && file.fileName !== title && text('file-card-filename',file.fileName),
      showProgress && progress('file-card-progress',{mode:'bar',item})),
    col('file-card-details-panel',
      file.sizeLabel && text('file-card-size',file.sizeLabel),ext && text('file-card-ext-badge',ext.toUpperCase()),
      saved && text(`file-card-override-badge file-card-override-badge--${saved.mode === 'pin' ? 'pin' : 'anchor'}`,t(saved.mode === 'pin' ? 'pin' : 'anchor'))),
    s.editing ? row('file-card-override-actions',
      iconButton(`pin-${i}`,'file-card-override-btn','pin',t('pin'),edit('pin')),
      iconButton(`anchor-${i}`,'file-card-override-btn','anchor',t('anchor'),edit('anchor')),
      saved && iconButton(`clear-${i}`,'file-card-override-btn','rotate-ccw',t('remove'),() => a.clearFile(file)))
      : [
        button(`play-${i}`,'file-card-hit',`${t('watch')}: ${title}`,() => a.play(file),undefined,disabled),
        mode && moveHandle(s,a,i,title,mode),
        node('Icon','file-card-play-btn',{name:'play'}),
      ]);
}

function fileList(s,a) {
  const snapshot = s.files;
  const mode = reorderMode(s);
  const order = mode === 'local' ? {onMove:payload => a.move(snapshot,mode,payload)}
    : mode === 'presentedEpisodes' ? {reorderSource:mode} : {};
  // Keep contiguous runs in queue order after a cross-season move. The
  // binding editor still groups every file belonging to a source season.
  const groups = [];
  const bySeason = new Map();
  for (const [i,file] of snapshot.entries()) {
    const key = s.editing ? sourceSeason(file) : file.mediaId ?? file.groupTitle ?? file.season ?? null;
    let group = s.editing ? bySeason.get(key) : groups[groups.length-1];
    if (!group || group.key !== key) {
      group = {key,entries:[]};
      groups.push(group);
      if (s.editing) bySeason.set(key,group);
    }
    group.entries.push({file,i});
  }
  const sections = groups.map(({key,entries},index) => {
    if (entries[0].i >= s.fileLimit) return null;
    const section = entries.map(e => e.file);
    const first = section[0];
    const label = (!s.editing && first.groupTitle) || (key == null ? t('none') : `${t('season')} ${key}`);
    const mapped = s.data.seasonMap?.[key];
    return col('episode-season-group',
      (s.editing || key != null || groups.length > 1) && row('season-section-header',
        text('season-section-title',label),text('season-section-count',t('episodeCount',{count:entries.length})),
        s.editing && iconButton(`season-edit-${index}`,'season-edit-pencil','pencil',t('edit'),
          () => a.edit({file:first,mode:'anchor',section,whole:true})),
        s.editing && mapped && iconButton(`season-clear-${index}`,'season-edit-pencil','rotate-ccw',t('remove'),
          () => a.clearSeason(key))),
      col('episode-playlist-flat',entries.filter(e => e.i < s.fileLimit).map(({file,i}) => fileCard(s,a,file,i,section,mode))));
  });
  return col('files-list-container episode-files-list',
    node('VStack','episode-popup-rows-list episode-popup-rows-scroll',{spacing:0,...order},sections,
      s.fileLimit < s.files.length && button('more-files','filter-btn-trigger',t('more'),() => a.change({fileLimit:s.fileLimit+40}))));
}

function panel(s,a) {
  const hint = s.data.parsingSuspect || s.files.some(f => f.resolutionState && f.resolutionState !== 'resolved');
  const edit = () => a.change({editing:!s.editing,error:null,menu:null});
  return col('streams-page-content',col('torrent-files-panel',
    col(`episode-selector-content episode-selector-content--playlist episode-selector-content--${s.editing ? 'editing' : 'files'}`,
      row('modal-header',row('modal-title-row',
        s.editor && iconButton('picker-back','modal-close-btn','arrow-left',t('back'),a.endEdit),
        col('modal-title-text-group',row('modal-title-primary-row',heading('modal-title modal-title-custom-size',s.editing ? t('edit') : t('choose'),2),
          s.access.features?.playbackProgress === 1
            ? progress('tv-progress-container',{mode:'count',items:s.files.map(progressItem)})
            : text('tv-progress-container',t('episodeCount',{count:s.files.length}))))),
        row('modal-header-actions-row',
          !s.editor && !s.playing && s.access.canEdit !== false && col('popover-wrapper popover-wrapper-relative',
            iconButton('options','edit-btn popover-trigger-btn episode-selector-more-btn','ellipsis',t('options'),
              () => a.change({menu:s.menu === 'options' ? null : 'options'})),
            s.menu === 'options' && col('popover-dropdown-menu',
              button('edit','popover-menu-item',t(s.editing ? 'done' : 'edit'),edit,'pencil'))),
          iconButton('close-files','modal-close-btn episode-selector-close-btn','x',t('closePlayer'),a.close))),
      !s.editor && hint && row('parsing-hint-strip',text('parsing-hint-text',t('hint'))),
      s.error && text('episode-picker-state',s.error),
      !s.access.canPlay && text('episode-picker-state',t('blocked')),
      col('episode-popup-body episode-popup-body-flex',s.editor ? picker(s,a) : fileList(s,a)),
      s.busy === 'save' && col('saving-overlay',col('saving-content',col('premium-spinner picker-spinner-margin',
        col('spinner-outer'),col('spinner-inner')),text('picker-loading-label',t('saving')))))));
}

export function workspace(s,a) {
  const rail = s.files.length > 1 || !s.playing ? panel(s,a) : null;
  if (s.playing) return node('InlinePlayer','streams-playback',{id:'player',backdropSrc:s.context.backdropSrc,
    loading:s.busy === 'play',onClose:a.closed},rail);
  return col('streams-page-layout playback-workspace',
    image('streams-page-backdrop',s.context.backdropSrc) || col('streams-page-backdrop'),
    col('streams-page-shell streams-page-shell--workspace streams-page-shell--split',
      row('streams-inline-workspace streams-inline-workspace--split',
        col('streams-media-stage streams-media-stage--preview',col('streams-media-stage__surface',
          col('streams-player-preview',image('streams-player-preview__artwork',s.context.backdropSrc) || col('streams-player-preview__artwork'),
            col('streams-player-preview__veil'),col('streams-player-preview__content',
              node('Icon','streams-player-preview-icon',{name:'list-video'}),heading('streams-preview-title',t('choose'),2),
              s.busy === 'play' && text('streams-preview-hint',t('loading')))),
          text('streams-media-stage__release-title',s.stream.title || ''))),rail)));
}
