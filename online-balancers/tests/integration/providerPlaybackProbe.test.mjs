import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const script = fileURLToPath(new URL('./providerPlaybackProbe.mjs', import.meta.url));
const args = ['--public', '--providers', 'aniliberty', '--title', 'Фрирен',
  '--year', '2023', '--kp', '123', '--type', 'tv', '--season', '2'];
const source = { provider: 'aniliberty', mediaType: 'tv', sourceId: 'original',
  title: 'Фрирен / Frieren', year: 2023 };
const done = items => JSON.stringify({ type: 'done', response: { items, errors: {} } });

async function run(t, search, media, options = args) {
  const calls = [];
  const server = createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    calls.push({ path: req.url, body: body && JSON.parse(body), session: req.headers['x-potok-online-session'] });
    switch (req.url) {
      case '/api/v1/search':
        res.write('{"type":"provider","items":[]}\r\n');
        if (search) res.end(search);
        break;
      case '/api/v1/episodes':
        res.end(JSON.stringify({ episodes: [{ season: 1, number: 1 },
          { season: 2, number: 1, audios: [{ name: 'voice', locator: 'secret' }] }] }));
        break;
      case '/api/v1/playback':
        res.end(JSON.stringify({ streamUrl: '/stream/master?secret', variants: media?.variants }));
        break;
      case '/stream/master?secret':
        res.end('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=200\nchild');
        break;
      case '/stream/child':
        res.end(media?.manifest ?? '#EXTM3U\n#EXTINF:2,\nsegment');
        break;
      case '/stream/redirect':
        res.writeHead(302, { Location: media.redirect });
        res.end();
        break;
      default: res.end(media?.bytes ?? 'secret');
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.close(); server.closeAllConnections(); });
  const env = { ...process.env, ONLINE_BALANCERS_URL: `http://127.0.0.1:${server.address().port}` };
  const result = await promisify(execFile)(process.execPath, [script, ...options], { env, timeout: 10000 })
    .catch(error => error);
  assert.doesNotMatch(result.stdout + result.stderr, /secret|https?:|\/stream\/|file:|\.mjs:\d/);
  return { calls, code: result.code ?? 0, output: result.stdout };
}

test('requires public authorization before network access', async t => {
  const r = await run(t, done([source]), null, args.slice(1));
  assert.equal(r.code, 2);
  assert.equal(r.calls.length, 0);
});

test('preserves selected MAL id on every request to anime modules', async t => {
  const { calls } = await run(t, done([source]), null, [...args, '--mal', '52991']);
  assert.equal(calls.filter(call => call.body).length, 3);
  for (const { body } of calls.filter(call => call.body))
    assert.deepEqual(body.query.identifiers, [{ type: 'mal', value: '52991' }]);
});

test('rejects spin-offs, wrong year, type, provider and ambiguous hits', async t => {
  for (const items of [
    [{ ...source, title: 'Фрирен: спин-офф' }, { ...source, year: 2024 },
      { ...source, mediaType: 'movie' }, { ...source, provider: 'other' }],
    [source, { ...source, sourceId: 'other' }],
  ]) {
    const r = await run(t, done(items));
    assert.equal(r.code, 1);
    assert.match(r.output, /selection/);
    assert.equal(r.calls.length, 1);
  }
});

test('requires final done and times out stalled NDJSON bodies', async t => {
  for (const search of ['{"type":"provider-error","error":"secret"}', null]) {
    const r = await run(t, search, null, [...args, '--timeout', '250']);
    assert.equal(r.code, 1);
    assert.match(r.output, search ? /search/ : /timeout/);
  }
});

test('blocks unapproved hosts and encrypted playlists before segment fetch', async t => {
  for (const line of ['https://secret.invalid/x', '#EXT-X-KEY:METHOD=AES-128,URI="secret"\nsegment']) {
    const r = await run(t, done([source]), { manifest: `#EXTM3U\n#EXTINF:2,\n${line}` });
    assert.equal(r.code, 1);
    assert.equal(r.calls.length, 5);
  }
});

test('only follows media redirects to approved destinations', async t => {
  for (const redirect of ['/stream/segment', '/api/v1/search', 'https://secret.invalid/x', '/stream/redirect']) {
    const r = await run(t, done([source]), { manifest: '#EXTM3U\n#EXTINF:2,\nredirect', redirect });
    assert.equal(r.calls.some(c => c.path === '/stream/segment'), redirect === '/stream/segment');
    assert.equal(r.calls.filter(c => c.path === '/api/v1/search').length, 1);
    assert.ok(r.calls.length <= 9);
  }
});

test('invalid media fails without disclosing diagnostics', async t => {
  const r = await run(t, done([source]));
  assert.equal(r.code, 1);
  assert.match(r.output, /ffprobe/);
});

test('all HLS variants are checked independently without fetching DASH or leaking labels', async t => {
  const ts = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=size=160x90',
    '-frames:v', '10', '-c:v', 'mpeg2video', '-f', 'mpegts', 'pipe:1']);
  const r = await run(t, done([source]), { bytes: ts.stdout, variants: [
    { url: '/stream/unavailable', quality: 'secret' },
    { url: '/stream/child', quality: '480p' },
    { url: '/stream/adaptive.mpd', quality: 'DASH AV1 ≤1080p' },
  ] }, [...args, '--all-hls', '--tmdb', '209867', '--imdb', 'tt22248376']);
  assert.equal(r.code, 1);
  assert.deepEqual(r.output.trim().split('\n').map(line => JSON.parse(line)), [
    { provider: 'aniliberty', variant: 1, stage: 'manifest', status: 'failed' },
    { provider: 'aniliberty', variant: 2, quality: '480p', status: 'decoded', width: 160, height: 90 },
  ]);
  assert.equal(r.calls[0].body.query.tmdbId, 209867);
  assert.equal(r.calls[0].body.query.imdbId, 'tt22248376');
  assert.ok(!r.calls.some(c => c.path.endsWith('.mpd')));
});

test('isolates provider failures and reports each requested ID', async t => {
  const options = args.map(value => value === 'aniliberty' ? 'missing,aniliberty' : value);
  const r = await run(t, done([source]), null, options);
  assert.equal(r.code, 1);
  assert.deepEqual(r.output.trim().split('\n').map(line => JSON.parse(line)), [
    { provider: 'missing', stage: 'selection', status: 'failed' },
    { provider: 'aniliberty', stage: 'ffprobe', status: 'failed' },
  ]);
});

test('NDJSON → exact source and season → HLS → actual decoded frame', async t => {
  const ts = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=size=160x90',
    '-frames:v', '10', '-c:v', 'mpeg2video', '-f', 'mpegts', 'pipe:1']);
  assert.equal(ts.status, 0);
  const r = await run(t, done([{ ...source, title: 'Фрирен: мини', sourceId: 'mini' }, source]), { bytes: ts.stdout });
  assert.equal(r.code, 0);
  assert.match(r.output, /decoded/);
  const [search, episodes, playback, master] = r.calls;
  assert.deepEqual(search.body, { providers: ['aniliberty'], query: {
    title: 'Фрирен', type: 'tv', year: 2023, kinopoiskId: 123 } });
  assert.deepEqual(episodes.body, { provider: 'aniliberty', sourceId: 'original', query: search.body.query });
  assert.deepEqual(playback.body, { ...episodes.body, season: 2, episode: 1, voice: 'voice', locator: 'secret' });
  assert.ok(search.session && search.session === episodes.session && search.session === playback.session);
  assert.equal(master.session, undefined);
});
