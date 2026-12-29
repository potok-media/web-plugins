import { PotokSDK } from 'potok-sdk';
import { issueText } from '../utils/issues.js';
import { torrentPageCss } from './styles.js';
import { t } from './labels.js';
import { button, col, heading, node } from './nodes.js';
import { browser } from './releases.js';
import { bindingLayout, buildEpisodeBindingOverride, defaults, mediaContext } from '../data/page.js';
import { bindingDialog, loading, sourceSeason } from './files.js';
import { tvTree } from './tv.js';
import { streamHash } from '../utils/hash.js';
import { canPresentOrder, presentedOrder, reorderMode, supportsMove } from './reorder.js';

const ui = PotokSDK.ui;
const path = value => typeof value === 'string' && /^\/(?!\/)/.test(value) && !/[\\\r\n]/.test(value) ? value : null;
const isTv = () => Boolean(PotokSDK.platform?.isTV);
const compatible = () => {
  if (isTv()) {
    return ['node', 'render', 'playVideo', 'navigateTo'].every(key => typeof ui[key] === 'function');
  }
  return ['node','render','injectHostCss','playVideo','presentEpisodes','dismissEpisodes','stopVideo','navigateTo']
    .every(key => typeof ui[key] === 'function') && !!ui.components.InlinePlayer;
};

function contextFor(props, previous) {
  const q = props.query || {};
  const context = props.context || {};
  const media = context.media || (props.media?.parts ? props.media : previous?.media);
  if (!media?.titleId || !media.mediaId || !Array.isArray(media.parts) ||
      ['titleId','mediaId','videoId'].some(key => q[key] && q[key] !== media[key])) return null;
  const part = media.parts.find(p => p.id === media.mediaId);
  if (!part?.title) return null;
  // A legacy numeric route id is not evidence that a MAL part has a TMDB id.
  return mediaContext({...props,mediaId:undefined,context:{...context,media,
    season:context.season ?? props.season ?? previous?.season,episode:context.episode ?? props.episode ?? previous?.episode,
    kpRating:context.kpRating ?? part.kpRating ?? props.media?.kpRating ?? props.kpRating,
    backdropSrc:context.backdropSrc || props.media?.backdropSrc || props.backdropSrc,
    ageRating:context.ageRating || part.info?.certification || props.media?.ageRating}});
}

function lastRelease(value, context) {
  // Legacy summaries may contain a backend that is no longer configured.
  const hash = streamHash({hash:typeof value === 'string' ? value : value?.hash});
  return hash ? {hash,title:context?.title || hash} : null;
}

function panelItem(file) {
  const {id,title,fileName,sizeLabel,season,episode,mediaId,videoId,episodeId,progressId,groupTitle,
    overview,runtime,durationMinutes,stillPath,airDate,displayOrdinal,resolutionState} = file;
  return {
    id:String(id),title:resolutionState && resolutionState !== 'resolved' && fileName ? fileName : title || fileName,
    fileName,sizeLabel,season,episode,mediaId,videoId,episodeId,progressId,groupTitle,
    entryId:file.entryId || mediaId,workId:file.workId,groupDisplayNumber:file.groupDisplayNumber,
    groupKind:file.groupKind,rawSeason:file.rawSeason,rawEpisode:file.rawEpisode,
    ...(overview ? {overview} : {}),
    ...(runtime ? {runtime} : {}),
    ...(durationMinutes ? {durationMinutes} : {}),
    stillPath,...(stillPath ? {stillSrc:stillPath} : {}),airDate,displayOrdinal,resolutionState,
  };
}

function targetMediaId(context, files) {
  const resolved = [...new Set((files || []).map(f => f?.mediaId).filter(Boolean))];
  if (resolved.length === 1) return resolved[0];
  const parts = context?.media?.parts;
  const seasons = [...new Set((files || []).map(f => f?.season).filter(s => Number.isInteger(s) && s > 0))];
  if (Array.isArray(parts) && seasons.length === 1) {
    const season = seasons[0];
    const matching = parts.filter(part =>
      part?.id && (
        part.tmdbSeason?.number === season ||
        (Array.isArray(part.videos) && part.videos.some(v => v.tmdbSeason === season || v.season === season))
      ),
    );
    if (matching.length === 1) return matching[0].id;
  }
  return context?.media?.mediaId;
}

