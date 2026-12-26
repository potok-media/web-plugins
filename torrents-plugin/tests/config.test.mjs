import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { PotokSDK } from 'potok-sdk';
import { resolveJacredApiKey, resolveJacredUrl, resolveSearchEngineUrl, resolveTorrUrl } from '../utils/config.js';

test('manifest supplies no server, player or search defaults', async () => {
  const manifest = JSON.parse(await readFile(
    new URL('../manifest.json', import.meta.url),
    'utf8',
  ));

  assert.ok(Object.values(manifest.config).every(field => !field.default));
  assert.equal(manifest.config.searchEngineURL, undefined);
  assert.equal(manifest.config.searchSource, undefined);
});

test('settings keep host styles; only the extension page injects CSS', async () => {
  const manifest = JSON.parse(await readFile(new URL('../manifest.json', import.meta.url)));
  assert.deepEqual(manifest.slots.filter(s => s.slotName === 'settings-tabs').map(s => s.id), ['torrents-search-source']);
  assert.doesNotMatch(await readFile(new URL('../settings/ui.js', import.meta.url), 'utf8'), /injectHostCss/);
});

test('TV and Web require explicit configuration, including when a profile has a player URL', async t => {
  const manifest = JSON.parse(await readFile(new URL('../manifest.json', import.meta.url)));
  const config = Object.fromEntries(Object.entries(manifest.config).map(([k, v]) => [k, v.default]));
  const local = new Map();
  t.mock.method(PotokSDK.storage.local, 'getItem', async key => local.get(key) ?? null);
  const previous = PotokSDK.runtime.context.config;
  t.after(() => { PotokSDK.runtime.context.config = previous; });
  PotokSDK.runtime.context.config = config;
  assert.equal(await resolveJacredUrl(), '');
  assert.equal(await resolveTorrUrl(), '');
  assert.equal(await resolveSearchEngineUrl(), '');
  config.playerServerURL = 'https://profile.test';
  config.searchEngineURL = 'https://search.test';
  config.jacredApiKey = 'fixture';
  assert.equal(await resolveTorrUrl(), '');
  assert.equal(await resolveSearchEngineUrl(), 'https://search.test');
  assert.equal(await resolveJacredApiKey(), 'fixture');
  local.set('searchSource', 'potok');
  local.set('torrentGoURL', 'https://local.test/');
  local.set('searchEngineURL', 'local.test/search');
  local.set('jacredApiKey', '');
  assert.equal(await resolveTorrUrl(), 'https://local.test');
  local.set('torrentGoURL', 'localhost:8090///');
  assert.equal(await resolveTorrUrl(), 'http://localhost:8090');
  assert.equal(local.get('torrentGoURL'), 'localhost:8090///');
  assert.equal(await resolveSearchEngineUrl(), 'http://local.test/search');
  assert.equal(await resolveJacredApiKey(), '');
});

test('legacy jacredUrl storage is migrated to canonical jacredURL', async () => {
  const originalConfig = PotokSDK.runtime.context.config;
  const originalStorage = PotokSDK.storage.local;
  const values = new Map([['jacredUrl', 'jacred.local/api/']]);

  PotokSDK.runtime.context.config = {};
  PotokSDK.storage.local = {
    getItem: async (key) => values.get(key) ?? null,
    setItem: async (key, value) => values.set(key, value),
    removeItem: async (key) => values.delete(key),
  };

  try {
    assert.equal(await resolveJacredUrl(), 'http://jacred.local/api');
    assert.equal(values.get('jacredURL'), 'jacred.local/api/');
    assert.equal(values.has('jacredUrl'), false);
  } finally {
    PotokSDK.runtime.context.config = originalConfig;
    PotokSDK.storage.local = originalStorage;
  }
});
