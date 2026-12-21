import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {reviewedPermissions} from './fixtures/permissions.mjs';

import { PotokSDK, registrations } from './fixtures/sdk.mjs';

test('manifest requests both HTTP permissions and only reviewed capabilities', () => {
  const manifest = JSON.parse(readFileSync(new URL('../manifest.json',import.meta.url),'utf8'));
  assert.deepEqual([...manifest.permissions].sort(),[...reviewedPermissions].sort());
});

test('plugin starts against the current Core SDK surface', async () => {
  const originalSetInterval = globalThis.setInterval;
  globalThis.setInterval = () => 1;
  PotokSDK.http.request = async () => ({ status: 503, data: null });

  try {
    await import('../index.js');
    await new Promise((resolve) => setImmediate(resolve));
  } finally {
    globalThis.setInterval = originalSetInterval;
  }

  assert.equal(registrations.streams.length, 1);
  const source = registrations.streams[0];
  for (const method of [
    'search',
    'getEpisodes',
    'getSeasonsMetadata',
    'saveSeasonOverride',
    'clearSeasonOverride',
    'saveFileOverride',
    'clearFileOverride',
    'saveEpisodeBinding',
    'getPlaybackInfo',
    'getPlaybackMetadata',
    'refreshStreamUrl',
    'resumePlayback',
  ]) {
    assert.equal(typeof source[method], 'function', `${method} must be registered`);
  }
  assert.deepEqual(
    registrations.slots.map((slot) => slot.id).sort(),
    ['torrents-media-actions', 'torrents-search-source', 'torrents-sidebar-status'],
  );
});

test('compatible host opens the registered plugin page, older host retains watch navigation', async t => {
  const paths = [];
  t.mock.method(globalThis,'setInterval',()=>1);
  const ui = PotokSDK.ui;
  Object.assign(ui,{node(){},presentEpisodes(){},dismissEpisodes(){},stopVideo(){},navigateTo:path=>paths.push(path)});
  ui.components = {InlinePlayer(){},Button:()=>({variant(){return this;},onClick:fn=>fn})};
  registrations.slots.length = 0;
  await import('../index.js?page');
  assert.equal(registrations.slots.filter(slot=>slot.slotName === 'extension-page').length,1);
  const action = registrations.slots.find(slot=>slot.slotName === 'media-actions');
  const props = {mediaType:'tv',mediaId:42,context:{media:{titleId:'mal:1',mediaId:'mal:2',type:'series',
    parts:[{id:'mal:2',title:'Show',videos:[]}]}}};
  action.render(props).layout();
  action.render({...props,streamPage:{version:1,returnTo:'/media/tv/42',canPlay:true}}).layout();
  assert.match(paths[0],/^\/media\/tv\/42\/watch\/potok-torrents/);
  assert.match(paths[1],/^\/extensions\/potok-torrents\?/);
});
