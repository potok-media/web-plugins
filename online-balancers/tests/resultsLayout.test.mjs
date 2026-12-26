import assert from 'node:assert/strict';
import test from 'node:test';
import { createCoreHttp } from './helpers/coreHttp.mjs';

// Poster-grid results: skeleton cards during the flight, real cards once provider chunks
// land, and the full-card hit button opens the source.
test('results render as a poster grid with skeletons and a full-card hit area', async context => {
  globalThis.document = { baseURI: 'https://api.test/plugin/' };

  const translations = {};
  const rendered = [];
  const presented = [];
  globalThis.document = { baseURI: 'https://api.test/plugin/' };
  const component = (type, value) => ({
    type,
    text: value,
    childrenList: [],
    id(v) { this.idValue = v; return this; },
    variant(v) { this.variantValue = v; return this; },
    icon(v) { this.iconValue = v; return this; },
    style(v) { this.styleValue = this.styleValue ? `${this.styleValue} ${v}` : v; return this; },
    label(v) { this.labelValue = v; return this; },
    title(v) { this.titleValue = v; return this; },
    subtitle(v) { this.subtitleValue = v; return this; },
    spacing() { return this; },
    gap() { return this; },
    alignItems() { return this; },
    justifyContent() { return this; },
    width() { return this; },
    height() { return this; },
    minWidth(v) { this.minWidthValue = v; return this; },
    rounded() { return this; },
    aspectRatio(v) { this.aspectRatioValue = v; return this; },
    lines(v) { this.linesValue = v; return this; },
    fit() { return this; },
    alt(v) { this.altValue = v; return this; },
    placement() { return this; },
    moreLabel(v) { this.moreLabelValue = v; return this; },
    panelLabel(v) { this.panelLabelValue = v; return this; },
    size() { return this; },
    active() { return this; },
    open(v) { this.openValue = v; return this; },
    items(v) { this.itemsValue = v; return this; },
    options(v) { this.optionsValue = v; return this; },
    value() { return this; },
    child(child) { this.childrenList.push(child); return this; },
    children(children) { this.childrenList = children; return this; },
    onClick(callback) { this.click = callback; return this; },
    onChange(callback) { this.change = callback; return this; },
    onClose() { return this; },
    onAction() { return this; },
    actionLabel() { return this; },
    backdropSrc() { return this; },
    loading(v) { this.loadingValue = v; return this; },
    description() { return this; },
  });

  // The vault stores one document under its own storage key.
  const pluginStorage = new Map([
    ['provider-accounts', JSON.stringify({ version: 1, accounts: { filmix: { accessToken: 'tok' } } })],
  ]);
  globalThis.PotokSDK = {
    runtime: { context: { plugin: { apiBase: 'https://api.test' } } },
    http: createCoreHttp(),
    storage: {
      local: {
        async getItem(key) { return pluginStorage.get(key) ?? null; },
        async setItem(key, value) { pluginStorage.set(key, value); },
        async removeItem(key) { pluginStorage.delete(key); },
      },
    },
    i18n: {
      registerTranslations(next) { Object.assign(translations, next); },
      language: 'ru',
      t(key, options = {}) {
        const [namespace, path] = key.split(':');
        const language = translations.ru?.[namespace] || {};
        const value = path.split('.').reduce((current, segment) => current?.[segment], language);
        return String(value ?? key).replace(/\{\{(\w+)\}\}/g, (_m, name) => String(options[name] ?? ''));
      },
    },
    streams: { registerStreamSource() {} },
    registerSlotContribution() {},
    ui: {
      components: new Proxy({}, { get: (_target, type) => (value) => component(String(type), value) }),
      navigateTo() {},
      injectHostCss() {},
      render(layout) { rendered.push({ layout }); },
      showHUD() {},
      presentEpisodes(panel) { presented.push(panel); },
      dismissEpisodes() {},
      playVideo() {},
    },
  };

  const requests = [];
  // NDJSON streaming mock: one line per finished provider (result or error), then the
  // done chunk. Lines after the first carry delays so the UI renders intermediate states.
  const encoder = new TextEncoder();
  const ndjsonBody = (lines) => {
    let index = 0;
    return {
      getReader: () => ({
        read: () => {
          if (index >= lines.length) return Promise.resolve({ done: true, value: undefined });
          const entry = lines[index++];
          return new Promise(resolve => setTimeout(
            () => resolve({ done: false, value: encoder.encode(`${entry.line}\n`) }),
            entry.delay ?? 0,
          ));
        },
      }),
    };
  };
  globalThis.fetch = async (url, options) => {
    const body = JSON.parse(options.body);
    requests.push(body);
    const path = new URL(url).pathname;
    if (path === '/api/v1/episodes') {
      return { ok: true, json: async () => ({ episodes: [{ id: 'e1', number: 1, title: 'Эпизод 1' }], seasonsCount: 1 }) };
    }
    if (path !== '/api/v1/search') return { ok: true, json: async () => ({}) };
    const providers = body.providers || [];
    const isSingle = providers.length === 1;
    const allItems = [
      { provider: 'kodik', providerName: 'Kodik', sourceId: '1', title: 'Тайтл', quality: '720p', voice: 'AniDUB', mediaType: 'tv' },
      { provider: 'aniliberty', providerName: 'AniLiberty', sourceId: '2', title: 'Тайтл', originalTitle: 'Title', quality: '1080p', mediaType: 'tv' },
      { provider: 'animelib', providerName: 'AnimeLib', sourceId: '3', title: 'Тайтл', quality: '1080p', mediaType: 'tv' },
    ];
    const item = (entry) => allItems.find(candidate => candidate.provider === entry);
    const lines = isSingle
      ? [
        { line: JSON.stringify({ type: 'provider', provider: providers[0], items: [{ provider: providers[0], providerName: providers[0], sourceId: '9', title: 'Тайтл', quality: '480p', mediaType: 'tv' }] }) },
        { line: JSON.stringify({ type: 'done', response: { items: [{ provider: providers[0], providerName: providers[0], sourceId: '9', title: 'Тайтл', quality: '480p', mediaType: 'tv' }], errors: {} } }) },
      ]
      : [
        { line: JSON.stringify({ type: 'provider', provider: 'kodik', items: [item('kodik')] }), delay: 60 },
        { line: JSON.stringify({ type: 'provider', provider: 'aniliberty', items: [item('aniliberty')] }), delay: 30 },
        { line: JSON.stringify({ type: 'provider', provider: 'animelib', items: [item('animelib')] }), delay: 30 },
        { line: JSON.stringify({ type: 'provider-error', provider: 'anidub', error: 'provider timeout after 20s' }), delay: 30 },
        { line: JSON.stringify({ type: 'provider-error', provider: 'lordfilm', error: '403 blocked by WAF' }), delay: 30 },
        { line: JSON.stringify({ type: 'provider', provider: 'filmix', items: [{ provider: 'filmix', providerName: 'filmix', sourceId: '9', title: 'Тайтл', quality: '480p', mediaType: 'tv' }] }), delay: 60 },
        { line: JSON.stringify({ type: 'done', response: { items: [...allItems, { provider: 'filmix', providerName: 'filmix', sourceId: '9', title: 'Тайтл', quality: '480p', mediaType: 'tv' }], errors: { anidub: 'provider timeout after 20s', lordfilm: '403 blocked by WAF' } } }) },
      ];
    return { ok: true, json: async () => ({ items: [], errors: {} }), body: ndjsonBody(lines) };
  };

  // i18n.js is a side-effect module loaded by plugin/index.js — bootstrap alone
  // does not pull it, so load it explicitly to register the translations.
  await import('../plugin/i18n.js');
  const { bootstrap } = await import('../plugin/app/bootstrap.js');
  const app = bootstrap();
  const { controller, registry, state } = app;

  const waitFor = async (predicate, attempts = 400) => {
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      if (predicate()) return;
      await new Promise(resolve => setTimeout(resolve, 5));
    }
    throw new Error('condition was not met in time');
  };

  const latest = () => rendered.at(-1)?.layout;
  const findDeep = (node, predicate) => {
    if (!node) return null;
    if (Array.isArray(node)) {
      for (const child of node) {
        const hit = findDeep(child, predicate);
        if (hit) return hit;
      }
      return null;
    }
    if (predicate(node)) return node;
    return findDeep(node.childrenList, predicate);
  };
  const resultsGrid = () => {
    const pageContent = latest()?.childrenList?.[0]?.childrenList?.[0];
    return pageContent?.childrenList?.find(item => item.styleValue?.startsWith('online-results-grid')) ?? null;
  };
  const findCard = grid => (grid?.childrenList || [])
    .find(child => String(child.styleValue ?? '').startsWith('online-grid-card')
      && !String(child.styleValue ?? '').includes('online-grid-card-skeleton'));

  controller.applyRoute({
    query: { q: 'Тайтл' },
  });

  // Mid-flight: the skeleton poster grid renders while the first chunk is on its way.
  await waitFor(() => resultsGrid()?.childrenList?.length > 0);
  assert.ok(
    findDeep(latest(), node => node.styleValue === 'online-search-toolbar'),
    'compact search toolbar remains visible while providers are loading',
  );
  const providerDetails = findDeep(
    latest(),
    node => node.type === 'Dropdown' && node.styleValue === 'online-source-details',
  );
  assert.ok(
    providerDetails,
    'all provider statuses are available from the details menu',
  );
  assert.equal(providerDetails.itemsValue.length, registry.all.length);
  assert.equal(
    findDeep(latest(), node => node.styleValue === 'online-source-activity'),
    null,
    'the expanded provider strip is not rendered',
  );
  assert.ok(
    findDeep(resultsGrid(), node => node.type === 'Skeleton'),
    'skeleton poster cards render during loading',
  );
  assert.equal(resultsGrid().childrenList.length, 6, 'the initial grid reserves six card slots');
  assert.ok(
    resultsGrid().childrenList.every(node => node.styleValue === 'online-grid-card online-grid-card-skeleton'),
    'every loading slot mirrors the real result-card structure',
  );
  assert.ok(
    resultsGrid().childrenList.every(node => findDeep(
      node,
      child => child.type === 'Skeleton'
        && child.variantValue === 'media'
        && child.aspectRatioValue === '2 / 3',
    )),
    'every loading card reserves the poster aspect ratio with a media skeleton',
  );
  assert.ok(
    resultsGrid().childrenList.every(node => findDeep(
      node,
      child => child.type === 'Skeleton' && child.variantValue === 'text',
    )),
    'every loading card includes text skeletons for metadata',
  );

  // After the chunks land the real card replaces the skeletons: title, meta, adult badge.
  await waitFor(() => findCard(resultsGrid()));
  assert.equal(state.status, 'loading', 'the first card arrives before the full search completes');
  assert.equal(
    resultsGrid().childrenList.length,
    6,
    'arrived cards replace reserved slots without collapsing the loading grid',
  );
  assert.ok(
    findDeep(resultsGrid(), node => String(node.styleValue ?? '').includes('online-grid-card-skeleton')),
    'unresolved result slots stay skeletons while providers are still pending',
  );
  assert.ok(
    findDeep(latest(), node => node.styleValue === 'online-filters-row'),
    'filters are available as soon as partial cards arrive',
  );
  // Let the streamed chunks settle (mock deliveries have small delays).
  await new Promise(resolve => setTimeout(resolve, 500));
  const card = findCard(resultsGrid());
  assert.ok(findDeep(card, node => String(node.text ?? '') === 'Тайтл'), 'card title rendered');
  assert.ok(
    findDeep(card, node => String(node.text ?? '').includes('1080p')),
    'card meta carries the best quality',
  );
  assert.ok(
    findDeep(card, node => node.styleValue === 'online-badge-adult'),
    'the adult provider is marked on the card',
  );
  assert.ok(
    findDeep(card, node => node.styleValue === 'online-grid-providers'),
    'merged providers render on their own stable line',
  );
  assert.ok(
    findDeep(card, node => node.styleValue === 'online-grid-provider-badge'
      && String(node.text ?? '') !== 'Kodik'),
    'a merged card does not inherit the first arriving provider badge',
  );

  // The full-card hit button opens the source. A single playable item autoplays and does not hand a
  // fake one-row episode selector to the host.
  const hit = card.childrenList.find(child => child.styleValue === 'online-grid-hit');
  assert.ok(hit, 'expected the full-card hit button');
  assert.equal(hit.text, 'Тайтл', 'keyboard users can identify the card by its title');
  const { resultList } = await import('../plugin/ui/results.js');
  const single = resultList({
    groups: [{id: 'missing', title: 'Без постера', variants: [state.items[0]], year: 2026}],
    state: {...state, activeProvider:'all', activeQuality:'all', activeVoice:'all'},
    actions: {}, registry,
  }).childrenList[0];
  assert.ok(findDeep(single, node => node.styleValue === 'online-grid-fallback'));
  assert.ok(!findDeep(single, node => node.type === 'Skeleton'));
  assert.ok(!findDeep(single, node => node.styleValue === 'online-grid-providers'));
  await context.test('TV toolbar and poster focus IDs coexist with the legacy web layout',
    () => checkPlatformLayouts(state, registry));
  hit.click();
  await waitFor(() => state.selectedEpisodes.length === 1);
  assert.equal(state.activeEpisodeId, '1:1');
  assert.equal(presented.length, 0);
});

