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
    englishTitle:context.englishTitle, romajiTitle:context.romajiTitle,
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
export const defaults = {quality:'all',season:'all',tracker:'all',format:'all',voice:'all',range:'all',term:''};

const formats = ['WEB-DLRip','WEB-DL','WEBRip','BDRemux','BDRip','Blu-ray','HDRip','HDTVRip',
  'HDTV','DVDRip','DVDRemux','DVD','SATRip','VHSRip','BRRip','BD3D','TVRip','SATRemux'];

export function releaseInfo(item) {
  const title = String(item.title || '');
  const key = title.toLowerCase().replace(/[- ]/g,'').replace('blueray','bluray');
  const format = /bluray.{0,5}remux/.test(key) ? 'BDRemux'
    : formats.find(f=>key.includes(f.toLowerCase().replace('-','')));
  const resolution = `${item.resolution || ''} ${item.quality || ''} ${title}`
    .match(/\b(2160|1080|720|480|400|360)p?\b|\b4k\b/i);
  const quality = !resolution ? '' : !resolution[1] ? '2160p'
    : Number(resolution[1])<=480 ? '480p' : `${resolution[1]}p`;
  const evidence = `${title} ${(item.tags || []).join(' ')}`;
  const range = /\b(?:HDR(?:10)?|DV|Dolby Vision)\b/i.test(evidence) ? 'HDR'
    : /\bSDR\b/i.test(evidence) ? 'SDR' : '';
  // Some providers use Cyrillic х and the parser can mistake "Movie Dubbing" for a movie.
  const pack=title.match(/\b(\d{1,2})[xх](\d{1,3})(?:[-–](\d{1,3}))?(?!\d)/i);
  const season=title.match(/(\d{1,2})\s*сезон|сезон\s*:?\s*(\d{1,2})/i);
  const span=title.match(/(\d{1,3})\s*[-–]\s*(\d{1,3})\s*(?:сери[ияй]\s*)?из\s*\d+/i);
  const parsed=TorrentParser.evidence(()=>TorrentParser.extractSeasonEpisode(title));
  const seasonNumbers=seasons(item).length ? seasons(item) : [
    Number(pack?.[1] || season?.[1] || season?.[2]) || parsed.season,
  ].filter(n=>n!=null);
  const start=Number(pack?.[2] || span?.[1]) || parsed.episode || item.episode;
  const end=Number(pack?.[3] || span?.[2]) || parsed.episodeEnd || start;
  return {quality,format,range,voices:voiceLabels(item),seasonNumbers,start,end};
}

export function results({streams,term='',quality='all',tracker:source='all',season='all',sort='seedersDesc',
  voice='all',range='all',format='all'}, info=streams.map(releaseInfo)) {
  const query = term.trim().toLowerCase();
  return streams.map((item,index)=>({item,index})).filter(({item,index})=>{
    const title = String(item.title || '').toLowerCase();
    return title.includes(query) && (source === 'all' || tracker(item) === source)
      && (quality === 'all' || info[index].quality === quality)
      && (format === 'all' || info[index].format === format)
      && (range === 'all' || info[index].range === range)
      && (voice === 'all' || info[index].voices.includes(voice))
      && (season === 'all' || (season === 'none' ? !info[index].seasonNumbers.length : info[index].seasonNumbers.includes(Number(season))));
  }).sort((a,b)=>(sorters[sort] || sorters.seedersDesc)(a.item,b.item));
}

export function voiceLabels(item) {
  const labels = [...(Array.isArray(item.voices)?item.voices:[]),...String(item.voice || '').split(/[,;]+/)];
  if (/Movie Dubbing/i.test(item.title)) labels.push('Movie Dubbing');
  return [...new Set(labels.map(v=>String(v).trim()).filter(Boolean))];
}

// Keep the comparison within the same work and episode range, independently of display sorting.
export function quickChoices(list, info, context) {
  const pool = list.filter(({item})=>bytes(item)>0 && seeds(item)>0).sort((a,b)=>seeds(b.item)-seeds(a.item));
  if (pool.length<2) return [];
  function scope({item,index}) {
    const {seasonNumbers,start,end}=info[index];
    const [season]=seasonNumbers;
    if (context.type==='tv' && (seasonNumbers.length!==1 || start==null ||
      (context.season>0 && season!==Number(context.season)) ||
      (context.episode>0 && (context.episode<start || context.episode>end)))) return null;
    const name=String(item.title).split(/\s\/\s|\s[\[(]|\s(?:s\d+e|\d+ сезон)/i)[0].trim().toLowerCase();
    return [name,item.year,season,context.type==='tv'?`${start}-${end}`:''].join('|');
  }
  const groups=new Map();
  for (const entry of pool) {
    const key=scope(entry);
    if (!key) continue;
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(entry);
  }
  const group=[...groups.values()].find(entries=>entries.length>1);
  if (!group) return [];
  const isHD=entry=>info[entry.index].quality==='1080p';
  const best=group.find(isHD) || group[0];
  const lighter=group.filter(e=>bytes(e.item)<bytes(best.item));
  const light=lighter.find(isHD) || lighter[0];
  const ultra=group.find(e=>e!==best && e!==light && info[e.index].quality==='2160p');
  return [{entry:best,kind:'best',label:isHD(best)?'topHD':'popular'},
    {entry:light,kind:'light',label:'lighter'},{entry:ultra,kind:'ultra',label:'ultra'}].filter(c=>c.entry);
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
