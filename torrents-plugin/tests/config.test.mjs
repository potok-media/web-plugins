import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { PotokSDK } from 'potok-sdk';
import { resolveJacredApiKey, resolveJacredUrl, resolveSearchEngineUrl, resolveSearchSource, resolveTorrUrl } from '../utils/config.js';

test('manifest exposes the complete JacRed configuration contract', async () => {
  const manifest = JSON.parse(await readFile(
    new URL('../manifest.json', import.meta.url),
    'utf8',
  ));

  assert.ok(manifest.permissions.includes('custom-css'));
  assert.equal(manifest.config.searchSource.default, 'jacred');
  assert.equal(manifest.config.searchSource.layoutRow, 'search-source');
  assert.equal(manifest.config.jacredURL.type, 'string');
  assert.equal(manifest.config.jacredURL.default, 'https://jacred.stream');
  assert.equal(manifest.config.jacredURL.layoutRow, 'search-source');
  assert.equal(manifest.config.searchEngineURL.default, '');
  assert.equal(manifest.config.searchEngineURL.layoutRow, 'search-source');
  assert.equal(manifest.config.jacredApiKey.type, 'string');
  assert.equal(manifest.config.jacredApiKey.default, '');
});

test('one settings tab owns its styles without targeting the host form', async () => {
  const cssModule = await readFile(new URL('../settings/styles.js', import.meta.url), 'utf8');
  const manifest = JSON.parse(await readFile(new URL('../manifest.json', import.meta.url)));
  assert.deepEqual(manifest.slots.filter(s => s.slotName === 'settings-tabs').map(s => s.id), ['torrents-search-source']);
  assert.match(cssModule, /injectHostCss\('potok-torrents-settings'/);
  assert.doesNotMatch(cssModule, /#config-|\.declarative-|\.settings-card-form/);
});

test('TV defaults, Web profile fallback and local overrides remain independent', async t => {
  const manifest = JSON.parse(await readFile(new URL('../manifest.json', import.meta.url)));
  const config = Object.fromEntries(Object.entries(manifest.config).map(([k, v]) => [k, v.default]));
  const local = new Map();
  t.mock.method(PotokSDK.storage.local, 'getItem', async key => local.get(key) ?? null);
  const previous = PotokSDK.runtime.context.config;
  t.after(() => { PotokSDK.runtime.context.config = previous; });
  PotokSDK.runtime.context.config = config;
  assert.equal(await resolveSearchSource(), 'jacred');
  assert.equal(await resolveJacredUrl(), 'https://jacred.stream');
  assert.equal(await resolveTorrUrl(), 'https://torrent.potok.rip');
  assert.equal(await resolveSearchEngineUrl(), '');
  config.playerServerURL = 'https://profile.test';
  config.searchEngineURL = 'https://search.test';
  config.jacredApiKey = 'fixture';
  assert.equal(await resolveTorrUrl(), 'https://profile.test');
  assert.equal(await resolveSearchEngineUrl(), 'https://search.test');
  assert.equal(await resolveJacredApiKey(), 'fixture');
  local.set('searchSource', 'potok');
  local.set('torrentGoURL', 'https://local.test/');
  local.set('searchEngineURL', 'local.test/search');
  local.set('jacredApiKey', '');
  assert.equal(await resolveSearchSource(), 'potok');
  assert.equal(await resolveTorrUrl(), 'https://local.test');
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
