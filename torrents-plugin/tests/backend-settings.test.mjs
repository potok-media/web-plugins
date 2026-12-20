import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { PotokSDK, registrations } from './fixtures/sdk.mjs';
import { resolveJacredApiKey } from '../utils/config.js';

const manifest = JSON.parse(await readFile(new URL('../manifest.json', import.meta.url)));
const local = new Map([['jacredApiKey', 'private-search'], ['torboxApiKey', 'private-box'],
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
  get: (_, type) => name => {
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

test('settings tab preserves search and TorrentGo, with no backend credentials in config or layouts', () => {
  assert.equal(slot.slotName, 'settings-tabs');
  assert.ok(manifest.slots.some(s => s.id === slot.id && s.slotName === slot.slotName));
  assert.equal(field('torrentBackend').selected, 'torrentgo');
  assert.deepEqual(field('torrentBackend').options.map(o => o.value), ['torrentgo', 'torrserver', 'torbox', 'realdebrid']);
  assert.equal(field('torrentGoURL').value, 'https://torrent.test');
  assert.equal(field('searchSource').selected, 'jacred');
  assert.equal(field('jacredApiKey').inputType, 'password');
  for (const key of ['torrServerUsername', 'torrServerPassword', 'torboxApiKey', 'realDebridToken']) {
    assert.equal(manifest.config?.[key], undefined);
    assert.equal(field(key), undefined);
  }
  assert.doesNotMatch(JSON.stringify([slot.render(), trees]), /private-/);
});

test('one draft spans selection and slot rerenders; cancel restores saved values', async () => {
  const before = new Map(local);
  assert.equal(field('save-settings').disabled, true);
  await change('torrentGoURL', 'https://draft.test');
  await change('searchSource', 'potok');
  await change('searchEngineURL', 'https://engine.test');
  await change('torrentBackend', 'torbox');
  await change('torboxApiKey', 'private-new');
  trees.push(slot.render().layout);
  assert.equal(field('save-settings').disabled, false);
  await change('torrentBackend', 'torrentgo');
  assert.equal(field('torrentGoURL').value, 'https://draft.test');
  assert.equal(field('searchEngineURL').value, 'https://engine.test');
  assert.deepEqual(local, before);
  await click('cancel-settings');
  assert.equal(field('torrentGoURL').value, 'https://torrent.test');
  assert.equal(field('searchSource').selected, 'jacred');
  assert.equal(field('save-settings').disabled, true);
  assert.deepEqual(local, before);
});

test('save commits all changes once; removal can be cancelled', async () => {
  await change('torrentBackend', 'realdebrid');
  assert.equal(field('realDebridToken').inputType, 'password');
  await change('realDebridToken', 'private-token');
  await change('searchSource', 'potok');
  await change('searchEngineURL', 'https://engine.test');
  await click('save-settings');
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
  await change('searchSource', 'jacred');
  await change('jacredURL', 'https://new.test');
  assert.equal(local.get('jacredApiKey'), 'private-search');
  await click('save-settings');
  assert.equal(local.has('jacredApiKey'), false);
  assert.equal(local.get('jacredURL'), 'https://new.test');
  assert.doesNotMatch(JSON.stringify([slot.render(), trees, messages]), /private-/);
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
  await click('cancel-settings');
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
