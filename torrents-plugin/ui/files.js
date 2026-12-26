import { col, heading, node, row, text } from './nodes.js';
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
  const select = (id,label,selected,options,onChange) => node('Select','binding-select',{
    id,label,selected:String(selected),options,disabled:busy,onChange,
  });
  const action = (id,label,onClick,variant='secondary') => node('Button','binding-action',{
    id,text:t(label),variant,disabled:busy,onClick,
  });
  const choice = (id,label,editor) => node('Button','binding-choice',{
    id,text:t(label),variant:'secondary',icon:'chevron-right',disabled:busy,onClick:()=>a.edit(editor),
  });
  const option = (value,label) => ({value:String(value),label});
  const dialog = (...children) => node('Modal','potok-torrent-page torrent-binding-modal potok-modal-backdrop-standard',{
    open:true,title:t(s.editor ? 'choose' : 'edit'),onClose:a.close,closeOnBackdrop:!busy,
  },node('VStack','binding-body',{spacing:16},
    s.error && node('Alert','',{variant:'error',text:s.error}),
    ...children,
    busy && text('',t(s.busy === 'save' ? 'saving' : 'loading')),
    row('binding-footer',
      s.editor && action('picker-back','back',a.endEdit,'ghost'),
      action('cancel-binding','cancel',a.close,'ghost'))));
  if (!s.editor) {
    const file = s.files.find(f=>String(f.id) === s.bindingId) || s.files[0];
    const season = sourceSeason(file);
    const section = s.files.filter(f=>sourceSeason(f) === season);
    const saved = s.data.fileMap?.[String(file.id)];
    return dialog(
      select('binding-file',t('bindingFile'),file.id,s.files.map(f=>option(f.id,f.fileName || f.title || String(f.id))),
        bindingId=>a.change({bindingId})),
      saved && text('binding-note',`${t('currentBinding')}: ${t(saved.mode === 'pin' ? 'pin' : 'anchor')}`),
      node('VStack','binding-choices',{spacing:8},
        text('binding-label',t('bindingScope')),
        choice('pin','pin',{file,section,mode:'pin'}),
        choice('anchor','anchor',{file,section,mode:'anchor'}),
        season != null && choice('bind-season','wholeSeason',{file:section[0],section,mode:'anchor',whole:true})),
      saved && action('clear-file','remove',()=>a.clearFile(file),'ghost'),
      s.data.seasonMap?.[season] && action('clear-season','clearSeason',()=>a.clearSeason(season),'ghost'));
  }
  const group = s.groups[s.group];
  const video = group?.videos[s.target];
  return dialog(
    text('binding-filename',s.editor.file.fileName || s.editor.file.title || String(s.editor.file.id)),
    !busy && !group && !s.error && text('',t('noTargets')),
    !busy && !group && action('retry-catalog','retry',()=>a.edit(s.editor)),
    group && select('binding-group',t('season'),s.group,
      s.groups.map((g,i)=>option(i,g.title || t('seasonNumber',{count:i+1}))),
      value=>a.change({group:Number(value),target:0})),
    group && select('binding-target',t('episode'),s.target,
      group.videos.map((v,i)=>option(i,`${v.episode ?? v.episodeNumber ?? i+1}. ${v.title || v.name || t('episode')}`)),
      value=>a.change({target:Number(value)})),
    video && action('apply-binding','apply',()=>a.bind(group,video),'primary'));
}