function episodeSourceFor(context, stream, files) {
  const media = context?.media;
  const mediaId = targetMediaId(context, files);
  const part = mediaId ? media?.parts?.find(p => p?.id === mediaId) : null;
  return {
    ...(media?.titleId ? {titleId:media.titleId} : {}),
    ...(mediaId ? {mediaId} : {}),
    ...(context?.tmdbId ? {tmdbId:context.tmdbId} : {}),
    title:part?.title || context?.title || stream?.title,
    ...(part?.info?.originalTitle || context?.originalTitle ? {originalTitle:part?.info?.originalTitle || context?.originalTitle} : {}),
    ...(part?.year ?? context?.year ? {year:part?.year ?? context?.year} : {}),
  };
}

const inspectingFiles = s => s.busy === 'inspect' || (s.busy === 'play' && s.files.length === 1 && !s.playing);

function tree(s,a) {
  if (isTv()) return tvTree(s, a);
  if (!s.context) return col('potok-torrent-page',col('media-not-found-container',
    heading('media-not-found-title',s.error || t('unavailable'),2),
    s.setup && button('setup','stream-empty-retry',t('setup'),a.setup),
    button('back','streams-back',t('back'),a.back)));
  if (s.editing) return col('potok-torrent-page',browser(s,a),bindingDialog(s,a));
  if (!s.files.length || inspectingFiles(s)) {
    return col('potok-torrent-page',browser(s,a),inspectingFiles(s) && loading(s));
  }
  // The host manages the active queue via presentEpisodes. Before playback,
  // its schema selector can reorder the whole release without resolving URLs.
  const snapshot = s.files;
  const canReorder = !!reorderMode(s);
  const selector = !s.playing && node('EpisodeSelector','',{
    id:'episodes',presentation:snapshot.length === 1 ? 'modal' : 'panel',isOpen:true,
    title:s.context.title || s.stream.title,
    subtitle:s.error || (!s.access.canPlay ? t('blocked') : s.data.parsingSuspect ? t('hint') : undefined),
    backdropSrc:s.context.backdropSrc,episodes:snapshot.map(panelItem),canReorder,
    onClose:() => { if (s.files === snapshot && !s.playing) a.close(); },
    onPlay:({episode}={}) => {
      if (s.files !== snapshot || s.playing || s.editing) return;
      const file = snapshot.find(f=>String(f.id) === String(episode?.id));
      if (file) return a.play(file);
    },
    ...(canReorder && {onReorder:rows=>a.reorder(snapshot,rows)}),
  });
  // The host hides an inline queue with a single item (e.g. after a binding refresh).
  if (selector && snapshot.length === 1) return col('potok-torrent-page',browser(s,a),selector);
  return node('InlinePlayer','streams-playback',{
    id:'player',backdropSrc:s.context.backdropSrc,loading:s.busy === 'play',
    onClose:s.playing ? a.closed : a.close,
  },selector);
}

