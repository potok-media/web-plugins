import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { PotokSDK } from 'potok-sdk';
import { checkIndexer, searchIndexer } from '../data/search-indexers.js';

const prowlarr = { type:'prowlarr', url:'https://example.test/base', apiKey:'secret+&', label:'Prowlarr' };
const jackett = { ...prowlarr, type:'jackett', label:'Jackett' };
const torznab = { ...jackett, type:'torznab', label:'RSS', url:'https://example.test/custom/api' };
const query = { title:'Кино & TV' };
const hash = 'abcdef0123456789abcdef0123456789abcdef01';
const magnet = `magnet:?xt=urn:btih:${hash}`;
const rss = items => `<rss version="2.0" xmlns:torznab="http://torznab.com/schemas/2015/feed"><channel>${items}</channel></rss>`;
let requests, response;

beforeEach(() => {
  requests = [];
  response = { status:200 };
  PotokSDK.runtime.context.permissions = ['http-direct','http-proxy'];
  PotokSDK.http.request = async options => {
    requests.push(options);
    if (response instanceof Error) throw response;
    return response;
  };
});

test('Prowlarr: key in header only, enriched releases and no private links', async () => {
  response.data = JSON.stringify([
    { title:'Show S02E03 1080p', indexer:'Tracker', magnetUrl:`${magnet}&tr=https://tracker/passkey`,
      downloadUrl:'https://example.test/?apikey=secret', seeders:5, leechers:2, size:123, publishDate:'2025-02-01' },
    { title:'Movie', infoHash:hash.toUpperCase() },
    { title:'NZB', protocol:'usenet', downloadUrl:'https://example.test/nzb' },
  ]);
  const rows = await searchIndexer(prowlarr, query);
  assert.equal(requests.length, 1);
  const [request] = requests;
  const url = new URL(request.url);
  assert.equal(url.pathname, '/base/api/v1/search');
  assert.equal(url.searchParams.get('query'), query.title);
  assert.equal(url.searchParams.get('indexerIds'), '-2');
  assert.equal(url.searchParams.has('apikey'), false);
  assert.equal(request.headers['X-Api-Key'], prowlarr.apiKey);
  assert.equal(request.directOnly, true);
  assert.deepEqual(rows.map(row => row.magnet), [magnet, magnet]);
  assert.doesNotMatch(JSON.stringify(rows), /secret|passkey|https:/);
  const [row] = rows;
  assert.deepEqual([row.hash,row.tracker,row.provider,row.kind,row.sizeBytes,row.seeds,row.peers,
    row.season,row.episode,row.publishDate], [hash,'Tracker','Prowlarr','torrent',123,5,2,2,3,'2025-02-01']);
});

test('Jackett: all-indexers Torznab, CDATA, entities, attributes and total peers', async () => {
  response.data = rss(`<item><title><![CDATA[A & B <HD>]]></title><jackettindexer id="1">A &amp; B</jackettindexer>
    <link>https://example.test/?apikey=secret</link><size>234</size>
    <torznab:attr value='${hash}' name='infohash'/>
    <torznab:attr name="seeders" value="12"/><torznab:attr name="peers" value="18"/></item>
    <item><title>&#x41; &#38; B</title><enclosure length="567" url="${magnet}&amp;dn=secret"/></item>`);
  const rows = await searchIndexer(jackett, query);
  const url = new URL(requests[0].url);
  assert.equal(url.pathname, '/base/api/v2.0/indexers/all/results/torznab/api');
  assert.deepEqual(Object.fromEntries(url.searchParams), { apikey:jackett.apiKey, t:'search', q:query.title });
  assert.equal(requests[0].directOnly, true);
  assert.deepEqual(rows.map(r => [r.title,r.size,r.magnet]), [['A & B <HD>',234,magnet],['A & B',567,magnet]]);
  assert.deepEqual([rows[0].tracker,rows[0].seeders,rows[0].leechers], ['A & B',12,6]);
  assert.doesNotMatch(JSON.stringify(rows), /secret/);
});

test('Torznab: full endpoint, optional key, magneturl and link', async () => {
  response.data = rss(`<item><title>A</title><torznab:attr name="magneturl" value="${magnet}"/></item>
    <item><title>B</title><link>magnet:?dn=X&amp;xt=urn%3Abtih%3A${hash}</link></item>`);
  const rows = await searchIndexer({ ...torznab, apiKey:'' }, query);
  assert.equal(requests[0].url, `${torznab.url}?t=search&q=${encodeURIComponent(query.title)}`);
  assert.deepEqual(rows.map(r => r.hash), [hash,hash]);
});

