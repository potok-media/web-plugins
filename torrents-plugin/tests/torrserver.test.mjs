import test from 'node:test';
import assert from 'node:assert/strict';
import { createBackend } from '../backends/torrserver.js';

const root = 'https://server.invalid/prefix';
const hash = 'abcdef0123456789abcdef0123456789abcdef01';
const magnet = `magnet:?xt=urn:btih:${hash}&dn=Test`;
const file = { id: 7, path: 'Folder/Серия #1&2.mkv', length: 5_000_000_000 };
const credentials = { torrServerUsername: 'юзер', torrServerPassword: 'a:🔑' };

function setup(responses, config = {}) {
  const calls = [];
  const backend = createBackend({
    config: { torrServerURL: root + '/', ...config },
    async request(options) {
      calls.push(options);
      const next = responses.shift();
      if (next instanceof Error) throw next;
      return next;
    },
  });
  return { backend, calls };
}
const ok = data => ({ status: 200, data });

test('health checks Matrix version and protected settings with UTF-8 Basic auth', async () => {
  const { backend, calls } = setup([ok('MatriX.147.2\n'), ok('{"CacheSize":0}')], credentials);
  assert.equal(await backend.health(), true);
  assert.deepEqual(calls.map(c => [c.method, c.url, c.body]), [
    ['GET', root + '/echo', undefined],
    ['POST', root + '/settings', { action: 'get' }],
  ]);
  for (const call of calls) {
    assert.equal(call.headers.Authorization, 'Basic ' + Buffer.from('юзер:a:🔑').toString('base64'));
    assert.ok(call.timeout > 0);
  }
});

test('health rejects wrong servers, bad settings, auth failures and redacts errors', async () => {
  for (const responses of [
    [ok('<html>MatriX.152</html>')],
    [ok('MatriX.152'), ok({})],
    [ok('MatriX.152'), ok('a:🔑')],
    [new Error('a:🔑')],
  ]) {
    await assert.rejects(setup(responses, credentials).backend.health(), e =>
      e.message.includes('TorrServer') && !e.message.includes('a:🔑'));
  }
  const { backend } = setup([ok('MatriX.132'), { status: 401, data: 'secret' }]);
  await assert.rejects(backend.health(), {service:'torrserver',reason:'auth',status:401});
});

test('rejects URL credentials before transport or playback', async () => {
  const { backend, calls } = setup([], { torrServerURL: 'https://user:secret@server.invalid' });
  await assert.rejects(backend.health(), {reason:'invalid'});
  await assert.rejects(backend.resolvePlayback({ hash, file }), {reason:'invalid'});
  assert.equal(calls.length, 0);
});

test('cache state is always unknown without transport', async () => {
  const { backend, calls } = setup([]);
  assert.deepEqual(await backend.checkCache([hash.toUpperCase(), hash]), { [hash]: 'unknown' });
  assert.equal(calls.length, 0);
});

test('temporary add and get preserve server IDs when filtering non-video files', async () => {
  const { backend, calls } = setup([
    ok({ hash: hash.toUpperCase(), stat: 1 }),
    ok(JSON.stringify({ hash, file_stats: [{ id: 1, path: 'info.txt', length: 10 }, file] })),
  ]);
  const result = await backend.resolveFiles({ magnet, hash, title: 'Test' });
  assert.equal(result.hash, hash);
  assert.deepEqual(result.items, [file]);
  assert.deepEqual(calls.map(c => [c.url, c.method, c.body]), [
    [root + '/torrents', 'POST', { action: 'add', link: magnet, save_to_db: false }],
    [root + '/torrents', 'POST', { action: 'get', hash }],
  ]);
  assert.equal(calls[0].headers['Content-Type'], 'application/json');
  assert.equal(calls[0].headers.Authorization, undefined);
  const playback = await backend.resolvePlayback({ hash, file: result.items[0] });
  assert.equal(playback.streamUrl, `${root}/stream/${encodeURIComponent('Серия #1&2.mkv')}?link=${hash}&index=7&play`);
  assert.equal(calls.length, 2);
});

test('hash-only add accepts ready metadata, keeps Basic out of file result and URL', async () => {
  const { backend, calls } = setup([ok({ hash, file_stats: [file] })], credentials);
  const result = await backend.resolveFiles({ hash });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].body.link, `magnet:?xt=urn:btih:${hash}`);
  assert.deepEqual(result, { hash, items: [file] });
  const playback = await backend.resolvePlayback({ hash, file });
  assert.equal(playback.streamUrl, `${root}/stream/${encodeURIComponent('Серия #1&2.mkv')}?link=${hash}&index=7&play`);
  assert.equal(playback.headers.Authorization, 'Basic ' + Buffer.from('юзер:a:🔑').toString('base64'));
  assert.equal(calls.length, 1);
});

test('rejects missing or invalid IDs without guessing ordinal or requesting playback', async () => {
  for (const id of [undefined, 0, -1, '1&save']) {
    const invalid = { ...file, id };
    const { backend, calls } = setup([ok({ hash, file_stats: [invalid] })]);
    await assert.rejects(backend.resolveFiles({ magnet }), {reason:'invalid'});
    await assert.rejects(backend.resolvePlayback({ hash, file: invalid }), {reason:'invalid'});
    assert.equal(calls.length, 1);
  }
});

test('metadata polling is bounded, spaced and never retries add or calls drop', async t => {
  const delays = [];
  t.mock.method(globalThis, 'setTimeout', (callback, ms) => { delays.push(ms); callback(); });
  const { backend, calls } = setup(Array(100).fill(ok({ hash, stat: 1 })));
  await assert.rejects(backend.resolveFiles({ magnet }), {reason:'timeout'});
  assert.ok(calls.length > 2 && calls.length <= 46);
  assert.ok(delays.length >= calls.length - 2 && delays.every(ms => ms >= 500));
  assert.ok(calls.slice(1).every(c => c.body.action === 'get'));
});

test('malformed metadata and changed torrent identity fail before playback', async () => {
  for (const data of [
    { hash, file_stats: 'invalid' },
    { hash: 'b'.repeat(40), file_stats: [file] },
    { hash, file_stats: [{ ...file, length: 'bad' }] },
    null,
  ]) {
    const { backend, calls } = setup([ok({ hash, stat: 1 }), ok(data)]);
    await assert.rejects(backend.resolveFiles({ magnet }), {reason:'invalid'});
    assert.equal(calls.length, 2);
  }
});

test('no URL fallback for arbitrary links, failed or closed torrents stop immediately', async () => {
  const { backend, calls } = setup([ok({ hash, stat: 4 }), { status: 404 }]);
  await assert.rejects(backend.resolveFiles({ magnet: 'https://other.invalid/file' }), {reason:'invalid'});
  await assert.rejects(backend.resolveFiles({ magnet }), {reason:'unknown'});
  await assert.rejects(backend.resolveFiles({ magnet }), {reason:'http',status:404});
  assert.equal(calls.length, 2);
});
