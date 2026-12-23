import { normalizeGroupTitle, titleAliases } from './grouping.js';
import { sourceRegistry } from '../sources/registry.js';

export function sdkMedia(context) {
  const media = context?.context?.media ?? context?.media;
  return Array.isArray(media?.parts) ? media : null;
}

export function partById(media, id) {
  if (!id || typeof id !== 'string') return null;
  const matches = media?.parts.filter(part => part?.id === id);
  return matches?.length === 1 ? matches[0] : null;
}

export function providerType(type) {
  return type === 'series' ? 'tv' : type;
}

function commonTitle(values) {
  const counts = new Map();
  for (const value of values) {
    const title = value?.trim().replace(/\s*\[\d+\s*[-–]\s*\d+\s+\p{L}+\]\s*$/u, '').trim();
    if (title) counts.set(title, (counts.get(title) || 0) + 1);
  }
  return [...counts.keys()].sort((a,b) => counts.get(b) - counts.get(a) || a.localeCompare(b))[0];
}

// Provider order and episode request failures must not change catalog lookup.
export function groupEpisodeSource(group, context) {
  const variants = group.variants;
  const years = new Set(variants.map(v => Number(v.year)).filter(year => Number.isInteger(year) && year > 0));
  const title = commonTitle(variants.map(v => v.title?.split(/\s+[/|]\s+/u)[0]));
  return {
    titleId: sdkMedia(context)?.titleId || group.titleId,
    mediaId: group.mediaId,
    title: group.mediaId ? group.title : title || group.title,
    originalTitle: commonTitle(variants.map(v => v.originalTitle)),
    year: years.size === 1 ? [...years][0] : undefined,
    isAnime: variants.some(v => sourceRegistry.get(v.providerId)?.category === 'anime'),
  };
}

// Describe the chosen result independently of the page that launched search.
export function episodeSource(stream, context) {
  if (stream.episodeSource) return stream.episodeSource;
  const media = sdkMedia(context);
  return {
    titleId: media?.titleId || stream.titleId,
    mediaId: stream.mediaId,
    title: stream.sourceTitle || stream.title,
    originalTitle: stream.originalTitle,
    year: stream.year,
  };
}

// Provider source IDs are local to the provider. Neither the active part nor a
// shared TMDB ID identifies every card in a franchise search.
export function matchPart(source, media) {
  if (!media) return null;
  if (source.mediaId) return partById(media, source.mediaId);
  const aliases = titleAliases(source);
  const candidates = media.parts.filter(part => part?.id && (!source.mediaType
    || providerType(part.mediaType) === providerType(source.mediaType))).map(part => {
    const anime = part.info?.anime;
    const titles = [part.title, part.info?.originalTitle, anime?.romaji, anime?.english,
      ...(Array.isArray(anime?.synonyms) ? anime.synonyms : [])];
    return { part, names: titles.map(normalizeGroupTitle).filter(Boolean) };
  });
  let matches = candidates.filter(({ names }) => aliases.some(alias => names.includes(alias)));
  if (!matches.length) {
    // A provider may omit the franchise prefix. Never match a bare franchise word.
    matches = candidates.filter(({ names }) => aliases.some(alias =>
      alias.includes(' ') && names.some(name => name.endsWith(` ${alias}`))));
  }
  if (source.year) {
    const exact = matches.filter(({ part }) => part.year === source.year);
    matches = exact.length ? exact : matches.filter(({ part }) => !part.year);
  }
  return matches.length === 1 ? matches[0].part : null;
}

export function identifySource(source, media) {
  const part = matchPart(source, media);
  if (!part) return source;
  return {
    ...source, mediaId: part.id, titleId: media.titleId,
    partTitle: part.title, partOriginalTitle: part.info?.originalTitle,
    partPoster: part.posterSrc || null,
    partBackdrop: part.backdropSrc || null,
    poster: part.posterSrc || source.poster,
    backdrop: part.backdropSrc || source.backdrop || null,
    partIndex: media.parts.indexOf(part), mediaType: providerType(part.mediaType),
  };
}
