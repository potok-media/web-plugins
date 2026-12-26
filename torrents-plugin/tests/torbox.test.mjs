import test from 'node:test';
import assert from 'node:assert/strict';
import { createBackend } from '../backends/torbox.js';

const hash = 'a'.repeat(40);
const other = 'b'.repeat(40);
const selection = { hash, magnet: `magnet:?xt=urn:btih:${hash}&dn=test` };
const task = {
  id: 21, hash, download_present: true, download_finished: true,
  files: [
    { id: 8, name: 'Dir/1.mkv', short_name: '1.mkv', size: 345 },
    { id: 0, name: 'Dir/2.mkv', size: 678 },
  ],
};
const key = 'fake+key&test';
const link = 'https://cdn.example.org/file?signature=secret';
const ok = data => ({ status: 200, data: { success: true, error: null, data } });
const fail = (status, error) => ({ status, data: { success: false, error, detail: key + link, data: null } });

function fixture(...responses) {
  const calls = [];
  const backend = createBackend({
    config: { torboxApiKey: key },
    async request(options) {
      calls.push(options);
      const response = responses.shift();
      if (response instanceof Error) throw response;
      return response;
    },
  });
  return { calls, ...backend };
}

test('health checks credentials via Bearer, accepts SDK JSON strings', async () => {
  const api = fixture({ status: 200, data: JSON.stringify(ok({ id: 42 }).data) });
  assert.equal(await api.health(), true);
  const [call] = api.calls;
  assert.equal(call.url, 'https://api.torbox.app/v1/api/user/me');
  assert.equal(call.headers.Authorization, `Bearer ${key}`);
  assert.ok(call.timeout > 0 && call.timeoutMs === call.timeout);
});

test('anonymous TorBox requests omit Bearer and download token',async()=>{
  const calls=[];
  const backend=createBackend({config:{},request:async req=>{
    calls.push(req);
    return ok(req.url.includes('requestdl') ? link : {id:42});
  }});
  assert.equal(await backend.health(),true);
  const file={id:0,path:'test.mkv',length:10};
  assert.deepEqual(await backend.resolvePlayback({hash,file,context:{torrentId:21,hash,files:[file]}}),{streamUrl:link});
  for(const req of calls){
    assert.deepEqual(req.headers,{});
    assert.equal(new URL(req.url).searchParams.has('token'),false);
  }
});

test('cache GET deduplicates, batches by 100 and stops at quota without inventing misses', async () => {
  const hashes = Array.from({ length: 201 }, (_, i) => 'a' + i.toString(16).padStart(39, '0'));
  const api = fixture(ok([{ hash: hashes[0].toUpperCase(), name: 'x', size: 33 }]), fail(429, 'RATE_LIMIT_EXCEEDED'));
  const warnings=[];
  const states = await api.checkCache([...hashes, hashes[0].toUpperCase(), 'invalid'],e=>warnings.push(e));
  assert.deepEqual(warnings.map(e=>[e.service,e.reason,e.status]),[['torbox','limit',429]]);
  assert.equal(states[hashes[0]], 'cached');
  assert.equal(states[hashes[99]], 'uncached');
  assert.equal(states[hashes[100]], 'unknown');
  assert.equal(states[hashes[200]], 'unknown');
  assert.equal(states.invalid, 'unknown');
  assert.equal(api.calls.length, 2);
  for (const [i, call] of api.calls.entries()) {
    const url = new URL(call.url);
    assert.equal(call.method, 'GET');
    assert.equal(url.pathname, '/v1/api/torrents/checkcached');
    assert.equal(url.searchParams.get('format'), 'list');
    assert.equal(url.searchParams.get('hash'), hashes.slice(i * 100, i * 100 + 100).join(','));
    assert.equal(call.headers.Authorization, `Bearer ${key}`);
  }
});

test('cache failures and invalid responses stay unknown', async () => {
  for (const [response,reason] of [[ok(null),'invalid'],[ok([{}]),'invalid'],[fail(401,'BAD_TOKEN'),'auth'],[new Error('HTTP_TIMEOUT'),'timeout']]) {
    const warnings=[];
    assert.deepEqual(await fixture(response).checkCache([hash],e=>warnings.push(e.reason)), { [hash]: 'unknown' });
    assert.deepEqual(warnings,[reason]);
  }
});

