import { PotokSDK } from 'potok-sdk';
import { CATALOG_LIMIT } from './constants.js';

const ALLOWED_ORDER = ['popularity', 'ranked', 'aired_on', 'name', 'random'];
const ALLOWED_KIND = ['tv', 'movie', 'ova', 'ona', 'special'];
const ALLOWED_STATUS = ['anons', 'ongoing', 'released'];

async function shikiGraphql(query) {
  try {
    const res = await PotokSDK.http.post('https://shikimori.io/api/graphql', { query }, {
      'User-Agent': 'Potok-Shikimori',
    });
    if (res?.status >= 200 && res.status < 300) {
      const json = typeof res.data === 'string' ? JSON.parse(res.data) : res.data;
      return json?.data;
    }
  } catch { /* Leave unavailable shelves empty. */ }
  return null;
}

export async function fetchAnimes(filters) {
  const limit = Math.min(Math.max(parseInt(filters.limit, 10) || 20, 1), CATALOG_LIMIT);
  const page = Math.max(parseInt(filters.page, 10) || 1, 1);
  const order = ALLOWED_ORDER.includes(filters.order) ? filters.order : 'popularity';
  const args = [`page: ${page}`, `limit: ${limit}`, `order: ${order}`];
  if (ALLOWED_KIND.includes(filters.kind)) args.push(`kind: ${JSON.stringify(filters.kind)}`);
  if (ALLOWED_STATUS.includes(filters.status)) args.push(`status: ${JSON.stringify(filters.status)}`);
  if (filters.genre) args.push(`genre: ${JSON.stringify(String(filters.genre))}`);
  if (filters.search) args.push(`search: ${JSON.stringify(String(filters.search))}`);
  const data = await shikiGraphql(`{
    animes(${args.join(', ')}) {
      id malId name russian english kind score
      airedOn { year }
      poster { originalUrl mainUrl }
    }
  }`);
  return Array.isArray(data?.animes) ? data.animes : [];
}

export async function fetchGenres() {
  const data = await shikiGraphql(`{ genres(entryType: Anime) { id russian name } }`);
  return Array.isArray(data?.genres) ? data.genres : [];
}

export function toCards(animes) {
  return (animes || []).filter(anime => anime?.id != null).map(anime => ({
    shikiId: anime.id,
    malId: anime.malId,
    kind: anime.kind,
    name: anime.name,
    english: anime.english,
    russian: anime.russian,
    year: anime.airedOn?.year,
    mediaType: anime.kind === 'movie' ? 'movie' : 'tv',
    title: anime.russian || anime.name,
    subtitle: anime.airedOn?.year ? String(anime.airedOn.year) : undefined,
    posterSrc: anime.poster?.originalUrl || anime.poster?.mainUrl || undefined,
    rating: anime.score ? Number(anime.score) : undefined,
  }));
}
