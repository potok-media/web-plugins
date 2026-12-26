// Presentation data shared by the page and the file picker.
import { PotokSDK } from 'potok-sdk';
import { TorrentParser } from '../utils/parser.js';
import { mediaLayout, mediaSearch, positiveId, catalogFiller, confirmedCoordinate } from '../utils/media.js';

export function mediaContext(props) {
  const context = props.context || props;
  const media = context.media || props.media;
  const part = media?.parts?.find(item=>item.id === media.mediaId);
  return mediaSearch({
    media, type:(context.type || props.mediaType || media?.type) === 'movie' ? 'movie' : 'tv',
    tmdbId:positiveId(context.tmdbId ?? part?.externalIds?.tmdb ?? props.mediaId),
    workId:media?.titleId ?? context.workId, entryId:media?.mediaId ?? context.entryId,
    episodeId:media?.videoId ?? context.episodeId,
    title:part?.title || context.title || '', originalTitle:part?.info?.originalTitle || context.originalTitle,
    year:part?.year ?? context.year, imdbId:part?.externalIds?.imdb ?? context.imdbId,
    searchAliases:context.searchAliases, season:context.season, episode:context.episode,
    overview:part?.overview ?? context.overview, posterSrc:part?.posterSrc ?? context.posterSrc,
    backdropSrc:part?.backdropSrc ?? context.backdropSrc, imdbRating:part?.imdbRating ?? context.imdbRating,
    kpRating:part?.kpRating ?? context.kpRating, ageRating:context.ageRating,
  });
}

export const tracker = item => item.tracker || item.provider || '';
const bytes = item => typeof item.size === 'number' ? item.size : item.sizeBytes || 0;
export const seeds = item => item.seeds ?? item.seeders ?? 0;
export const seasons = item => item.seasons?.length ? item.seasons : item.season ? [item.season] : [];
export const sorters = {
  seedersDesc:(a,b) => seeds(b) - seeds(a),
  publishDateDesc:(a,b) => (Date.parse(b.publishDate) || 0) - (Date.parse(a.publishDate) || 0),
  sizeDesc:(a,b) => bytes(b) - bytes(a),
  sizeAsc:(a,b) => bytes(a) - bytes(b),
};
export const defaults = {quality:'all',season:'all',tracker:'all',term:''};

export function results({streams,term='',quality='all',tracker:source='all',season='all',sort='seedersDesc'}) {
  const query = term.trim().toLowerCase();
  return streams.map((item,index)=>({item,index})).filter(({item})=>{
    const title = String(item.title || '').toLowerCase();
    return title.includes(query) && (source === 'all' || tracker(item) === source)
      && (quality === 'all' || `${title} ${item.quality || ''}`.toLowerCase().includes(quality.toLowerCase()))
      && (season === 'all' || (season === 'none' ? !seasons(item).length : seasons(item).includes(Number(season))));
  }).sort((a,b)=>(sorters[sort] || sorters.seedersDesc)(a.item,b.item));
}

export function voiceLabels(item) {
  return [...new Set(String(item.voice || '').split(/[,;]+/).map(v=>v.trim()).filter(Boolean))];
}

export function releaseTags(item) {
  return item.badges ?? TorrentParser.evidence(()=>TorrentParser.parseRelease(item.title)).badges ?? [];
}

export function badges(item) {
  const voices = voiceLabels(item)
    .map(v=>`${/sub|суб/i.test(v) ? '💬' : /original|japan|eng/i.test(v) ? '🌐' : '🎙️'} ${v}`);
  return [...new Set([...voices,...releaseTags(item)])].slice(0,6);
}

