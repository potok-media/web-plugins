import { sourceRegistry } from '../sources/registry.js';

export function normalizeGroupTitle(value) {
  const parts = String(value || '').normalize('NFKC').toLocaleLowerCase()
    .replace(/\s*\[\d+\s*[-–]\s*\d+\s+\p{L}+\]\s*$/u, '')
    .match(/[\p{L}\p{N}]+/gu);
  return parts ? parts.join(' ') : '';
}

export function titleAliases(item) {
  const values = [item.title, item.originalTitle];
  for (const title of [item.title, item.originalTitle]) {
    if (title) values.push(...String(title).split(/\s*[\/|]\s*/u));
  }
  return [...new Set(values.map(normalizeGroupTitle).filter(Boolean))];
}

export function compareQualities(left, right) {
  const leftNumber = Number.parseInt(left, 10) || 0;
  const rightNumber = Number.parseInt(right, 10) || 0;
  return rightNumber - leftNumber || String(left).localeCompare(String(right));
}

export function variantVoice(stream, fallback = '') {
  return fallback || stream?.voice || '';
}

const animeSource = item => sourceRegistry.get(item.providerId)?.category === 'anime';

// Standalone search has no catalog snapshot. Require a dedicated anime provider
// to list both the base title and a separately numbered sequel.
function numberedRelease(group, groups) {
  const matches = new Map();
  for (const item of group.variants.filter(animeSource)) {
    for (const alias of titleAliases(item)) {
      const match = alias.match(/^(.+?) (?:season )?([1-9]\d?)(?:nd season|rd season|th season|st season)?$/);
      if (!match || Number(match[2]) < 2) continue;
      for (const root of groups) {
        if (root === group || root.mediaType !== 'tv' || root.mediaId || !root.aliases.has(match[1])) continue;
        if (root.variants.some(v => v.providerId === item.providerId && titleAliases(v).includes(match[1]))) {
          matches.set(`${root.id}:${match[2]}`, {root, number:Number(match[2])});
        }
      }
    }
  }
  return matches.size === 1 ? matches.values().next().value : null;
}

function scopeAnimeSeasons(groups, media) {
  const root = groups.find(g => g.mediaId && g.mediaId === media?.titleId);
  for (const group of groups) {
    if (group.mediaType !== 'tv') continue;
    const part = group.mediaId && media?.parts?.find(p => p.id === group.mediaId);
    const release = group.mediaId
      ? part?.providerSeason > 1 && part.id.startsWith('mal:') && {root, number:part.providerSeason}
      : numberedRelease(group, groups);
    if (!release) continue;
    group.releaseSeason = release.number;
    const base = release.root;
    if (!base) continue;
    base.releaseSeason = 1;
    // These are candidates only. Never advertise them before seeing their episodes.
    group.sharedCandidates = base.variants.filter(v => !animeSource(v)
      && !group.variants.some(other => other.providerId === v.providerId));
  }
}

export function groupSources(items, media) {
  const groups = [];
  for (const item of items) {
    const aliases = titleAliases(item);
    const mediaType = item.mediaType || 'tv';
    let group = item.mediaId
      ? groups.find(candidate => candidate.mediaId === item.mediaId)
      : groups.find(candidate => {
        if (candidate.mediaId) return false;
        const sameType = candidate.mediaType === mediaType;
        const compatibleYear = !candidate.year || !item.year
          || candidate.year === item.year
          || (sameType && mediaType === 'tv' && Math.abs(candidate.year - item.year) <= 25);
        return sameType && compatibleYear && aliases.some(alias => candidate.aliases.has(alias));
      });

    if (!group) {
      const identity = `${mediaType}:${item.year || 'unknown'}:${aliases[0] || item.id}`;
      group = {
        id: item.mediaId ? `media:${item.mediaId}` : `group:${identity}`,
        title: item.partTitle || item.title,
        originalTitle: item.partOriginalTitle || item.originalTitle,
        year: item.year,
        poster: item.partPoster || item.poster,
        backdrop: item.partBackdrop || item.backdrop || null,
        mediaType,
        mediaId: item.mediaId,
        titleId: item.titleId,
        partIndex: item.partIndex,
        aliases: new Set(aliases),
        variants: [],
      };
      groups.push(group);
    }

    aliases.forEach(alias => group.aliases.add(alias));
    if (item.partPoster) group.poster = item.partPoster;
    else group.poster ||= item.poster;
    if (item.partBackdrop) group.backdrop = item.partBackdrop;
    else group.backdrop ||= item.backdrop || null;
    group.year ||= item.year;
    group.originalTitle ||= item.originalTitle;
    group.variants.push(item);
  }

  scopeAnimeSeasons(groups, media);
  return groups.map(group => {
    const providers = [...new Set(group.variants.map(item => item.provider).filter(Boolean))];
    const qualities = [...new Set(group.variants.map(item => item.quality).filter(Boolean))]
      .sort(compareQualities);
    const voices = [...new Set(group.variants.map(item => variantVoice(item)).filter(Boolean))]
      .sort((left, right) => String(left).localeCompare(String(right)));
    return { ...group, providers, qualities, voices };
  }).sort((left, right) => (left.partIndex ?? Infinity) - (right.partIndex ?? Infinity));
}

export function visibleGroups(groups, filters) {
  return groups.filter(group => group.variants.some(item =>
    (filters.provider === 'all' || item.providerId === filters.provider)
    && (filters.quality === 'all' || item.quality === filters.quality)
    && (filters.voice === 'all' || variantVoice(item) === filters.voice)));
}

export function stableCardId(item) {
  const value = item.id;
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = ((hash << 5) - hash + value.charCodeAt(index)) | 0;
  }
  return Math.abs(hash) || 1;
}
