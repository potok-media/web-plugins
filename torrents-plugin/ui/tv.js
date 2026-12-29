import { PotokSDK } from 'potok-sdk';
import { buildStreamList, size } from '../data/page.js';
import { t } from './labels.js';
import { titleSearch } from './nodes.js';

const ui = PotokSDK.ui;

function tvNode(type, props, children = []) {
  return ui.node(type, props, children.flat().filter(Boolean));
}

function isRu() {
  return /^ru(?:[-_]|$)/i.test(String(PotokSDK.i18n.language || 'ru'));
}

function tvLabel(ru, en) {
  return isRu() ? ru : en;
}

function mediaSidebar(context) {
  const rating = context.kpRating || context.imdbRating;
  const metaParts = [];
  if (rating) {
    metaParts.push(
      tvNode('Icon', { name: 'star', size: 16 }),
      tvNode('Text', { text: Number(rating).toFixed(1), size: 15, weight: 'semibold' }),
    );
  }
  if (context.year) {
    metaParts.push(tvNode('Text', { text: String(context.year), size: 15, variant: 'secondary' }));
  }
  const genres = Array.isArray(context.media?.genres)
    ? context.media.genres.filter(Boolean).join(', ')
    : (typeof context.media?.genres === 'string' ? context.media.genres : '');

  return tvNode('VStack', { weight: 0.24, fillHeight: true, spacing: 10 }, [
    context.posterSrc && tvNode('Image', { src: context.posterSrc, aspectRatio: '2:3', maxWidth: 160 }),
    tvNode('Heading', { text: context.title || '', size: 21 }),
    metaParts.length > 0 && tvNode('HStack', { spacing: 8 }, metaParts),
    genres && tvNode('Text', { text: genres, variant: 'secondary', size: 14, lines: 3 }),
    context.overview && tvNode('Text', { text: context.overview, size: 14, lines: 8 }),
  ]);
}

function releaseCard(entry, onInspect) {
  const { raw, ui: info } = entry;
  const meta = [info.tracker, raw.resolution || raw.quality, raw.codec, info.sizeLabel]
    .filter(Boolean)
    .join(' · ');
  const seeds = info.seeders != null ? String(info.seeders).replace(/\.0$/, '') : null;
  const peers = info.leechers != null ? String(info.leechers).replace(/\.0$/, '') : null;
  const stats = (seeds != null || peers != null) && tvNode('VStack', { align: 'end', spacing: 4 }, [
    seeds != null && tvNode('Text', {
      text: `${tvLabel('Раздают:', 'Seeders:')} ${seeds}`,
      variant: 'accent',
      size: 14,
      weight: 'semibold',
      lines: 1,
    }),
    peers != null && tvNode('Text', {
      text: `${tvLabel('Скачивают:', 'Peers:')} ${peers}`,
      variant: 'secondary',
      size: 14,
      lines: 1,
    }),
  ]);

  return tvNode('Card', {
    id: info.id,
    selected: info.isActive || info.isLastSelected,
    onClick: () => onInspect(raw),
  }, [
    tvNode('HStack', { spacing: 14, align: 'center' }, [
      tvNode('VStack', { weight: 1, spacing: 4 }, [
        tvNode('Text', { text: info.title, size: 17, weight: 'semibold', lines: 2 }),
        meta && tvNode('Text', { text: meta, variant: 'secondary', size: 14, lines: 1 }),
      ]),
      stats,
      tvNode('Icon', { name: 'chevron-right', size: 18, variant: 'muted' }),
    ]),
  ]);
}

function fileCard(file, activeId, onPlay) {
  const id = String(file.id ?? '');
  const selected = activeId != null && id === String(activeId);
  const title = file.title || file.fileName || id;
  const sub = [file.sizeLabel || size(file), file.fileName && file.fileName !== title ? file.fileName : null]
    .filter(Boolean)
    .join(' · ');

  return tvNode('Card', {
    id: `file-${id}`,
    selected,
    onClick: () => onPlay(file),
  }, [
    tvNode('HStack', { spacing: 14, align: 'center' }, [
      tvNode('Icon', { name: selected ? 'check' : 'film', size: 20 }),
      tvNode('VStack', { weight: 1, spacing: 4 }, [
        tvNode('Text', { text: title, size: 17, weight: 'semibold', lines: 2 }),
        sub && tvNode('Text', { text: sub, variant: 'secondary', size: 14, lines: 1 }),
      ]),
    ]),
  ]);
}