export function size(item, locale=PotokSDK.i18n.language) {
  const value = bytes(item);
  if (!(value > 0)) return '';
  const n = Math.min(4,Math.floor(Math.log(value)/Math.log(1024)));
  const amount = value / 1024 ** n;
  try {
    const unit = ['byte','kilobyte','megabyte','gigabyte','terabyte'][n];
    return new Intl.NumberFormat(locale,{style:'unit',unit,unitDisplay:'short',maximumFractionDigits:2}).format(amount);
  } catch {
    const units = locale === 'ru' ? ['Б','КБ','МБ','ГБ','ТБ'] : ['B','kB','MB','GB','TB'];
    return `${Number(amount.toFixed(2))} ${units[n]}`;
  }
}

const russianUnits = {
  second:['секунду','секунды','секунд'], minute:['минуту','минуты','минут'],
  hour:['час','часа','часов'], day:['день','дня','дней'],
  month:['месяц','месяца','месяцев'], year:['год','года','лет'],
};

// QuickJS lacks Intl. Only include the idioms reachable with the Web thresholds:
// future dates use seconds, and a 30-day interval rounds down to zero months.
function relativeTimeFallback(count, unit, locale) {
  const ru = /^ru(?:[-_]|$)/i.test(locale);
  if (unit === 'second' && count === 0) return ru ? 'сейчас' : 'now';
  if (unit === 'day' && count === 1) return ru ? 'вчера' : 'yesterday';
  if (unit === 'day' && count === 2 && ru) return 'позавчера';
  if (unit === 'month' && count === 0) return ru ? 'в этом месяце' : 'this month';
  if (unit === 'month' && count === 1) return ru ? 'в прошлом месяце' : 'last month';
  if (unit === 'year' && count === 1) return ru ? 'в прошлом году' : 'last year';

  const n = Math.abs(count);
  const digits = String(n).replace(/\B(?=(\d{3})+(?!\d))/g,ru ? '\u00a0' : ',');
  if (!ru) {
    const text = `${digits} ${unit}${n === 1 ? '' : 's'}`;
    return count < 0 ? `in ${text}` : `${text} ago`;
  }
  const last = n % 10, pair = n % 100;
  const form = pair >= 11 && pair <= 14 ? 2 : last === 1 ? 0 : last >= 2 && last <= 4 ? 1 : 2;
  const text = `${digits} ${russianUnits[unit][form]}`;
  return count < 0 ? `через ${text}` : `${text} назад`;
}

export function formatPublishDate(value, locale=PotokSDK.i18n.language) {
  if (!value) return '';
  const date = Date.parse(value);
  if (!Number.isFinite(date)) return String(value);
  const seconds = Math.floor((Date.now()-date)/1000);
  const days = Math.floor(seconds/86400);
  const [unit,count] = seconds < 60 ? ['second',seconds] : seconds < 3600 ? ['minute',seconds/60]
    : seconds < 86400 ? ['hour',seconds/3600] : days < 30 ? ['day',days]
    : days < 365 ? ['month',days/30.4] : ['year',days/365];
  if (typeof Intl !== 'undefined' && Intl.RelativeTimeFormat) {
    try { return new Intl.RelativeTimeFormat(locale,{numeric:'auto'}).format(-Math.floor(count),unit); }
    catch { /* Invalid locale supplied by the host. */ }
  }
  if (!/^(ru|en)(?:[-_]|$)/i.test(locale)) return String(value).slice(0,10);
  return relativeTimeFallback(Math.floor(count),unit,locale);
}

export function isSameStream(a,b) {
  if (!a || !b) return false;
  if (a.hash && b.hash) return a.hash.toLowerCase() === b.hash.toLowerCase();
  if (a.magnet && b.magnet) return a.magnet === b.magnet;
  return a === b || Boolean(a.url && a.url === b.url);
}

