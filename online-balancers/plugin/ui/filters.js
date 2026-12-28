import { compareQualities } from '../search/grouping.js';
import { Button, HStack, Select, Text, t } from './sdk.js';

function selectedFilterValue(value) {
  return typeof value === 'object' && value ? value.id : value;
}

export function buildFilters({ groups, state, actions, registry }, tv = false) {
  const providerItems = [{ id: 'all', label: t('filters.all') }];
  for (const provider of registry.all) {
    const hasResults = groups.some(group => group.variants.some(item => item.providerId === provider.id));
    const needsAccount = provider.access === 'account' && !state.accounts[provider.id];
    if (hasResults || provider.access === 'account') {
      providerItems.push({
        id: provider.id,
        label: needsAccount ? `${provider.name} · ${t('filters.connectAccount')}` : provider.name,
      });
    }
  }

  const qualityItems = [{ id: 'all', label: t('filters.all') }, ...[...new Set(
    groups.flatMap(group => group.qualities),
  )].sort(compareQualities).map(quality => ({ id: quality, label: quality }))];

  const voiceItems = [{ id: 'all', label: t('filters.all') }, ...[...new Set(
    groups.flatMap(group => group.voices),
  )].sort((left, right) => String(left).localeCompare(String(right)))
    .map(voice => ({ id: voice, label: voice }))];

  const control = (label, id, items, value, style, onChange) => {
    const component = Select(id)
      .variant('glass')
      .options(items.map(item => ({ value: item.id, label: item.label })))
      .value(value)
      .style(`online-filter ${style}`)
      .onChange(next => onChange(selectedFilterValue(next) || 'all'));
    if (tv) return component.id(id).label(label);
    return HStack()
      .spacing(8)
      .style('online-filter-control')
      .children([Text(label).style('online-filter-label'), component]);
  };

  const provider = control(t('filters.source'), 'online-provider-filter', providerItems, state.activeProvider, 'online-filter-source', actions.setProvider);
  const voice = control(t('filters.voice'), 'online-voice-filter', voiceItems, state.activeVoice, 'online-filter-voice', actions.setVoice);
  if (tv) return [provider,
    control(t('filters.quality'), 'online-quality-filter', qualityItems, state.activeQuality, 'online-filter-quality', actions.setQuality),
    voice];
  const tabs=HStack().spacing(6).style('online-tabs').children(qualityItems.map(item=>
    Button(/^2160p?$/i.test(item.id)?'4K':item.label).variant('ghost')
      .style(`online-tab${item.id===state.activeQuality?' online-tab-active':''}`)
      .onClick(()=>actions.setQuality(item.id))));
  return HStack().spacing(12).style('online-filter-row').children([
    tabs,provider,voiceItems.length>1 && voice,
  ].filter(Boolean));
}
