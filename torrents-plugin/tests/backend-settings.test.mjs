import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { PotokSDK, registrations } from './fixtures/sdk.mjs';
import { reviewedPermissions } from './fixtures/permissions.mjs';
import * as config from '../utils/config.js';

const manifest = JSON.parse(await readFile(new URL('../manifest.json', import.meta.url)));
const local = new Map([['jacredApiKey', 'private-search'], ['torboxApiKey', 'private-box'],
  ['torrentBackend', 'torrentgo'], ['torrentGoURL', 'https://torrent.test'],
  ['searchSource', 'jacred'], ['jacredURL', 'https://search.test'],
  ['torrServerURL', 'https://old.test'], ['torrServerUsername', 'private-user'], ['torrServerPassword', 'private-pass']]);
const trees = [];
const messages = [];
PotokSDK.runtime.context.permissions = reviewedPermissions;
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
function openDetails() {
  if (field('source-details') && !field('source-1-url')) click('source-details');
  if (field('playback-details') && !field('check-connection')) click('playback-details');
}
const styled = (name, tree) => nodes(tree).filter(node => node.style === `potok-settings-${name}`);

test('one host-styled page contains two sections, labelled rows and no persistent footer', () => {
  const tree = slot.render().layout;
  assert.equal(tree.style, 'potok-settings-page potok-settings-replaces-config');
  assert.equal(tree.id, 'settings');
  assert.equal(styled('section', tree).length, 2);
  assert.deepEqual(styled('section-title', tree).map(n => n.name), [
    'potok-torrents:settings.search', 'potok-torrents:settings.playback',
  ]);
  assert.equal(styled('footer', tree).length, 0);
  assert.equal(nodes(tree).filter(n => n.type === 'Divider').length, 3);
  const rows = styled('row', tree);
  assert.deepEqual(rows.map(row => nodes(row).find(n => ['Select','Button'].includes(n.type)).id),
    ['source-1-type', 'source-details', 'torrentBackend', 'playback-details']);
  assert.equal(nodes(tree).some(n => n.type === 'Input'), false);
  for (const row of rows) {
    const nativeLabels = nodes(row).filter(n => typeof n.label === 'string');
    assert.equal(styled('label', row).length + nativeLabels.length, 1);
    assert.equal(styled('control', row).length, 1);
  }
  assert.ok(styled('description', tree).some(n => n.name === 'JacRed'));
});

test('folds preserve address drafts and cannot hide pending credentials', async () => {
  const before = new Map(local);
  await click('source-details');
  assert.ok(styled('description').some(n => n.name.endsWith('localStorage')));
  assert.equal(field('torrentGoURL'), undefined);
  assert.equal(field('save-settings'), undefined);
  await change('source-1-url', 'https://draft.test');
  await click('source-details');
  assert.equal(field('source-1-url'), undefined);
  await click('playback-details');
  await change('torrentGoURL', 'server:');
  await click('playback-details');
  assert.equal(field('torrentGoURL'), undefined);
  await click('source-details');
  await click('playback-details');
  assert.equal(field('source-1-url').value, 'https://draft.test');
  assert.equal(field('torrentGoURL').value, 'server:');
  await change('source-1-apiKey', 'private-draft');
  await change('torrentBackend', 'torrserver');
  await change('torrServerPassword', 'private-pass-draft');
  for (const id of ['source-details','playback-details','auth-torrserver']) {
    assert.equal(field(id).disabled, true);
    await click(id);
  }
  assert.match(field('source-1-apiKey').placeholder, /replacement/);
  assert.match(field('torrServerPassword').placeholder, /replacement/);
  assert.doesNotMatch(JSON.stringify(trees), /private-/);
  await click('cancel-settings');
  assert.deepEqual(local, before);
  assert.equal(field('source-details').disabled, false);
  assert.equal(field('playback-details').disabled, false);
  await click('source-details');
  await click('playback-details');
});

