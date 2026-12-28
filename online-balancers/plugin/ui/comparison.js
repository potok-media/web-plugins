import { normalizeGroupTitle, variantVoice } from '../search/grouping.js';
import { buildFilters } from './filters.js';
import { providerMark } from './providerMark.js';
import { Badge, Button, HStack, Icon, Image, Text, VStack, t } from './sdk.js';

const join = values => values.filter(Boolean).join(' · ');
const quality = value => /^2160p?$/i.test(value) ? '4K' : value || '—';
const name = group => group.title.split(/\s+\/\s+/)[0];

export function currentGroup(groups, state) {
  const mediaId = state.context.media?.mediaId;
  const wanted = normalizeGroupTitle(state.query);
  return groups.find(group => group.id === state.activeGroup)
    || groups.find(group => mediaId && group.mediaId === mediaId)
    || groups.find(group => group.year === state.context.year && group.aliases.has(wanted))
    || groups.find(group => group.aliases.has(wanted))
    || groups[0];
}

function poster(group) {
  return group.poster
    ? Image(group.poster).fit('cover').style('online-art')
    : VStack().style('online-no-art').children([Icon('film')]);
}

function related(group, actions, registry) {
  const count = new Set(group.variants.map(item => item.providerId)).size;
  const adult = group.variants.some(item => registry.get(item.providerId)?.adult);
  return HStack().style('online-related-item').spacing(14).children([
    poster(group),
    VStack().spacing(6).style('online-related-copy').children([
      Text(name(group)).style('online-related-name'),
      Text(join([group.year, t('card.sources',{count}), adult && '18+'])).style('online-secondary'),
    ]),
    Button(name(group)).variant('ghost').style('online-related-hit').onClick(()=>actions.chooseGroup(group.id)),
  ]);
}

function matchesLast(item, last) {
  return item.providerId === last?.providerId && item.sourceId === last?.sourceId
    && (!last.voice || item.voice === last.voice);
}

function sourceRow(group, item, {state, actions, registry}, toggle, number) {
  const provider = registry.get(item.providerId);
  const label = provider?.name || item.provider || item.providerId;
  const last = matchesLast(item,state.lastSource);
  const count = toggle?.count;
  const voice = count ? t('browse.variants',{count}) : variantVoice(item) || t('browse.unknown');
  const value = count ? toggle.quality : quality(item.quality);
  const note = join([last && !count && t('browse.last'), number && t('browse.option',{number})]);
  const accessible = join([name(group),label,voice,value,note]);
  return HStack().spacing(0).style(`online-source-row${last && !count?' online-pinned':''}${number?' online-subrow':''}`).children([
    providerMark(item.providerId, label),
    VStack().spacing(3).style('online-provider').children([
      Text(label).style('online-provider-name'),
      provider?.adult && Badge('18+').style('online-badge-adult'),
      note && Text(note).style('online-note'),
    ].filter(Boolean)),
    Text(voice).style('online-audio'),
    Text(value).style(`online-resolution${value==='4K'?' online-uhd':''}`),
    Icon(toggle ? toggle.open?'chevron-up':'chevron-down' : 'chevron-right').style('online-next'),
    Button(accessible).variant('ghost').style('online-source-hit').onClick(toggle
      ? ()=>actions.toggleTail(toggle.key)
      : ()=>actions.openSource({...group,variants:[item],sharedCandidates:[]})),
  ]);
}

function providerRows(group, variants, props) {
  const {state} = props;
  const providers = new Map();
  const rows = [];
  const pinned = variants.find(item=>matchesLast(item,state.lastSource));
  if (pinned) rows.push(sourceRow(group,pinned,props));
  for (const item of variants) {
    if (item === pinned) continue;
    if (!providers.has(item.providerId)) providers.set(item.providerId,[]);
    providers.get(item.providerId).push(item);
  }
  for (const [id,items] of providers) {
    if (items.length===1) {
      rows.push(sourceRow(group,items[0],props));
      continue;
    }
    const key = JSON.stringify([group.id,id]);
    const open = state.expandedTails[key];
    const qualities = new Set(items.map(item=>quality(item.quality)));
    rows.push(sourceRow(group,items[0],props,{key,open,count:items.length,quality:[...qualities].join(' / ')}));
    if (open) items.forEach((item,index)=>rows.push(sourceRow(group,item,props,null,index+1)));
  }
  return rows;
}

export function comparison(props) {
  const {groups,group,state,actions,registry} = props;
  const variants = group.variants.filter(item =>
    (state.activeProvider === 'all' || state.activeProvider === item.providerId) &&
    (state.activeQuality === 'all' || state.activeQuality === item.quality) &&
    (state.activeVoice === 'all' || state.activeVoice === variantVoice(item)));
  const other = groups.filter(g=>g!==group);
  const filtered = variants.length!==group.variants.length;
  const title = name(group);
  const original = group.originalTitle || group.title.split(' / ')[1];
  const backdrop = group.backdrop || group.poster;
  const hero = HStack().spacing(20).style('online-hero').children([
    backdrop && Image(backdrop).fit('cover').style('online-backdrop'),
    poster(group),
    VStack().spacing(10).style('online-identity').children([
      Text(join([t('manifest.name'),group.year])).style('online-kicker'),
      Text(title).style('online-title'),
      original && normalizeGroupTitle(original)!==normalizeGroupTitle(title) && Text(original).style('online-original'),
    ].filter(Boolean)),
  ].filter(Boolean));
  const header = HStack().spacing(12).style('online-source-heading').children([
    Text(t('browse.sources')).style('online-section-name'),
    Text(String(variants.length)).style('online-secondary'),
    filtered && Button(t('browse.clear')).variant('ghost').style('online-clear').onClick(actions.clearFilters),
    variants.length>1 && Button(t('browse.all')).variant('glass').icon('layers')
      .style('online-all').onClick(()=>actions.openSource(filtered?{...group,variants,sharedCandidates:[]}:group)),
  ].filter(Boolean));
  const list = VStack().spacing(4).style('online-source-list').children([
    header,
    HStack().style('online-filters-row').children([buildFilters({...props,groups:[group]})]),
    variants.length>0 && HStack().spacing(0).style('online-columns').children([
      Text(t('filters.source')),Text(t('filters.voice')),Text(t('filters.quality')),
    ]),
    ...providerRows(group,variants,props),
    !variants.length && Text(t('search.emptyHint')).style('online-secondary'),
  ].filter(Boolean));
  const rail = other.length && VStack().spacing(12).style('online-related').children([
    Text(t(groups.some(g=>g.releaseSeason)?'browse.seasons':'browse.related')).style('online-section-name'),
    VStack().spacing(6).style('online-related-list').children(other.map(g=>related(g,actions,registry))),
  ]);
  return VStack().spacing(18).style('online-workspace').children([
    hero,HStack().spacing(32).style('online-comparison').children([list,rail].filter(Boolean)),
  ]);
}
