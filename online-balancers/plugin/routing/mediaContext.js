import { PAGE_PATH } from '../constants.js';
import { partById, providerType, sdkMedia } from '../search/mediaParts.js';

export function numericRouteValue(value) {
  if (value == null || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function sanitizeTitle(value) {
  const letters = String(value || '').normalize('NFKC').match(/\p{L}+/gu);
  return letters ? letters.join(' ').trim() : '';
}

function mediaIdentifiers(value) {
  const identifiers = [];
  const seen = new Set();
  const add = (type, rawValue) => {
    const rawType = String(type || '').trim().toLowerCase();
    const normalizedType = ({
      tmdb_id: 'tmdb',
      imdb_id: 'imdb',
      kp: 'kinopoisk',
      kinopoisk_id: 'kinopoisk',
    })[rawType] || rawType;
    const normalizedValue = String(rawValue ?? '').trim();
    if (!normalizedType || !normalizedValue) return;
    if (seen.has(normalizedType)) return;
    seen.add(normalizedType);
    identifiers.push({ type: normalizedType, value: normalizedValue });
  };

  add('mal', /^mal:(\d+)$/.exec(value.mediaId)?.[1]);
  for (const identifier of Array.isArray(value.identifiers) ? value.identifiers : []) {
    add(identifier?.type, identifier?.value);
  }
  add('tmdb', numericRouteValue(value.tmdbId));
  add('imdb', value.imdbId);
  add('kinopoisk', numericRouteValue(value.kinopoiskId));
  return identifiers;
}

export function mediaQuery(value = {}, { includeRomaji = false } = {}) {
  const media = sdkMedia(value);
  const part = partById(media, media?.mediaId);
  if (part) {
    const ids = part.externalIds ?? {};
    value = {
      mediaId: part.id, type: part.mediaType, title: part.title, year: part.year,
      originalTitle: part.info?.originalTitle || part.info?.anime?.romaji || part.info?.anime?.english,
      tmdbId: ids.tmdb, imdbId: ids.imdb, kinopoiskId: ids.kinopoisk ?? ids.kp,
      identifiers: [
        { type: 'romaji', value: includeRomaji ? part.info?.anime?.romaji : null },
        ...Object.entries(ids).map(([type, value]) => ({ type, value })),
      ],
    };
  }
  return {
    type: providerType(value.type || value.mediaType) || null,
    title: value.title || null,
    originalTitle: value.originalTitle || value.englishTitle || null,
    imdbId: value.imdbId || null,
    year: numericRouteValue(value.year),
    tmdbId: numericRouteValue(value.tmdbId),
    kinopoiskId: numericRouteValue(value.kinopoiskId),
    identifiers: mediaIdentifiers(value),
  };
}

export function pageContextFromRoute(query = {}) {
  return mediaQuery({
    mediaId: query.mediaId,
    type: query.type || null,
    title: sanitizeTitle(query.q),
    originalTitle: sanitizeTitle(query.originalTitle),
    imdbId: query.imdbId || null,
    year: numericRouteValue(query.year),
    tmdbId: numericRouteValue(query.tmdbId),
    kinopoiskId: numericRouteValue(query.kinopoiskId),
  });
}

export function pageUrl(query, context = {}) {
  const params = new URLSearchParams();
  params.set('q', sanitizeTitle(query));
  if (context.type) params.set('type', context.type);
  if (context.originalTitle) params.set('originalTitle', sanitizeTitle(context.originalTitle));
  if (context.imdbId) params.set('imdbId', context.imdbId);
  if (context.year) params.set('year', String(context.year));
  if (context.tmdbId) params.set('tmdbId', String(context.tmdbId));
  if (context.kinopoiskId) params.set('kinopoiskId', String(context.kinopoiskId));
  if (context.media) {
    params.set('titleId', context.media.titleId);
    params.set('mediaId', context.media.mediaId);
    if (context.media.videoId) params.set('videoId', context.media.videoId);
  }
  return `${PAGE_PATH}?${params.toString()}`;
}
