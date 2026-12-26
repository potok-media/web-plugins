import test from 'node:test';
import assert from 'node:assert/strict';
import { createBackend } from '../backends/realdebrid.js';

const hash = 'a'.repeat(40);
const other = 'b'.repeat(40);
const magnet = `magnet:?xt=urn:btih:${hash}&dn=Тест+1`;
const base = 'https://api.real-debrid.com/rest/1.0';
const links = ['https://real-debrid.com/d/A', 'https://real-debrid.com/d/B'];
const task = { id: 'RD1', hash, status: 'downloaded', links, progress: 100 };
const files = [
  { id: 1, path: '/note.txt', bytes: 2, selected: 1 },
  { id: 3, path: '/first.mkv', bytes: 30, selected: 0 },
  { id: 8, path: '/last.mp4', bytes: 80, selected: 1 },
];
const info = { ...task, files };
const file = { id: 8, path: '/last.mp4', length: 80 };
const download = 'https://cdn.example.org/download/last.mp4';

function fake(...responses) {
  const calls = [];
  const backend = createBackend({
    config: { realDebridToken: ' test-secret ' },
    async request(options) {
      calls.push(options);
      const response = responses.shift();
      if (response instanceof Error) throw response;
      if (Array.isArray(response) || !Number.isInteger(response?.status)) return { status: 200, data: response };
      return response;
    },
  });
  return { ...backend, calls };
}

test('health uses Bearer only in headers and checks premium access', async () => {
  const rd = fake('{"type":"premium","premium":600}', { type: 'free', premium: 0 });
  assert.equal(await rd.health(), true);
  const [call] = rd.calls;
  assert.equal(call.url, base + '/user');
  assert.equal(call.headers.Authorization, 'Bearer test-secret');
  assert.ok(call.timeout > 0 && call.timeout === call.timeoutMs);
  await assert.rejects(rd.health(), {reason:'auth'});
  const anonymous=createBackend({config:{},request:async req=>{
    assert.deepEqual(req.headers,{});
    return {status:200,data:{type:'premium',premium:600}};
  }});
  assert.equal(await anonymous.health(),true);
});

test('search only lists personal tasks; missing, in-progress and linkless results stay unknown', async () => {
  const third = 'c'.repeat(40);
  const rd = fake([task, { ...task, hash: other, status: 'uploading' }, { ...task, hash: third, links: [] }]);
  assert.deepEqual(await rd.checkCache([hash.toUpperCase(), hash, other, third, 'missing']), {
    [hash]: 'cached', [other]: 'unknown', [third]: 'unknown', missing: 'unknown',
  });
  assert.equal(rd.calls.length, 1);
  assert.equal(rd.calls[0].method, 'GET');
  assert.equal(rd.calls[0].url.split('?')[0], base + '/torrents');
});

test('reuses selected video and counts non-video selections when indexing links', async () => {
  const rd = fake([task], info, [info], { download, filename: 'last.mp4', filesize: 80 });
  const result = await rd.resolveFiles({ magnet, hash });
  assert.deepEqual(result.items, [file]);
  assert.doesNotMatch(JSON.stringify(result), /https|test-secret/);
  assert.equal((await rd.resolvePlayback({ ...result, file })).streamUrl, download);
  assert.deepEqual(rd.calls.filter(c => c.method === 'POST').map(c => [c.url, c.body]), [
    [base + '/unrestrict/link', 'link=https%3A%2F%2Freal-debrid.com%2Fd%2FB'],
  ]);
});

test('explicit choice adds once, waits for metadata, selects video IDs and waits for links on play', async () => {
  const ready = { ...info, files: files.map(f => ({ ...f, selected: Number(f.id !== 1) })) };
  const rd = fake([], { nb: 0, limit: 3 }, { status: 201, data: { id: task.id } },
    { ...task, status: 'magnet_conversion', links: [] },
    { ...info, status: 'waiting_files_selection', files: files.map(f => ({ ...f, selected: 0 })) },
    { status: 204, data: '' }, { ...ready, status: 'queued', links: [] }, ready, { download });
  const [result] = await Promise.all([rd.resolveFiles({ magnet, hash }), rd.resolveFiles({ magnet, hash })]);
  assert.deepEqual(result.items.map(f => f.id), [3, 8]);
  const posts = rd.calls.filter(c => c.method === 'POST');
  assert.deepEqual(posts.map(c => [c.url, c.body]), [
    [base + '/torrents/addMagnet', `magnet=magnet%3A%3Fxt%3Durn%3Abtih%3A${hash}%26dn%3D%D0%A2%D0%B5%D1%81%D1%82%2B1`],
    [base + '/torrents/selectFiles/RD1', 'files=3%2C8'],
  ]);
  assert.equal(posts[0].headers['Content-Type'], 'application/x-www-form-urlencoded');
  assert.equal((await rd.resolvePlayback({ ...result, file })).streamUrl, download);
});

