import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { PotokSDK, registrations } from './fixtures/sdk.mjs';
import { resolveJacredApiKey } from '../utils/config.js';

const manifest = JSON.parse(await readFile(new URL('../manifest.json', import.meta.url)));
const local = new Map([['jacredApiKey', 'private-search'], ['torboxApiKey', 'private-box'],
  ['searchSource', 'potok'], ['searchEngineURL', 'https://engine.test'],
  ['torrServerURL', 'https://old.test'], ['torrServerUsername', 'private-user'], ['torrServerPassword', 'private-pass']]);
const trees = [];
const messages = [];
let translations;
PotokSDK.i18n.registerTranslations = bundles => { translations = bundles; };
await import('../i18n.js');
PotokSDK.storage.local = {
  getItem: async key => local.get(key) ?? null,
  setItem: async (key, value) => { local.set(key, value); },
  removeItem: async key => { local.delete(key); },
};
// Record public UI props and retain event handlers for simulated host input.
PotokSDK.ui.components = new Proxy({}, {
  get: (_, type) => type.startsWith('Settings') ? undefined : name => {
    const node = { type, name };
    const builder = new Proxy(node, {
      get: (target, key) => key in target || key === 'toJSON' || key === 'then'
        ? target[key] : value => { node[key] = value; return builder; },
    });
    return builder;
  },
});
PotokSDK.ui.render = tree => trees.push(tree);
PotokSDK.ui.showHUD = (...args) => messages.push(args);
const { initSettings } = await import('../settings/ui.js');
let result;
await initSettings(async () => {
  if (result instanceof Error) throw result;
  return result;
});
const slot = registrations.slots[0];
function nodes(tree = trees.at(-1)) {
  return [tree, ...(Array.isArray(tree.children) ? tree.children.flatMap(nodes) : [])];
}
const field = id => nodes().find(node => node.id === id);
const change = (id, value) => field(id).onChange(value);
const click = id => field(id).onClick();
const styled = (name, tree) => nodes(tree).filter(node => node.style === `potok-settings-${name}`);

test('one host-styled page contains two sections, labelled rows and no persistent footer', () => {
  const tree = slot.render().layout;
  assert.equal(tree.style, 'potok-settings-page potok-settings-replaces-config');
  assert.equal(tree.id, 'settings');
  assert.equal(styled('section', tree).length, 2);
  assert.deepEqual(styled('section-title', tree).map(n => n.name), [
    'potok-torrents:settings.playback', 'potok-torrents:settings.search',
  ]);
  assert.equal(styled('footer', tree).length, 0);
  assert.equal(nodes(tree).filter(n => ['Card', 'Divider'].includes(n.type)).length, 0);
  const rows = styled('row', tree);
  assert.ok(rows.length >= 5);
  for (const row of rows) {
    const nativeLabels = nodes(row).filter(n => typeof n.label === 'string');
    assert.equal(styled('label', row).length + nativeLabels.length, 1);
    assert.equal(styled('control', row).length, 1);
  }
  assert.ok(styled('description', tree).some(n => n.name.endsWith('localStorage')));
});

test('TV keeps native labels and focusable controls without a second copy of the label', async () => {
  PotokSDK.platform = { current: 'androidTv' };
  try {
    const tree = slot.render().layout;
    for (const input of nodes(tree).filter(n => ['Input', 'Select'].includes(n.type))) {
      assert.equal(typeof input.label, 'string');
      assert.equal(nodes(tree).filter(n => n.type === 'Text' && n.name === input.label).length, 0);
    }
    await change('torrentBackend', 'torrserver');
    assert.equal(field('torrServerPassword').inputType, 'password');
    assert.equal(field('torrServerPassword').value, '');
    assert.equal(styled('footer').length, 1);
    await click('cancel-settings');
  } finally {
    delete PotokSDK.platform;
  }
});

