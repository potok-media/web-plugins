import { button, col, heading, node, row, text } from './nodes.js';
import { t } from './labels.js';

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

// Binding is a separate maintenance action. Playback and queue UI belong to the host.
export function bindingDialog(s,a) {
  const busy = !!s.busy;
  const select = (id,label,selected,options,onChange) => node('Select','',{
    id,label,selected:String(selected),options,disabled:busy,onChange,
  });
  const action = (id,label,onClick,variant='secondary') => node('Button','',{
    id,text:t(label),variant,disabled:busy,onClick,
  });
  const option = (value,label) => ({value:String(value),label});
  const dialog = (...children) => node('Modal','',{
    open:true,title:t('edit'),onClose:a.close,closeOnBackdrop:!busy,
  },node('VStack','',{spacing:12},
    s.error && node('Alert','',{variant:'error',text:s.error}),
    ...children,
    busy && text('',t(s.busy === 'save' ? 'saving' : 'loading')),
    action('cancel-binding','cancel',a.close,'ghost')));
  if (!s.editor) {
    const file = s.files.find(f=>String(f.id) === s.bindingId) || s.files[0];
    const season = sourceSeason(file);
    const section = s.files.filter(f=>sourceSeason(f) === season);
    const saved = s.data.fileMap?.[String(file.id)];
    return dialog(
      select('binding-file',t('files'),file.id,s.files.map(f=>option(f.id,f.fileName || f.title || String(f.id))),
        bindingId=>a.change({bindingId})),
      saved && text('',t(saved.mode === 'pin' ? 'pin' : 'anchor')),
      action('pin','pin',()=>a.edit({file,section,mode:'pin'})),
      action('anchor','anchor',()=>a.edit({file,section,mode:'anchor'})),
      saved && action('clear-file','remove',()=>a.clearFile(file)),
      season != null && action('bind-season','wholeSeason',()=>a.edit({file:section[0],section,mode:'anchor',whole:true})),
      s.data.seasonMap?.[season] && action('clear-season','clearSeason',()=>a.clearSeason(season)));
  }
  const group = s.groups[s.group];
  const video = group?.videos[s.target];
  return dialog(
    text('',s.editor.file.fileName || s.editor.file.title || String(s.editor.file.id)),
    !busy && !group && !s.error && text('',t('noTargets')),
    !busy && !group && action('retry-catalog','retry',()=>a.edit(s.editor)),
    group && select('binding-group',t('season'),s.group,
      s.groups.map((g,i)=>option(i,g.title || t('seasonNumber',{count:i+1}))),
      value=>a.change({group:Number(value),target:0})),
    group && select('binding-target',t('episode'),s.target,
      group.videos.map((v,i)=>option(i,`${v.episode ?? v.episodeNumber ?? i+1}. ${v.title || v.name || t('episode')}`)),
      value=>a.change({target:Number(value)})),
    video && action('apply-binding','apply',()=>a.bind(group,video),'primary'),
    action('picker-back','back',a.endEdit));
}