async function checkPlatformLayouts(state, registry) {
  const { buildPage } = await import('../plugin/ui/page.js');
  const events = [];
  const actions = {
    setQuality: value => events.push(value),
    openAccounts: () => events.push('accounts'),
    openSource: group => events.push(group.id),
  };
  const render = overrides => buildPage({ state: { ...state, ...overrides }, registry, actions })
    .childrenList[0].childrenList[0].childrenList;
  const sdk = globalThis.PotokSDK;
  const legacy = render();
  sdk.platform = { select: branches => branches.default() };
  assert.equal(JSON.stringify(render()), JSON.stringify(legacy));
  sdk.platform = { select: branches => branches.androidTv() };
  try {
    const loading = render({ status: 'loading', items: [], providerStatus: {} });
    assert.deepEqual(loading.map(node => node.type), ['Text', 'HStack']);
    assert.match(loading[0].text, /Тайтл.*0\//);
    const [header, toolbar, grid] = render();
    assert.match(header.text, /Тайтл/);
    assert.equal(toolbar.variantValue, 'toolbar');
    const controls = toolbar.childrenList;
    assert.deepEqual(controls.map(node => node.type), ['Select', 'Select', 'Select', 'Dropdown', 'Button']);
    assert.deepEqual(controls.slice(0, 4).map(node => node.labelValue), ['Источник', 'Качество', 'Озвучка', 'Подробнее']);
    assert.deepEqual(controls.slice(0, 3).map(node => node.optionsValue[0].label), ['Все', 'Все', 'Все']);
    assert.equal(controls[3].itemsValue.length, registry.all.length);
    assert.ok(controls.every(node => node.idValue));
    assert.equal(new Set(controls.map(node => node.idValue)).size, 5);
    controls[1].change('1080p');
    controls[4].click();
    assert.equal(grid.type, 'Grid');
    assert.equal(grid.variantValue, 'poster');
    assert.equal(grid.minWidthValue, '9rem');
    const first = grid.childrenList[0];
    const button = first.childrenList.find(node => node.type === 'Button');
    button.click();
    assert.deepEqual(events.slice(0, 2), ['1080p', 'accounts']);
    assert.ok(first.idValue.includes(events[2]));
    assert.ok(button.idValue.includes(events[2]));
    assert.notEqual(button.idValue, first.idValue);
    const extra = { ...state.items[0], mediaId: 'other', title: 'Другой', poster: 'https://example.test/other.jpg' };
    const reordered = render({ items: [extra, ...state.items] })[2].childrenList;
    assert.equal(reordered[0].childrenList[0].childrenList[0].altValue, extra.title);
    assert.ok(!reordered[0].childrenList.some(node => node.styleValue === 'online-grid-providers'),
      'a single provider is already displayed on the poster');
    assert.notEqual(reordered[0].idValue, first.idValue);
    assert.equal(reordered[1].idValue, first.idValue);
    assert.equal(reordered[1].childrenList.at(-1).idValue, button.idValue);
    const error = render({ status: 'error' });
    assert.deepEqual(error[1].childrenList.map(node => node.idValue), ['online-retry', 'online-accounts']);
    assert.equal(error[2].type, 'EmptyState');
    assert.deepEqual(render({ status: 'idle', query: '' }).map(node => node.type), ['HStack', 'EmptyState']);
  } finally {
    delete sdk.platform;
  }
}