test('settings tab preserves search and TorrentGo, with no backend credentials in config or layouts', () => {
  assert.equal(slot.slotName, 'settings-tabs');
  assert.ok(manifest.slots.some(s => s.id === slot.id && s.slotName === slot.slotName));
  assert.equal(field('torrentBackend').selected, 'torrentgo');
  assert.deepEqual(field('torrentBackend').options.map(o => o.value), ['torrentgo', 'torrserver', 'torbox', 'realdebrid']);
  assert.equal(field('torrentGoURL').value, 'https://torrent.test');
  assert.equal(field('searchSource'), undefined);
  assert.equal(field('searchEngineURL'), undefined);
  assert.doesNotMatch(JSON.stringify(slot.render()), /engine\.test|searchSourcePotok|SearchEngine/i);
  assert.ok(field('use-jacred'));
  assert.equal(field('jacredApiKey').inputType, 'password');
  for (const key of ['torrServerUsername', 'torrServerPassword', 'torboxApiKey', 'realDebridToken']) {
    assert.equal(manifest.config?.[key], undefined);
    assert.equal(field(key), undefined);
  }
  assert.doesNotMatch(JSON.stringify([slot.render(), trees]), /private-/);
});

test('one draft spans selection and slot rerenders; cancel restores saved values', async () => {
  const before = new Map(local);
  assert.equal(field('save-settings'), undefined);
  await change('torrentGoURL', 'https://draft.test');
  await click('use-jacred');
  await change('jacredURL', 'https://draft-search.test');
  await change('torrentBackend', 'torbox');
  await change('torboxApiKey', 'private-new');
  trees.push(slot.render().layout);
  assert.equal(field('save-settings').disabled, false);
  assert.equal(styled('footer').length, 1);
  assert.equal(nodes().filter(n => n.id === 'save-settings').length, 1);
  await change('torrentBackend', 'torrentgo');
  assert.equal(field('torrentGoURL').value, 'https://draft.test');
  assert.equal(field('jacredURL').value, 'https://draft-search.test');
  assert.deepEqual(local, before);
  await click('cancel-settings');
  assert.equal(field('torrentGoURL').value, 'https://torrent.test');
  assert.ok(field('use-jacred'));
  assert.equal(field('save-settings'), undefined);
  assert.deepEqual(local, before);
});

test('URL fields round-trip drafts without validating, normalizing or saving each keystroke', async () => {
  const before = new Map(local);
  try {
    for (const [id,address] of [
      ['torrentGoURL','http://localhost:8090/'],
      ['jacredURL','https://search.test:8443/path/'],
      ['torrServerURL','[::1]:8090'],
    ]) {
      if (id==='torrServerURL') await change('torrentBackend','torrserver');
      for (let i=0;i<=address.length;i++) {
        const draft=address.slice(0,i);
        await change(id,draft);
        assert.equal(field(id).value,draft);
        assert.equal(nodes(slot.render().layout).find(n=>n.id===id).value,draft);
      }
    }
    assert.deepEqual(local,before);
  } finally { await click('cancel-settings'); }
});

test('a failed URL submission keeps the draft and blocks every storage write', async () => {
  const before = new Map(local);
  try {
    for (const draft of ['https:', 'https://', 'host:', 'host:65536','http://[:::]:8080']) {
      await change('jacredURL',draft);
      await click('save-settings');
      assert.deepEqual(local,before);
      assert.equal(field('jacredURL').value,draft);
      assert.ok(field('save-settings'));
    }
  } finally { if (field('cancel-settings')) await click('cancel-settings'); }
});

test('save commits all changes once; removal can be cancelled', async () => {
  await change('torrentBackend', 'realdebrid');
  assert.equal(field('realDebridToken').inputType, 'password');
  await change('realDebridToken', 'private-token');
  await click('save-settings');
  assert.equal(styled('footer').length, 0);
  assert.equal(local.get('searchSource'), 'potok');
  assert.equal(local.get('searchEngineURL'), 'https://engine.test');
  assert.equal(local.get('torrentBackend'), 'realdebrid');
  assert.equal(local.get('realDebridToken'), 'private-token');
  await click('clear-realDebridToken');
  assert.equal(local.get('realDebridToken'), 'private-token');
  await click('cancel-settings');
  await click('clear-realDebridToken');
  await click('save-settings');
  assert.equal(local.has('realDebridToken'), false);
  assert.equal(local.get('torboxApiKey'), 'private-box');
  assert.doesNotMatch(JSON.stringify([slot.render(), trees, messages]), /private-/);
});