test('does not select files in an existing task or add when at active limit', async () => {
  for (const [rd,reason] of [[fake([{ ...task, status: 'waiting_files_selection' }]),'pending'], [fake([], { nb: 3, limit: 3 }),'limit']]) {
    await assert.rejects(rd.resolveFiles({ magnet, hash }), {service:'realdebrid',reason});
    assert.ok(rd.calls.every(c => c.method === 'GET'));
  }
});

test('rejects ambiguous links, wrong task, terminal status or unrelated file before unrestrict', async () => {
  for (const current of [{ ...info, links: [links[0]] }, { ...info, hash: other },
    { ...info, status: 'virus' }, { ...info, files: files.slice(0, 2) }]) {
    const rd = fake([task], info, current);
    const result = await rd.resolveFiles({ hash, magnet });
    await assert.rejects(rd.resolvePlayback({ ...result, file }), /Real-Debrid/);
    assert.ok(rd.calls.every(c => c.method === 'GET'));
  }
});

test('limits stop requests; transport and API errors never expose secrets or URLs', async () => {
  const rd = fake({ status: 429, data: { error_code: 34, error: download } });
  assert.deepEqual(await rd.checkCache([hash]), { [hash]: 'unknown' });
  await assert.rejects(rd.health(), {reason:'limit'});
  assert.equal(rd.calls.length, 1);
  for (const failure of [new Error(`test-secret ${download}`), { status: 401, data: '{"error_code":8}' },
    new Error('HTTP_429'), `invalid JSON test-secret ${download}`]) {
    await assert.rejects(fake(failure).health(), e => e.service==='realdebrid' && !/test-secret|https/.test(e.message));
  }
});

test('later pages can confirm a hit; partial scans preserve known matches but never add', async () => {
  const page = Array(500).fill(task);
  const rd = fake(page, [{ ...task, hash: other }], page, new Error('offline'), page, new Error('offline'));
  assert.deepEqual(await rd.checkCache([hash, other]), { [hash]: 'cached', [other]: 'cached' });
  assert.match(rd.calls[1].url, /page=2/);
  const warnings=[];
  assert.deepEqual(await rd.checkCache([hash, other],e=>warnings.push(e.reason)), { [hash]: 'cached', [other]: 'unknown' });
  assert.deepEqual(warnings,['network']);
  await assert.rejects(rd.resolveFiles({ hash: other }), {reason:'network'});
  assert.ok(rd.calls.every(c => c.method === 'GET'));
});

test('an add response pointing to an old failed task cannot authorize editing it', async () => {
  const rd = fake([{ ...task, status: 'dead' }], { nb: 0, limit: 3 }, { status: 201, data: { id: task.id } },
    { ...info, status: 'waiting_files_selection' }, { status: 204 });
  await assert.rejects(rd.resolveFiles({ hash, magnet }), {reason:'invalid'});
  assert.ok(rd.calls.every(c => !c.url.includes('selectFiles')));
});

test('refuses duplicate links and an unrestricted file with a different name', async () => {
  const rd = fake([task], info, { ...info, links: [links[0], links[0]] }, info,
    { filename: 'wrong.mp4', download, filesize: 80 });
  const result = await rd.resolveFiles({ hash, magnet });
  await assert.rejects(rd.resolvePlayback({ ...result, file }), {reason:'invalid'});
  assert.ok(rd.calls.every(c => c.method === 'GET'));
  await assert.rejects(rd.resolvePlayback({ ...result, file }), {reason:'invalid'});
});