test('TV keeps native labels and focusable controls without a second copy of the label', async () => {
  PotokSDK.platform = { current: 'androidTv' };
  try {
    openDetails();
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

test('first install starts with no player, address or sources', async () => {
  const before = new Map(local);
  const runtime = PotokSDK.runtime.context.config;
  local.clear();
  PotokSDK.runtime.context.config = {};
  try {
    const fresh = await import('../settings/ui.js?fresh');
    await fresh.initSettings(async () => ({}));
    assert.equal(field('torrentBackend').selected, '');
    assert.equal(field('add-source'),undefined);
    assert.equal(field('source-1-type').selected, '');
    assert.equal(nodes().filter(n=>n.type==='Input').length,0);
    assert.equal(field('check-source-1'),undefined);
    assert.equal(nodes().filter(n=>n.type==='Divider').length,1);
    assert.equal(field('check-connection'), undefined);
    assert.equal(field('save-settings'), undefined);
    assert.equal(field('source-details'), undefined);
    assert.equal(field('playback-details'), undefined);
    await change('torrentBackend', 'torrentgo');
    await click('playback-details');
    assert.equal(field('torrentGoURL').value, '');
    await change('source-1-type','jackett');
    await click('source-details');
    assert.equal(field('source-1-url').value, '');
    await click('save-settings');
    assert.equal(local.size, 0);
  } finally {
    PotokSDK.runtime.context.config = runtime;
    before.forEach((v,k) => local.set(k,v));
    trees.push(slot.render().layout);
  }
});

test('settings tab preserves search and TorrentGo, with no backend credentials in config or layouts', () => {
  openDetails();
  assert.equal(slot.slotName, 'settings-tabs');
  assert.ok(manifest.slots.some(s => s.id === slot.id && s.slotName === slot.slotName));
  assert.equal(field('torrentBackend').selected, 'torrentgo');
  assert.deepEqual(field('torrentBackend').options.map(o => o.value), ['', 'torrentgo', 'torrserver', 'torbox', 'realdebrid']);
  assert.equal(field('torrentGoURL').value, 'https://torrent.test');
  assert.equal(field('searchSource'), undefined);
  assert.equal(field('searchEngineURL'), undefined);
  assert.doesNotMatch(JSON.stringify(slot.render()), /engine\.test|searchSourcePotok|SearchEngine/i);
  assert.deepEqual(field('source-1-type').options.map(o => o.value), ['', 'jacred', 'prowlarr', 'jackett', 'torznab']);
  assert.equal(field('source-1-apiKey').inputType, 'password');
  for (const key of ['torrServerUsername', 'torrServerPassword', 'torboxApiKey', 'realDebridToken']) {
    assert.equal(manifest.config?.[key], undefined);
    assert.equal(field(key), undefined);
  }
  assert.doesNotMatch(JSON.stringify([slot.render(), trees]), /private-/);
});

test('one draft spans selection and slot rerenders; cancel restores saved values', async () => {
  openDetails();
  const before = new Map(local);
  assert.equal(field('save-settings'), undefined);
  await change('torrentGoURL', 'https://draft.test');
  await change('source-1-url', 'https://draft-search.test');
  await change('torrentBackend', 'torbox');
  await change('torboxApiKey', 'private-new');
  trees.push(slot.render().layout);
  assert.equal(field('save-settings').disabled, false);
  assert.equal(styled('footer').length, 1);
  assert.equal(nodes().filter(n => n.id === 'save-settings').length, 1);
  await change('torrentBackend', 'torrentgo');
  assert.equal(field('torrentGoURL').value, 'https://draft.test');
  assert.equal(field('source-1-url').value, 'https://draft-search.test');
  assert.deepEqual(local, before);
  await click('cancel-settings');
  assert.equal(field('torrentGoURL').value, 'https://torrent.test');
  assert.equal(field('source-1-url').value, 'https://search.test');
  assert.equal(field('source-2-type'), undefined);
  assert.equal(field('save-settings'), undefined);
  assert.deepEqual(local, before);
});

test('URL fields round-trip drafts without validating, normalizing or saving each keystroke', async () => {
  openDetails();
  const before = new Map(local);
  try {
    for (const [id,address] of [
      ['torrentGoURL','http://localhost:8090/'],
      ['source-1-url','https://search.test:8443/path/'],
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
  openDetails();
  const before = new Map(local);
  try {
    for (const draft of ['https:', 'https://', 'host:', 'host:65536','http://[:::]:8080']) {
      await change('source-1-url',draft);
      await click('save-settings');
      assert.deepEqual(local,before);
      assert.equal(field('source-1-url').value,draft);
      assert.ok(field('save-settings'));
    }
  } finally { if (field('cancel-settings')) await click('cancel-settings'); }
});

test('save commits all changes once; removal can be cancelled', async () => {
  openDetails();
  await change('torrentBackend', 'realdebrid');
  assert.equal(field('realDebridToken').inputType, 'password');
  await change('realDebridToken', 'private-token');
  await click('save-settings');
  assert.equal(styled('footer').length, 0);
  assert.equal(local.get('jacredApiKey'), 'private-search');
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
  openDetails();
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
  openDetails();
  for (const [response, expected] of [
    [{ configured: false, online: false }, 'backendNotConfigured'],
    [{ configured: true, online: false, status: 401 }, 'TorrServer.*401.*Доступ запрещён'],
    [{ configured: true, online: true }, 'connected'],
    [new Error('private-error'), 'TorrServer.*Проверьте адрес сервиса'],
  ]) {
    result = response;
    await click('check-connection');
    assert.match(JSON.stringify(trees.at(-1)), new RegExp(expected));
  }
  assert.doesNotMatch(JSON.stringify(messages), /private-/);
});

test('source checks and saves never reuse a key after changing type or endpoint', async () => {
  openDetails();
  const requests = [];
  PotokSDK.http.request = async request => {
    requests.push(request);
    return { status: 200, data: [] };
  };
  await change('source-1-type', 'jackett');
  assert.equal(field('source-1-url').value,'');
  assert.equal(field('clear-source-1-apiKey'), undefined);
  await change('source-1-apiKey', 'private-replacement');
  await change('source-1-type', 'jacred');
  await change('source-1-url', 'https://new.test');
  await click('check-source-1');
  assert.ok(requests.some(r => r.url.includes('new.test')));
  assert.doesNotMatch(JSON.stringify(requests), /private-/);
  assert.match(JSON.stringify(trees.at(-1)), /connected/);
  assert.equal(local.get('jacredApiKey'), 'private-search');
  await click('save-settings');
  assert.deepEqual(await config.resolveSource(), {type:'jacred',url:'https://new.test',apiKey:''});
  assert.doesNotMatch(JSON.stringify([slot.render(), trees, messages]), /private-/);
});

test('a failed source check reports localized details without leaking the request or saving', async () => {
  openDetails();
  const before = new Map(local);
  PotokSDK.http.request = async () => ({ status: 401, data: 'private-response' });
  await change('source-1-apiKey', 'private-test');
  await click('check-source-1');
  assert.match(JSON.stringify(trees.at(-1)), /Доступ запрещён/);
  assert.doesNotMatch(JSON.stringify([trees, messages]), /private-/);
  assert.deepEqual(local, before);
  await click('cancel-settings');
});

test('one selector replaces the source; clearing hides all fields and cancel restores it', async () => {
  openDetails();
  await change('source-1-type', ['prowlarr']);
  await change('source-1-url', 'https://second.test');
  await change('source-1-apiKey', 'private-second');
  assert.equal(nodes().some(n=>/^(add|remove|toggle)-source/.test(n.id)),false);
  await click('save-settings');
  const second = { type: 'prowlarr', url: 'https://second.test', apiKey: 'private-second' };
  assert.deepEqual(await config.resolveSource(),second);
  await change('source-1-type','');
  for (const id of ['source-1-url','source-1-apiKey','check-source-1']) assert.equal(field(id),undefined);
  await click('cancel-settings');
  assert.equal(field('source-1-type').selected,'prowlarr');
  assert.equal(field('source-1-url').value,second.url);
  assert.ok(field('clear-source-1-apiKey'));
  assert.doesNotMatch(JSON.stringify([slot.render(), trees, messages]), /private-/);
});

test('legacy manifest labels still resolve without promoting SearchEngine or season correction', () => {
  for (const lang of ['en', 'ru']) {
    const bundle = translations[lang]['potok-torrents'];
    assert.ok(bundle.settings.searchSource);
    assert.ok(bundle.settings.access);
    assert.equal(bundle.ui.correctSeason, undefined);
    for (const group of Object.values(bundle)) {
      for (const text of Object.values(group)) assert.doesNotMatch(text, /SearchEngine/i);
    }
    for (const item of Object.values(manifest.config ?? {})) {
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

test('deleting every source overrides a stale runtime snapshot', async () => {
  PotokSDK.runtime.context.config.jacredApiKey = 'private-legacy';
  PotokSDK.runtime.context.config.jacredURL = 'https://legacy.test';
  await change('source-1-type','');
  await click('save-settings');
  assert.equal(await config.resolveSource(),null);
  assert.doesNotMatch(JSON.stringify(trees.at(-1)), /private-/);
  delete PotokSDK.runtime.context.config.jacredApiKey;
  delete PotokSDK.runtime.context.config.jacredURL;
  assert.equal(field('cancel-settings'), undefined);
});

test('a pending login is preserved across a provider switch without appearing in a layout', async () => {
  openDetails();
  await change('torrentBackend', 'torbox');
  await change('torboxApiKey', 'private-pending');
  await change('torrentBackend', 'realdebrid');
  await change('torrentBackend', 'torbox');
  assert.match(field('torboxApiKey').placeholder, /replacement/);
  assert.doesNotMatch(JSON.stringify(slot.render()), /private-/);
  await click('save-settings');
  assert.equal(local.get('torboxApiKey'), 'private-pending');
});

function settingsComponents(legacy, extended) {
  const basic = ['SettingsPage', 'SettingsSection', 'SettingsRow', 'SettingsFooter'];
  return new Proxy({}, {
    get: (_, type) => legacy[type] ?? (extended || basic.includes(type) ? props => ({ type, props,
      id(id) { this.id = id; return this; },
      children(items) { this.children = items; return this; },
    }) : undefined),
  });
}

test('new SDK receives one page, native rows, safe keywords and a working reset callback', async () => {
  const legacy = PotokSDK.ui.components;
  const original = new Map(local);
  const scopes = [];
  PotokSDK.ui.components = settingsComponents(legacy, false);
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
    assert.equal(field('source-1-type').selected,'');
    assert.deepEqual(page.children.map(s => s.type), ['SettingsSection','Divider','SettingsSection']);
    const sections=page.children.filter(n=>n.type==='SettingsSection');
    assert.deepEqual(sections.map(s => s.props.title), ['potok-torrents:settings.search','potok-torrents:settings.playback']);
    assert.ok(sections.every(section => section.children.every((row,i) => i%2 ? row.type==='Divider' : row.type === 'SettingsRow' && row.props.label)));
    assert.ok(!nodes(page).some(n => n.type === 'Heading'));
    assert.equal(field('torboxApiKey'), undefined);
    assert.deepEqual(sections[1].children.filter(n => n.type === 'SettingsRow').map(row => row.children[0].id),
      ['torrentBackend', 'playback-details']);
    await change('torrentBackend', 'realdebrid');
    await click('playback-details');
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

test('extended settings keep drafts inside controlled disclosures and report checks inline', async () => {
  const legacy = PotokSDK.ui.components;
  const original = new Map(local);
  local.set('torrentBackend','torrentgo');
  local.set('torrentGoURL','https://torrent.test');
  PotokSDK.ui.components = settingsComponents(legacy, true);
  try {
    const sdk = await import('../settings/ui.js?extended');
    await sdk.initSettings(async () => ({online:true}));
    assert.deepEqual(nodes().filter(n => n.type === 'SettingsSection').map(n => n.props.icon), ['search','monitor-play']);
    const toggle = id => field(id).props.onToggle();
    function formGroup(id) {
      const disclosure = field(id);
      assert.deepEqual(disclosure.children.map(n => n.type), ['SettingsGroup']);
      assert.equal(nodes(disclosure).filter(n => n.type === 'SettingsGroup').length, 1);
      return nodes(disclosure.children[0]);
    }
    await change('source-1-type', 'jacred');
    assert.equal(field('source-details').props.label, 'potok-torrents:settings.connection');
    assert.equal(field('source-details').props.description, undefined);
    toggle('source-details');
    await change('source-1-url', 'https://search-draft.test');
    const source = formGroup('source-details');
    for (const id of ['source-1-url', 'source-1-apiKey', 'check-source-1']) {
      assert.ok(source.some(n => n.id === id));
    }
    assert.ok(source.some(n => n.type === 'SettingsNotice' && n.props.tone === 'info'));
    await trees.at(-1).props.onReset();
    assert.equal(field('playback-details').props.expanded, false);
    assert.equal(field('torrentGoURL'), undefined);
    toggle('playback-details');
    await click('check-connection');
    assert.ok(formGroup('playback-details').some(n => n.type === 'SettingsStatus' && n.props.tone === 'success'));
    await change('torrentBackend','torrserver');
    assert.ok(!nodes().some(n => n.type === 'SettingsStatus'));
    await change('torrServerURL','https://draft.test');
    toggle('playback-details');
    assert.equal(field('torrServerURL'), undefined);
    toggle('playback-details');
    assert.equal(field('torrServerURL').value,'https://draft.test');
    if (!field('auth-torrserver').props.expanded) toggle('auth-torrserver');
    const grid = nodes(field('auth-torrserver')).find(n => n.type === 'SettingsGrid');
    assert.equal(grid.props.columns, 2);
    assert.ok(nodes(grid).some(n => n.id === 'torrServerUsername'));
    await change('torrServerPassword','private-draft');
    for (const id of ['auth-torrserver','playback-details']) {
      assert.equal(field(id).props.disabled,true);
      toggle(id);
      assert.equal(field(id).props.expanded,true);
    }
    assert.doesNotMatch(JSON.stringify(trees.at(-1)), /private-/);
    const playback = formGroup('playback-details');
    assert.ok(playback.some(n => n.type === 'SettingsNotice' && n.props.tone === 'info'));
    assert.ok(playback.some(n => n.type === 'SettingsActions'));
    assert.ok(playback.some(n => n.id === 'check-connection'));
    await change('torrServerURL','https:/');
    await click('check-connection');
    assert.ok(nodes().some(n => n.type === 'SettingsStatus' && n.props.tone === 'error'));
    await click('save-settings');
    assert.ok(nodes().some(n => n.type === 'SettingsNotice' && n.props.tone === 'error'));
  } finally {
    local.clear();
    original.forEach((value,key) => local.set(key,value));
    PotokSDK.ui.components = legacy;
  }
});