test('TorrServer refuses unsafe URLs and never checks a different server with old credentials', async () => {
  const requests = [];
  PotokSDK.http.request = async request => {
    requests.push(request);
    return { status: 200, data: request.url.endsWith('/echo') ? 'MatriX.152' : { CacheSize: 1 } };
  };
  await change('torrentBackend', 'torrserver');
  await change('torrServerURL', 'http://user:private-pass@host');
  await click('save-settings');
  await click('check-connection');
  assert.equal(requests.length, 0);
  assert.equal(local.get('torrServerURL'), 'https://old.test');
  await change('torrServerURL', 'http://server.test');
  assert.match(JSON.stringify(trees.at(-1)), /serverChange/);
  await click('check-connection');
  assert.equal(requests.length, 2);
  assert.ok(requests.every(r => !r.headers?.Authorization && r.url.includes('server.test')));
  assert.equal(local.get('torrServerPassword'), 'private-pass');
  await change('torrServerUsername', 'private-user2');
  assert.match(JSON.stringify(trees.at(-1)), /basicAuthHttp/);
  await change('torrServerURL', 'https://other.test');
  await click('save-settings');
  assert.equal(local.get('torrServerURL'), 'https://other.test');
  assert.equal(local.has('torrServerPassword'), false);
  assert.equal(local.has('torrServerUsername'), false);
  assert.doesNotMatch(JSON.stringify([trees, messages]), /private-/);
});

test('connection check only reports sanitized outcomes', async () => {
  for (const [response, expected] of [
    [{ configured: false, online: false }, 'backendNotConfigured'],
    [{ configured: true, online: false, status: 401 }, 'backendUnauthorized'],
    [{ configured: true, online: true }, 'connected'],
    [new Error('private-error'), 'backendUnavailable'],
  ]) {
    result = response;
    await click('check-connection');
    assert.match(JSON.stringify(trees.at(-1)), new RegExp(expected));
  }
  assert.doesNotMatch(JSON.stringify(messages), /private-/);
});

test('JacRed key cannot follow a server change and remains removable before saving', async () => {
  await click('use-jacred');
  await change('jacredURL', 'https://new.test');
  assert.equal(local.get('jacredApiKey'), 'private-search');
  await click('save-settings');
  assert.equal(local.has('jacredApiKey'), false);
  assert.equal(local.get('jacredURL'), 'https://new.test');
  assert.equal(local.get('searchSource'), 'jacred');
  assert.equal(local.get('searchEngineURL'), 'https://engine.test');
  assert.equal(field('use-jacred'), undefined);
  assert.doesNotMatch(JSON.stringify([slot.render(), trees, messages]), /private-/);
});

test('legacy manifest labels still resolve without promoting SearchEngine or season correction', () => {
  for (const lang of ['en', 'ru']) {
    const bundle = translations[lang]['potok-torrents'];
    assert.match(bundle.settings.useJacred, /JacRed/);
    assert.equal(bundle.ui.correctSeason, undefined);
    for (const group of Object.values(bundle)) {
      for (const text of Object.values(group)) assert.doesNotMatch(text, /SearchEngine/i);
    }
    for (const item of [...Object.values(manifest.config), ...manifest.config.searchSource.options]) {
      const [group, key] = item.label.split(':')[1].split('.');
      assert.ok(bundle[group][key], item.label);
    }
  }
});

