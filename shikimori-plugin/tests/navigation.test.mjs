import assert from 'node:assert/strict';
import {test} from 'node:test';
import {PotokSDK} from 'potok-sdk';
import {rememberCard} from '../data/cardMeta.js';
import {openItem} from '../resolve/openItem.js';

test('opens the exact MAL release without translation through another catalog', async () => {
  const paths = [], warnings = [], reads = [];
  PotokSDK.ui.navigateTo = path => paths.push(path);
  PotokSDK.ui.showHUD = type => warnings.push(type);
  PotokSDK.storage.local.getItem = async key => { reads.push(key); };
  PotokSDK.http.get = async path => { reads.push(path); };
  for (const [shikiId,malId,kind] of [[1,'60636','tv'],[2,7,'movie'],[3,null,'tv'],[4,'1/2','ova']]) {
    rememberCard({shikiId,malId,kind});
    await openItem({id:shikiId});
  }
  assert.deepEqual(paths,['/media/series/mal:60636','/media/movie/mal:7']);
  assert.deepEqual(warnings,['warning','warning']);
  assert.deepEqual(reads,[]);
});