export function buildStreamList(streams,options={}) {
  const {qualityFilter,activeTracker,seasonFilter,sortOption,term,locale,lastSelected,activeStream,busyStream} = options;
  const filtered = results({streams,quality:qualityFilter,tracker:activeTracker,season:seasonFilter,sort:sortOption,term});
  const inFlight = Boolean(options.loading || options.isSearching);
  const live = streams.find(item=>isSameStream(item,lastSelected));
  const row = (raw,index,isLastSelected=false)=>({raw,ui:{
    id:`release-${index}`,title:raw.title || tracker(raw),tracker:tracker(raw),badges:badges(raw),
    sizeLabel:size(raw,locale),publishDate:formatPublishDate(raw.publishDate,locale),
    seeders:raw.seeds ?? raw.seeders,leechers:raw.peers ?? raw.leechers,
    isLastSelected,missingFromResults:isLastSelected && !live && !inFlight,
    isActive:isSameStream(raw,activeStream),isBusy:isSameStream(raw,busyStream),
  }});
  const rows = filtered.filter(({item})=>!isSameStream(item,lastSelected)).map(({item,index})=>row(item,index));
  const showSkeletons = inFlight && !rows.length;
  if (lastSelected) rows.unshift(row(live || lastSelected,-1,true));
  return {rows, count:filtered.length,showSkeletons,showEmpty:!inFlight && !rows.length,
    trackers:[...new Set(streams.map(tracker).filter(Boolean))],
    seasons:[...new Set(streams.flatMap(seasons))].sort((a,b)=>a-b)};
}

export function bindingLayout(media, locale=PotokSDK.i18n.language) {
  const layout = mediaLayout(media);
  if (!layout?.work.id) return null;
  const groups = layout.groups.map((group,index)=>({
    ...group,number:index+1,kind:group.mediaType === 'movie' ? 'movie' : 'season',
    episodes:group.episodes.map(video=>{
      const coordinate = confirmedCoordinate(video);
      const show = positiveId(group.tmdbShow);
      return {...video,number:video.episode,ordinal:String(video.episode ?? ''),
        localizedTitles:video.title ? [{locale,value:video.title}] : [],
        target:{workId:layout.work.id,entryId:group.id,episodeId:video.id},
        filler:catalogFiller(video),tmdb:show && coordinate ? {show,...coordinate} : undefined};
    }),
  })).filter(group=>group.episodes.length);
  return groups.length ? {...layout,groups} : null;
}

export function buildEpisodeSourceSections(episodes) {
  const groups = new Map();
  for (const episode of episodes) {
    const entry = episode.entryId || episode.mediaId;
    const key = entry ? `arm:${entry}` : episode.resolutionState ? '_' : String(episode.rawSeason ?? '_');
    if (!groups.has(key)) groups.set(key,{key,rawSeason:episode.rawSeason,unresolved:key === '_',
      displayedSeason:episode.groupDisplayNumber ?? (entry ? undefined : episode.season),
      groupTitle:episode.groupTitle,groupKind:episode.groupKind,episodes:[]});
    const section = groups.get(key);
    if (Number.isFinite(episode.rawEpisode)) section.rawFirstEp = Math.min(section.rawFirstEp ?? Infinity,episode.rawEpisode);
    section.episodes.push(episode);
  }
  return [...groups.values()].sort((a,b)=>Number(a.unresolved)-Number(b.unresolved));
}

export function buildEpisodeBindingOverride({target,sections,editingFile,editingSectionKey}) {
  const section = sections.find(s=>editingFile
    ? s.episodes.some(e=>String(e.id) === String(editingFile.id)) : s.key === editingSectionKey);
  if (!section?.episodes.length) return null;
  const fileId = String(editingFile?.id ?? section.episodes[0].id);
  const mode = editingFile?.mode ?? 'anchor';
  const override = {fileId,mode,armTarget:target};
  if (mode === 'pin') return override;
  const start = section.episodes.findIndex(e=>String(e.id) === fileId);
  return {...override,scopeFileIds:[...new Set(section.episodes.slice(start).map(e=>String(e.id)))]};
}

export function sectionBindingAnchorIds(section,fileMap) {
  const ids = new Set(section.episodes.map(e=>String(e.id)));
  return Object.entries(fileMap).filter(([id,entry])=>entry.armTarget && entry.mode === 'anchor'
    && (ids.has(id) || entry.scopeFileIds?.some(key=>ids.has(String(key))))).map(([id])=>id);
}