test('magnet parsing works without browser globals and ignores malformed or v2-only xt', async () => {
  const saved = globalThis.URLSearchParams;
  try {
    globalThis.URLSearchParams = undefined;
    response.data = [
      { title:'A', magnetUrl:`magnet:?xt=%ZZ&xt=urn:btmh:1220&xt=urn%3Abtih%3A${hash}` },
      { title:'B', magnetUrl:'magnet:?xt=urn:btmh:1220' },
      { title:'C', infoHash:'A'.repeat(32) },
    ];
    assert.deepEqual((await searchIndexer(prowlarr, query)).map(row => row.hash), [hash,'0'.repeat(40)]);
  } finally {
    globalThis.URLSearchParams = saved;
  }
});

test('private URLs cannot escape through metadata fields', async () => {
  response.data = [{ title:'Movie', infoHash:hash, indexer:'https://host/?apikey=secret',
    publishDate:'https://host/secret', downloadUrl:'https://host/secret' }];
  const rows = await searchIndexer(prowlarr, query);
  assert.doesNotMatch(JSON.stringify(rows), /secret/);
});

test('access checks validate status and capabilities without searching', async () => {
  response.data = { version:'2.0.0', appName:'Prowlarr' };
  await checkIndexer(prowlarr);
  assert.equal(requests[0].url, `${prowlarr.url}/api/v1/system/status`);
  response.data = '<?xml version="1.0"?><caps><searching/></caps>';
  await checkIndexer(jackett);
  await checkIndexer(torznab);
  for (const request of requests.slice(1)) {
    assert.equal(request.directOnly, true);
    assert.equal(new URL(request.url).searchParams.get('t'), 'caps');
  }
  response.data = '<html>login</html>';
  for (const source of [prowlarr, jackett]) await assert.rejects(checkIndexer(source), { reason:'invalid' });
});

test('keyless indexers check and search without sending an empty API key', async () => {
  for (const source of [jackett,prowlarr,torznab]) {
    const anonymous = {...source,apiKey:'  '};
    response.data = source===prowlarr ? {version:'2.0'} : '<caps/>';
    await checkIndexer(anonymous);
    response.data = source===prowlarr ? [] : rss('');
    assert.deepEqual(await searchIndexer(anonymous, query),[]);
  }
  assert.equal(requests.length,6);
  for (const request of requests) {
    assert.equal(new URL(request.url).searchParams.has('apikey'),false);
    assert.deepEqual(request.headers,{});
  }
});

test('missing configuration or either grant prevents all keyed requests', async () => {
  await assert.rejects(searchIndexer({ ...prowlarr, url:'' }, query), { reason:'unconfigured' });
  for (const grant of ['http-direct','http-proxy']) {
    PotokSDK.runtime.context.permissions = [grant];
    await assert.rejects(checkIndexer(torznab), { reason:'permission' });
    await assert.rejects(searchIndexer(prowlarr, query), { reason:'permission' });
  }
  assert.equal(requests.length, 0);
});

test('empty results, malformed feeds and download-only results are distinct', async () => {
  for (const [source,empty,invalid,unsupported] of [
    [torznab,rss(''),rss('<item>'),rss('<item><title>A</title><link>https://example.test/?apikey=secret</link></item>')],
    [prowlarr,[],{},[{ title:'A', downloadUrl:'https://example.test/?apikey=secret' }]],
  ]) {
    response.data = empty;
    assert.deepEqual(await searchIndexer(source, query), []);
    response.data = invalid;
    await assert.rejects(searchIndexer(source, query), { reason:'invalid' });
    response.data = unsupported;
    await assert.rejects(searchIndexer(source, query), { reason:'unsupported' });
  }
});

test('transport and XML failures expose only safe issues', async () => {
  for (const [failure,reason] of [
    [{ status:401 },'auth'], [{ status:429 },'limit'], [{ status:502 },'http'],
    [new Error('HTTP 403'),'auth'], [new Error('HTTP 429'),'limit'],
    [{ status:200, data:'<error code="100" description="secret"/>' },'auth'],
    [new Error('timeout secret'),'timeout'], [new Error('https://host/?apikey=secret'),'network'],
  ]) {
    response = failure;
    await assert.rejects(searchIndexer(jackett, query), error => {
      assert.equal(error.reason, reason);
      assert.doesNotMatch(`${error.message} ${JSON.stringify(error)}`, /secret/);
      return true;
    });
  }
});
