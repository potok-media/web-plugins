import { anidub } from './anidub.js';
import { aniliberty } from './aniliberty.js';
import { animevost } from './animevost.js';
import { animego } from './animego.js';
import { animeon } from './animeon.js';
import { animelib } from './animelib.js';
import { collaps } from './collaps.js';
import { hdvb } from './hdvb.js';
import { vkmovie } from './vkmovie.js';
import { redheadsound } from './redheadsound.js';
import { eneyida } from './eneyida.js';
import { gencit } from './gencit.js';
import { lift } from './lift.js';
import { animedia } from './animedia.js';
import { rudub } from './rudub.js';
import { ninepeso } from './ninepeso.js';
import { kodik } from './kodik.js';
import { lordfilm } from './lordfilm.js';
import { videohub } from './videohub.js';
import { rutubemovie } from './rutubemovie.js';
import { veoveo } from './veoveo.js';
import { aladin } from './aladin.js';
import { filmix } from './filmix.js';
import { kinopub } from './kinopub.js';
import { rezka } from './rezka.js';
import { defineSource } from './defineSource.js';

export function createSourceRegistry(sources) {
  const ordered = [...sources];
  const byId = new Map();
  for (const source of ordered) {
    if (byId.has(source.id)) throw new Error(`Duplicate online source '${source.id}'`);
    byId.set(source.id, source);
  }
  return Object.freeze({
    all: Object.freeze(ordered),
    ids: Object.freeze(ordered.map(source => source.id)),
    free: Object.freeze(ordered.filter(source => source.access === 'free')),
    accounts: Object.freeze(ordered.filter(source => source.access === 'account')),
    get(id) { return byId.get(String(id || '')); },
    has(id) { return byId.has(String(id || '')); },
  });
}

export const sourceRegistry = createSourceRegistry([
  anidub,
  aniliberty,
  animevost,
  kodik,
  lordfilm,
  animego,
  videohub,
  rutubemovie,
  animeon,
  animelib,
  veoveo,
  collaps,
  hdvb,
  vkmovie,
  redheadsound,
  eneyida,
  gencit,
  lift,
  animedia,
  rudub,
  ninepeso,
  aladin,
  filmix,
  kinopub,
  rezka,
  defineSource({ id: 'animebesst', name: 'Animebesst', category: 'anime', slow: true }),
  defineSource({ id: 'dreamerscast', name: 'Dreamerscast', category: 'anime', slow: true }),
  defineSource({ id: 'mikai', name: 'Mikai', category: 'anime' }),
  defineSource({ id: 'ailiberty', name: 'AiLiberty', category: 'anime', slow: true }),
  defineSource({ id: 'rgshows', name: 'RgShows' }),
  defineSource({ id: 'asiage', name: 'AsiaGe', slow: true, capabilities: { movies: false } }),
  defineSource({ id: 'geosaitebi', name: 'Geosaitebi', category: 'movies', slow: true, capabilities: { series: false } }),
  defineSource({ id: 'kinoflix', name: 'Kinoflix', slow: true }),
  defineSource({ id: 'bamboo', name: 'BamBoo (UA)', slow: true }),
  defineSource({ id: 'kinoukr', name: 'KinoUkr (UA)', slow: true }),
  defineSource({ id: 'uafilm', name: 'UAFilm (UA)', slow: true }),
  defineSource({ id: 'uakino', name: 'UaKino (UA)', slow: true }),
  defineSource({ id: 'leproduction', name: 'LeProduction', slow: true }),
  defineSource({ id: 'kinoteatrkg', name: 'Kinoteatr.kg', slow: true, capabilities: { series: false } }),
  defineSource({ id: 'kinotochka', name: 'Kinotochka', slow: true }),
  defineSource({ id: 'fancdn', name: 'FanCDN', access: 'account', authMode: 'session', capabilities: { series: false } }),
  defineSource({ id: 'kinogo', name: 'Kinogo', slow: true }),
  defineSource({ id: 'zetflix', name: 'Zetflix', slow: true }),
]);