export function tvTree(s, a) {
  if (!s.context) {
    return tvNode('Page', { id: 'potok-torrent-tv', layout: 'canvas' }, [
      tvNode('VStack', { spacing: 16 }, [
        tvNode('EmptyState', {
          text: s.error || t('unavailable'),
          actionLabel: t(s.setup ? 'setup' : 'back'),
          onAction: s.setup ? a.setup : a.back,
        }),
      ]),
    ]);
  }

  const filesMode = s.files.length > 0 && s.busy !== 'inspect';
  const list = filesMode ? null : buildStreamList(s.streams, {
    qualityFilter: s.quality,
    activeTracker: s.tracker,
    seasonFilter: s.season,
    sortOption: s.sort,
    term: s.term,
    locale: PotokSDK.i18n.language,
    lastSelected: s.setup || s.manualTitle ? null : s.last,
    activeStream: s.stream,
    busyStream: s.busy ? s.stream : null,
    isSearching: s.searching,
  });

  const count = filesMode ? s.files.length : list.count;
  const headingText = filesMode ? tvLabel('Файлы', 'Files') : tvLabel('Источники', 'Sources');

  const statusNodes = [];
  if (!filesMode) for (const text of s.warnings || []) {
    statusNodes.push(tvNode('Alert',{text,variant:'warning'}));
  }
  if (s.error) {
    statusNodes.push(tvNode('Alert', {
      id: 'tv-error',
      text: s.error,
      variant: s.setup ? 'warning' : 'error',
      actionLabel: t(s.setup ? 'setup' : 'retry'),
      onAction: s.setup ? a.setup : s.stream ? () => a.inspect(s.stream) : a.search,
    }));
  }
  if ((s.searching && (!list || !list.rows.length)) || s.busy === 'inspect' || s.busy === 'play') {
    statusNodes.push(tvNode('LoadingSpinner', { id: 'tv-loading' }));
  } else if (!filesMode && list.showEmpty && !s.error) {
    statusNodes.push(tvNode('EmptyState', {
      id: 'tv-empty',
      text: tvLabel('Источники не найдены', 'No sources found'),
      actionLabel: t('retry'),
      onAction: a.search,
    }));
  }

  const items = filesMode
    ? s.files.map(file => fileCard(file, s.active, a.play))
    : list.rows.slice(0, s.limit).map(entry => releaseCard(entry, a.inspect));

  const rightColumn = tvNode('VStack', { weight: 0.76, fillHeight: true, spacing: 12 }, [
    tvNode('HStack', { spacing: 12, align: 'center' }, [
      tvNode('HStack', { weight: 1, spacing: 12, align: 'center' }, [
        tvNode('Heading', { text: headingText, size: 25 }),
        count > 0 && tvNode('Text', { text: String(count), variant: 'secondary', size: 18 }),
      ]),
      tvNode('Button', {
        id: 'tv-back',
        text: t('back'),
        icon: 'arrow-left',
        onClick: filesMode ? a.close : a.back,
      }),
    ]),
    !filesMode && titleSearch(s,a),
    filesMode && s.stream?.title && tvNode('Text', {
      text: s.stream.title,
      variant: 'secondary',
      size: 15,
      lines: 2,
    }),
    ...statusNodes,
    items.length > 0 && tvNode('VStack', {
      id: filesMode ? 'tv-files' : 'tv-sources',
      scroll: 'lazy',
      fillHeight: true,
      spacing: 8,
    }, items),
  ]);

  return tvNode('Page', { id: 'potok-torrent-tv', layout: 'canvas' }, [
    tvNode('HStack', { spacing: 20, fillHeight: true, align: 'top' }, [
      mediaSidebar(s.context),
      rightColumn,
    ]),
  ]);
}