function createPage(provider, pageId, context, access, skipSearch) {
  const s = {context,access,...defaults,sort:'seedersDesc',limit:40,streams:[],files:[],groups:[],
    searching:!skipSearch && !access.sourcesEmpty,remaining:access.loadingMediaDetails ? 0 : 90,last:lastRelease(access.lastSelected,context)};
  let generation = 0;
  let panelGeneration = 0;
  let searchId = 0;
  let timer;
  let cancelTimer;
  let disposed = false;
  function clearCancelTimer() {
    if (cancelTimer != null) clearTimeout(cancelTimer);
    cancelTimer = undefined;
    s.cancelInspection = null;
  }
  const emit = () => {
    if (!inspectingFiles(s)) clearCancelTimer();
    if (!disposed) ui.render(tree(s,a),pageId);
  };
  const change = patch => { Object.assign(s,patch); emit(); };
  const current = request => !disposed && request === generation;
  const lastKey = context?.media && `lastRelease:${JSON.stringify([context.media.titleId,context.media.mediaId])}`;

  async function search(initial = false) {
    if (!context || disposed) return;
    const id = ++searchId;
    clearInterval(timer);
    const start = initial && access.searchStartedAt || Date.now();
    const timeout = Number(provider.searchTimeoutMs) || 90000;
    const remaining = () => Math.max(0,Math.ceil((start + timeout - Date.now()) / 1000));
    Object.assign(s,{searching:true,remaining:remaining(),menu:null,error:null,setup:false,warnings:[],stream:null,streams:[],limit:40});
    if (!initial) emit();
    timer = setInterval(() => {
      if (id !== searchId || disposed || !s.searching) return;
      s.remaining = remaining();
      if (!s.remaining) {
        clearInterval(timer);
        searchId++;
        s.searching = false;
        if (!s.streams.length) s.error = t('timeout');
      }
      if (!s.files.length) emit();
    },1000);
    const batch = items => {
      if (id !== searchId || disposed || !s.searching || !Array.isArray(items)) return;
      s.streams = items.slice();
      if (!s.files.length) emit();
    };
    const warn = error => {
      if (id !== searchId || disposed || !s.searching) return;
      const message = issueText(error);
      if (!s.warnings.includes(message)) s.warnings.push(message);
      if (!s.files.length) emit();
    };
    try {
      const query = s.manualTitle ? {...context,manualTitle:s.manualTitle} : context;
      const items = await provider.search(query,batch,warn);
      if (id !== searchId || disposed) return;
      batch(items);
    } catch (error) {
      if (id === searchId && !disposed) {
        if (s.streams.length) warn(error);
        else {
          s.setup = error?.reason === 'setup';
          s.error = issueText(error,t('failed'));
        }
      }
    } finally {
      if (id === searchId && !disposed) {
        clearInterval(timer);
        s.searching = false;
        emit();
      }
    }
  }

  function close(stop = true) {
    generation++;
    panelGeneration++;
    if (s.playing || s.tvPanelOpen) {
      void ui.dismissEpisodes?.();
      if (stop && s.playing) void ui.stopVideo?.();
    }
    change({busy:null,editor:null,editing:false,stream:null,data:null,files:[],menu:null,
      playing:false,tvPanelOpen:false,panelReorder:false,active:null,error:null,bindingId:null});
  }

  async function presentTvEpisodes(request, selected, files) {
    if (!isTv() || typeof ui.presentEpisodes !== 'function') return false;
    s.tvPanelOpen = true;
    await ui.presentEpisodes({
      title:context?.title || selected.title,
      ...(context?.backdropSrc ? {backdropSrc:context.backdropSrc} : {}),
      episodeSource:episodeSourceFor(context, selected, files),
      episodes:files.map(panelItem),
      canReorder:false,
      closePlaybackOnDismiss:false,
      onPlay:item => {
        if (!current(request) || s.stream !== selected) return;
        const next = s.files.find(f => String(f.id) === String(item.id));
        if (next) return play(next);
      },
      onClose:() => {
        if (current(request) && s.stream === selected) close();
      },
    });
    return true;
  }

  async function inspect(stream,bindings = false) {
    if (s.busy || disposed || (bindings && !s.access.canEdit)) return;
    const request = ++generation;
    clearCancelTimer();
    // Keep the same countdown when inspection proceeds directly to preparing
    // the only playable file. An old modal must never cancel the next request.
    const timerId = setTimeout(() => {
      if (disposed || cancelTimer !== timerId || !inspectingFiles(s)) return;
      cancelTimer = undefined;
      const cancel = () => {
        if (!disposed && s.cancelInspection === cancel && inspectingFiles(s)) close();
      };
      change({cancelInspection:cancel});
    },8000);
    cancelTimer = timerId;
    change({stream,busy:'inspect',menu:null,error:null});
    try {
      const data = await provider.getEpisodes(stream,context);
      if (!current(request)) return;
      if (!data?.episodes?.length) {
        change({busy:null,error:data?.emptyMessage || t('noFiles')});
        return;
      }
      Object.assign(s,{data,files:data.episodes.slice(),busy:null});
      const [file] = s.files;
      // Only a release click reaches this branch. Refreshing bindings never
      // implies consent to start a newly single-file release.
      if (bindings) change({editing:!!s.access.canEdit,bindingId:String(file.id)});
      else if (s.files.length === 1 && s.access.canPlay) await play(file);
      else if (isTv() && s.files.length > 1 && await presentTvEpisodes(request, stream, s.files)) emit();
      else emit();
    } catch (error) {
      if (current(request)) change({busy:null,error:issueText(error,t('inspectError'))});
    }
  }

  async function play(file) {
    if (s.busy || disposed || !s.access.canPlay || !s.files.includes(file)) return;
    const id = String(file.id);
    const request = ++generation;
    const wasPlaying = s.playing;
    const previousOrder = s.panelReorder;
    const previousActive = s.active;
    change({busy:'play',menu:null,panelReorder:false,error:null,editing:false,editor:null});
    try {
      const info = await provider.getPlaybackInfo({stream:s.stream,episode:file,context,
        episodes:s.files,activeEpisodeId:id});
      if (!current(request)) return;
      if (!s.access.canPlay) return change({busy:null});
      if (!info?.playlist?.[info.playlistIndex]?.streamUrl) throw Error('Missing selected stream');
      change({playing:true,active:id});
      const panelReorder = canPresentOrder(s,info);
      if (s.files.length > 1 && !s.tvPanelOpen) {
        const selected = s.stream;
        // A failed resolution must not invalidate callbacks on the still-visible queue.
        const panel = ++panelGeneration;
        const ownsPanel = () => !disposed && panel === panelGeneration && s.stream === selected;
        await ui.presentEpisodes({
          title:isTv() ? (context?.title || selected.title) : selected.title,
          ...(context?.backdropSrc ? {backdropSrc:context.backdropSrc} : {}),
          ...(isTv() && {episodeSource:episodeSourceFor(context, selected, s.files)}),
          episodes:s.files.map(panelItem), canReorder:panelReorder, closePlaybackOnDismiss:true,
          onPlay:item => {
            if (!ownsPanel()) return;
            const next = s.files.find(f => String(f.id) === String(item.id));
            if (next) return play(next);
          },
          ...(panelReorder && {onReorder:rows => {
            if (!ownsPanel() || reorderMode(s) !== 'presentedEpisodes') return;
            const files = presentedOrder(s.files,rows);
            if (files) change({files,menu:null});
          }}),
          onClose:() => { if (ownsPanel()) close(); },
        });
      }
      if (!current(request)) return;
      if (!s.access.canPlay) {
        await ui.dismissEpisodes();
        if (current(request)) change({playing:wasPlaying,busy:null});
        return;
      }
      await ui.playVideo({
        ...info,
        ...(isTv() ? {} : { mount: 'inline' }),
        titleId: context.media.titleId,
        posterSrc: context.posterSrc,
        backdropSrc: context.backdropSrc,
      });
      if (!current(request)) return;
      const hash = streamHash(s.stream);
      change({busy:null,panelReorder,last:lastRelease(hash,context)});
      if (hash) void PotokSDK.storage.local.setItem(lastKey,hash).catch(() => {});
    } catch (error) {
      if (!current(request)) return;
      if (!wasPlaying) void ui.dismissEpisodes();
      const message = issueText(error,t('playError'));
      change({playing:wasPlaying,active:previousActive,panelReorder:previousOrder,busy:null,error:message});
      if (!isTv()) ui.showHUD?.('error',message);
    }
  }

  async function edit(editor) {
    if (s.busy || s.playing || s.access.canEdit === false) return;
    const request = ++generation;
    const groups = (bindingLayout(context.media)?.groups || []).map(g => ({...g,videos:g.episodes}));
    const group = Math.max(0,groups.findIndex(p => p.id === (editor.file.mediaId || context.media.mediaId)));
    change({editor,groups,group,target:0,error:null});
    if (groups.length || !provider.getSeasonsMetadata) return;
    change({busy:'catalog'});
    try {
      const seasons = await provider.getSeasonsMetadata(s.stream,context);
      if (current(request)) change({busy:null,groups:seasons.map(season => ({
        title:`${t('season')} ${season.seasonNumber}`,videos:season.episodes,season:season.seasonNumber,
      }))});
    } catch {
      if (current(request)) change({busy:null,error:t('catalogError')});
    }
  }

  async function save(method,...args) {
    if (s.busy || s.playing || s.access.canEdit === false || disposed) return;
    const request = ++generation;
    change({busy:'save',error:null});
    try {
      await provider[method](s.stream,context,...args);
      if (!current(request)) return;
      const data = await provider.getEpisodes(s.stream,context);
      if (!current(request)) return;
      if (!data?.episodes?.length) throw Error('Empty refresh');
      change({data,files:data.episodes.slice(),editing:false,editor:null,busy:null,error:null,menu:null});
    } catch {
      if (current(request)) change({busy:null,error:t('saveError')});
    }
  }

  function bind(group,video) {
    const {file,mode,section,whole} = s.editor;
    const fileId = String(file.id);
    if (video.target) {
      const binding = buildEpisodeBindingOverride({target:video.target,sections:[{episodes:section}],editingFile:{id:fileId,mode}});
      if (binding) return save('saveEpisodeBinding',binding);
      return;
    }
    if (!Number.isInteger(group.season) || !Number.isInteger(video.episodeNumber)) return;
    if (whole) return save('saveSeasonOverride',sourceSeason(file),group.season,
      video.episodeNumber - (file.rawEpisode ?? file.episode ?? 1));
    return save('saveFileOverride',fileId,group.season,video.episodeNumber,mode);
  }

  const a = {
    editTitle:value => { s.titleDraft = value; },
    submitTitle:(value = s.titleDraft || '') => {
      if (disposed || s.busy || s.files.length) return;
      s.manualTitle = s.titleDraft = value.trim();
      return search();
    },
    search:() => {
      if (disposed) return;
      if (s.access.loadingMediaDetails) return a.back();
      if (!s.searching) return search();
      searchId++;
      clearInterval(timer);
      change({searching:false});
    },
    settings:() => ui.navigateTo('/settings?section=extensions'),
    setup:() => {
      disposed = true;
      clearInterval(timer);
      return ui.navigateTo('/settings?section=config-potok-torrents');
    },
    change,inspect,play,edit,bind,close:() => close(),closed:() => close(false),
    back:() => {
      if (disposed) return;
      disposed = true;
      generation++;
      searchId++;
      clearInterval(timer);
      clearCancelTimer();
      Object.assign(s,{busy:null,searching:false});
      return ui.navigateTo(path(s.access.returnTo) || '/');
    },
    endEdit:() => { if (s.busy !== 'save') { generation++; change({busy:null,editor:null,error:null,menu:null}); } },
    clearFile:file => save('clearFileOverride',String(file.id)),
    clearSeason:season => save('clearSeasonOverride',season),
    reorder(snapshot,rows) {
      if (disposed || s.playing || snapshot !== s.files || !reorderMode(s)) return;
      const files = presentedOrder(snapshot,rows);
      if (files) change({files,menu:null});
    },
  };
  // Defer until render returns, independently of host CSS acknowledgement.
  if (!context && provider.searchSetup) {
    void provider.searchSetup().catch(error=>{
      if (!disposed && error?.reason === 'setup') change({setup:true,error:issueText(error)});
    });
  }
  if (context && !skipSearch && !access.sourcesEmpty && !access.loadingMediaDetails) {
    void Promise.resolve().then(() => { if (!searchId) return search(true); });
    if (!s.last) void PotokSDK.storage.local.getItem(lastKey).then(value => {
      if (disposed || s.last) return;
      const last = lastRelease(value,context);
      if (!last) return;
      if (typeof value === 'object') void PotokSDK.storage.local.setItem(lastKey,last.hash).catch(() => {});
      change({last});
    }).catch(() => {});
  }
  return {
    get disposed() { return disposed; },
    get cancelledMetadata() { return disposed && s.access.loadingMediaDetails; },
    render(next) {
      if (s.access.canReorder !== next.canReorder || supportsMove(s.access) !== supportsMove(next)) {
        // Invalidate captured local move callbacks even if access is later restored.
        s.files = s.files.slice();
        s.menu = null;
      }
      s.access = next;
      if (next.canEdit === false && s.editing) {
        generation++;
        Object.assign(s,{editing:false,editor:null,menu:null,busy:null});
      }
      return tree(s,a);
    },
    active(event) {
      if (!s.playing || !event || (event.providerId && event.providerId !== pageId)) return;
      const id = event.item?.id ?? event.fileIndex ?? event.episodeId;
      if (id != null && s.files.some(f => String(f.id) === String(id))) change({active:String(id)});
    },
    dispose() {
      disposed = true;
      clearInterval(timer);
      clearCancelTimer();
      if (s.playing || s.tvPanelOpen) void ui.dismissEpisodes?.();
    },
  };
}