test('existing task: match hash, preserve paths and IDs, resolve only the selected file', async () => {
  const api = fixture(ok([{ id: 1, hash: other }, { id: 21, hash: hash.toUpperCase() }]), ok(task), ok(link));
  const { items, context } = await api.resolveFiles(selection);
  assert.deepEqual(items, [{ id: 8, path: 'Dir/1.mkv', length: 345 }, { id: 0, path: 'Dir/2.mkv', length: 678 }]);
  assert.match(api.calls[0].url, /\/mylist\?/);
  assert.match(api.calls[1].url, /\/myitem\?id=21&bypass_cache=true/);
  await assert.rejects(api.resolvePlayback({ hash: other, file: items[0], context }));
  await assert.rejects(api.resolvePlayback({ hash, file: { ...items[1], id: 8 }, context }));
  assert.equal(api.calls.length, 2);
  assert.deepEqual(await api.resolvePlayback({ hash, file: items[1], context }), { streamUrl: link });
  assert.ok(api.calls.every(call => call.method === 'GET'));
  const url = new URL(api.calls[2].url);
  assert.equal(url.pathname, '/v1/api/torrents/requestdl');
  assert.deepEqual(Object.fromEntries(url.searchParams), { token: key, torrent_id: '21', file_id: '0', redirect: 'false' });
});

test('explicit selection coalesces concurrent cached-only adds using QuickJS multipart', async () => {
  const api = fixture(ok([]), ok({ hash, torrent_id: 21, auth_id: 'x' }), ok(task));
  const results = await Promise.all([api.resolveFiles(selection), api.resolveFiles(selection)]);
  assert.equal(results[1].items.length, 2);
  assert.deepEqual(api.calls.map(call => call.method), ['GET', 'POST', 'GET']);
  const call = api.calls[1];
  assert.match(call.url, /\/createtorrent$/);
  const boundary = call.headers['Content-Type'].split('multipart/form-data; boundary=')[1];
  assert.ok(boundary && call.body.endsWith(`--${boundary}--\r\n`));
  assert.ok(call.body.includes(`name="magnet"\r\n\r\nmagnet:?xt=urn:btih:${hash}`));
  assert.ok(call.body.includes('name="add_only_if_cached"\r\n\r\ntrue\r\n'));
  assert.doesNotMatch(call.body, /as_queued/);
});

test('missing cache, timeout, auth and limits: no replay, no secret-bearing errors', async () => {
  for (const [response, expected] of [
    [fail(404, 'DOWNLOAD_NOT_CACHED'), 'uncached'],
    [fail(429, 'ACTIVE_LIMIT'), 'limit'],
    [new Error('HTTP_429'), 'limit'],
    [new Error(`timeout ${link} ${key}`), 'timeout'],
    [fail(401, 'BAD_TOKEN'), 'auth'],
  ]) {
    const api = fixture(ok([]), response);
    await assert.rejects(api.resolveFiles(selection), error => {
      assert.equal(error.service,'torbox');
      assert.equal(error.reason,expected);
      assert.doesNotMatch(error.stack, /fake|signature|secret/);
      return true;
    });
    assert.equal(api.calls.length, 2);
  }
});

test('pending, missing or mismatched task never triggers replacement or playback', async () => {
  for (const response of [ok({ ...task, download_present: false }), ok({ ...task, files: null }),
    ok({ ...task, download_finished: 'false' }), ok({ ...task, files: [task.files[0], task.files[0]] }),
    ok({ ...task, hash: other }), { ...ok(null), status: 404 }]) {
    const api = fixture(ok([{ id: 21, hash }]), response);
    await assert.rejects(api.resolveFiles(selection));
    assert.deepEqual(api.calls.map(call => call.method), ['GET', 'GET']);
  }
});

test('pagination finds an existing torrent before creating one', async () => {
  const page = Array.from({ length: 500 }, (_, i) => ({ hash: other, id: 100 + i }));
  const api = fixture(ok(page), ok([task]), ok(task));
  assert.equal((await api.resolveFiles(selection)).hash, hash);
  assert.match(api.calls[1].url, /offset=500/);
  assert.ok(api.calls.every(call => call.method === 'GET'));
});

test('cached add with details needs no follow-up; inconsistent magnet fails before any request', async () => {
  const api = fixture(ok([]), ok({ hash, torrent_id: 21, details: task }));
  await assert.rejects(api.resolveFiles({ ...selection, hash: other }), {reason:'invalid'});
  assert.equal(api.calls.length, 0);
  assert.equal((await api.resolveFiles(selection)).items[1].id, 0);
  assert.equal(api.calls.length, 2);
});

test('playback refuses non-HTTPS and API permalinks without exposing response content', async () => {
  for (const value of ['file:///secret', 'https://api.torbox.app/v1/api/torrents/requestdl?token=secret']) {
    const api = fixture(ok([task]), ok(task), ok(value));
    const { items, context } = await api.resolveFiles(selection);
    await assert.rejects(api.resolvePlayback({ hash, file: items[0], context }), {service:'torbox',reason:'invalid'});
  }
});
