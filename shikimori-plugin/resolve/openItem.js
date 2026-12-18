import { PotokSDK } from 'potok-sdk';
import { getCard } from '../data/cardMeta.js';
import { t } from '../sdk.js';

export function openItem(item) {
  if (item?.id == null) return;
  const card = getCard(item.id);
  const id = card?.malId;
  if (!['string', 'number'].includes(typeof id) || !/^[1-9]\d*$/.test(String(id)) ||
      !Number.isSafeInteger(Number(id))) {
    PotokSDK.ui.showHUD('warning', t('notFound'));
    return;
  }
  const type = card.kind === 'movie' ? 'movie' : 'series';
  return PotokSDK.ui.navigateTo(`/media/${type}/mal:${id}`);
}