export function registerTorrentUI(provider) {
  const pageId = provider.id || 'potok-torrents';
  let page, key, pending, route;
  const supported = compatible();
  if (supported) {
    PotokSDK.playback?.onPlaylistItemChange?.(event => page?.active(event));
    PotokSDK.registerSlotContribution({
      id:pageId,slotName:'extension-page',
      render(props = {}) {
        const query = props.query || {};
        const same = pending && ['titleId','mediaId','videoId'].every(k => (pending.media[k] || '') === (query[k] || ''));
        const access = {...props.streamPage,loadingMediaDetails:!!props.loadingMediaDetails};
        const context = access.loadingMediaDetails ? {} : contextFor(props,same && !props.context?.media ? pending : undefined);
        const next = JSON.stringify([access.loadingMediaDetails,access.sourcesEmpty,context?.media?.titleId,context?.media?.mediaId,context?.media?.videoId,
          context?.season,context?.episode,context?.workId,context?.entryId,context?.episodeId,PotokSDK.i18n.language]);
        const target = JSON.stringify([query.type,query.titleId,query.tmdbId,query.mediaId,query.videoId,query.season,query.episode]);
        if (key !== next || target !== route || (page?.disposed && !access.loadingMediaDetails)) {
          // A catalog response can reach the slot while navigation is in flight.
          const skipSearch = route === target && page?.cancelledMetadata && !access.loadingMediaDetails;
          page?.dispose();
          key = next;
          route = target;
          if (!isTv()) void Promise.resolve(ui.injectHostCss('torrent-page',torrentPageCss)).catch(() => undefined);
          page = createPage(provider,pageId,context,access,skipSearch);
        }
        return {label:PotokSDK.i18n.t('potok-torrents:manifest.name'),layout:page.render(access)};
      },
    });
  }
  return {
    open(props) {
      const access = props.streamPage;
      if (!supported || access?.version !== 1 || !path(access.returnTo)) return false;
      const context = contextFor(props);
      if (!context) return false;
      const {media,type} = context;
      if (page?.disposed) route = undefined;
      pending = {media,season:context.season,episode:context.episode};
      const query = new URLSearchParams();
      for (const [k,v] of Object.entries({type,titleId:media.titleId,mediaId:media.mediaId,videoId:media.videoId,
        season:context.season,episode:context.episode,tmdbId:context.tmdbId || undefined})) {
        if (v != null) query.set(k,String(v));
      }
      void ui.navigateTo(`/extensions/${pageId}?${query}`);
      return true;
    },
  };
}
