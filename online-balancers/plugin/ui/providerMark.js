import { resolveApiBase } from '../api/onlineBalancersClient.js';
import { Image, Text, VStack } from './sdk.js';

// Keep the asset names local: provider responses must never supply image paths.
export const logoProviders = new Set([
  'anidub', 'aniliberty', 'animedia', 'animego', 'animelib', 'animeon', 'animevost',
  'eneyida', 'filmix', 'kinopub', 'kodik', 'lordfilm', 'redheadsound',
  'rezka', 'rudub', 'rutubemovie', 'veoveo', 'videohub', 'vkmovie',
]);

const initials = new Map([
  ['aladin', 'AL'], ['animelib', 'ML'], ['collaps', 'Co'], ['eneyida', 'En'],
  ['filmix', 'Fx'], ['gencit', 'Ge'], ['hdvb', 'HD'], ['kinopub', 'KP'],
  ['lift', 'Li'], ['lordfilm', 'LF'], ['ninepeso', '9P'], ['rezka', 'Rz'],
  ['veoveo', 'VV'], ['videohub', 'VH'],
]);

export function providerMark(id, label) {
  const letters = Text(initials.get(id) || label.slice(0, 2)).style('online-initials');
  const children = [letters];
  if (logoProviders.has(id)) {
    children.push(Image(`${resolveApiBase()}/plugin/logos/${id}.png`)
      .fit('contain').style('online-provider-logo'));
  }
  const tone = logoProviders.has(id) ? id : (id.charCodeAt(0) + id.length) % 4;
  return VStack().spacing(0).style(`online-monogram online-tone-${tone}`).children(children);
}
