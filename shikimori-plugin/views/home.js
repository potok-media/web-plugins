import { PotokSDK } from 'potok-sdk';
import { state } from '../state.js';
import { toMediaCard } from '../data/cardAdapter.js';
import { PAGE_PATH, HOME_ID } from '../constants.js';
import { openItem } from '../resolve/openItem.js';
import { VStack, MediaRow, t } from '../sdk.js';

export function homeRowLayout() {
  const items = (state.shelves.popular || []).slice(0, 12);
  if (!items.length) return VStack().id('shiki-home-empty');

  const children = [];
  if (items.length) {
    children.push(
      MediaRow().id('shiki-home-row').title(t('homeRow')).items(items.map(toMediaCard))
        .onCardClick(openItem)
        .onSeeAllClick(() => PotokSDK.ui.navigateTo(PAGE_PATH)),
    );
  }

  return VStack().id('shiki-home-wrap').children(children);
}

export function renderHomeContribution() {
  PotokSDK.ui.render(homeRowLayout(), HOME_ID);
}