test('both languages cover cache and personal account states separately', () => {
  for (const lang of ['en', 'ru']) {
    const { cache, errors } = translations[lang]['potok-torrents'];
    for (const key of ['cached', 'uncached', 'unknown', 'accountReady', 'accountNotReady', 'accountUnknown']) assert.ok(cache?.[key], key);
    for (const key of ['backendNotConfigured', 'backendUnavailable', 'backendUnauthorized']) assert.ok(errors[key], key);
  }
});

test('a stale JacRed key from a legacy config cannot follow a new endpoint', async () => {
  PotokSDK.runtime.context.config.jacredApiKey = 'private-legacy';
  await change('jacredURL', 'https://other.test');
  await click('save-settings');
  assert.equal(local.get('jacredURL'), 'https://other.test');
  assert.equal(await resolveJacredApiKey(), '');
  assert.doesNotMatch(JSON.stringify(trees.at(-1)), /private-/);
  delete PotokSDK.runtime.context.config.jacredApiKey;
  assert.equal(field('cancel-settings'), undefined);
});

test('a pending login is preserved across a provider switch without appearing in a layout', async () => {
  await change('torrentBackend', 'torbox');
  await change('torboxApiKey', 'private-pending');
  await change('torrentBackend', 'realdebrid');
  await change('torrentBackend', 'torbox');
  assert.match(field('torboxApiKey').placeholder, /replacement/);
  assert.doesNotMatch(JSON.stringify(slot.render()), /private-/);
  await click('save-settings');
  assert.equal(local.get('torboxApiKey'), 'private-pending');
});

test('new SDK receives one page, native rows, safe keywords and a working reset callback', async () => {
  const legacy = PotokSDK.ui.components;
  const original = new Map(local);
  const scopes = [];
  PotokSDK.ui.components = new Proxy({}, {
    get: (_, type) => legacy[type] ?? (props => ({ type, props,
      id(id) { this.id = id; return this; },
      children(items) { this.children = items; return this; },
    })),
  });
  PotokSDK.ui.render = (tree, scope) => { trees.push(tree); scopes.push(scope); };
  try {
    const sdk = await import('../settings/ui.js?new-sdk');
    await sdk.initSettings(async () => ({ online: true }));
    const next = registrations.slots.at(-1);
    assert.equal(next.id, 'torrents-search-source');
    const page = next.render().layout;
    assert.equal(page.type, 'SettingsPage');
    assert.equal(page.id, 'settings');
    assert.equal(page.props.title, next.render().label);
    assert.equal(page.props.replacesConfig, true);
    assert.equal(page.props.dirty, false);
    assert.ok(page.props.keywords.includes('TorrServer'));
    assert.ok(page.props.keywords.includes('JacRed'));
    assert.ok(!page.props.keywords.some(keyword => /^(Potok|SearchEngine)$/i.test(keyword)));
    assert.equal(field('searchSource'), undefined);
    assert.equal(field('searchEngineURL'), undefined);
    assert.ok(field('jacredURL'));
    assert.deepEqual(page.children.map(s => s.type), ['SettingsSection', 'SettingsSection']);
    assert.deepEqual(page.children.map(s => s.props.title), ['potok-torrents:settings.playback', 'potok-torrents:settings.search']);
    assert.ok(page.children.every(section => section.children.every(row => row.type === 'SettingsRow' && row.props.label)));
    assert.ok(!nodes(page).some(n => n.type === 'Heading'));
    await change('torrentBackend', 'realdebrid');
    await change('realDebridToken', 'private-draft');
    const edited = trees.at(-1);
    assert.equal(edited.props.dirty, true);
    assert.equal(nodes(edited).filter(n => n.type === 'SettingsFooter').length, 1);
    assert.doesNotMatch(JSON.stringify(edited), /private-/);
    await edited.props.onReset();
    assert.equal(trees.at(-1).props.dirty, false);
    assert.equal(field('realDebridToken'), undefined);
    assert.equal(field('save-settings'), undefined);
    assert.deepEqual(local, original);
    assert.ok(scopes.every(s => s === next.id));
  } finally {
    PotokSDK.ui.components = legacy;
  }
});
