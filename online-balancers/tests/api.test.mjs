import assert from 'node:assert/strict';
import test from 'node:test';

import { createOnlineBalancersClient, resolveApiBase } from '../plugin/api/onlineBalancersClient.js';

test('API client sends one page session id with regular and streaming requests', async () => {
  const calls = [];
  const done = `${JSON.stringify({ type: 'done', response: { items: [], errors: {} } })}\n`;
  const client = createOnlineBalancersClient({
    apiBase: 'https://api.test',
    sessionId: 'page-session-1',
    fetchImpl: async (url, options) => {
      calls.push({ path: new URL(url).pathname, headers: options.headers });
      return {
        ok: true,
        json: async () => ({}),
        body: new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode(done));
            controller.close();
          },
        }),
      };
    },
  });

  await client.getEpisodes({ provider: 'kodik', sourceId: '1', query: {} });
  await client.search({ title: 'Anime' }, ['kodik']);

  assert.deepEqual(calls, [
    {
      path: '/api/v1/episodes',
      headers: { 'Content-Type': 'application/json', 'X-Potok-Online-Session': 'page-session-1' },
    },
    {
      path: '/api/v1/search',
      headers: { 'Content-Type': 'application/json', 'X-Potok-Online-Session': 'page-session-1' },
    },
  ]);
});

test('API client sends episodes and playback batch through fetch with the page session header', async () => {
  const calls = [];
  const client = createOnlineBalancersClient({
    apiBase: 'https://online.test',
    sessionId: 'page-session-batch',
    http: {
      async request() {
        throw new Error('PotokSDK HTTP must not handle backend requests');
      },
    },
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return { ok: true, json: async () => ({}) };
    },
  });

  await client.getEpisodes({ provider: 'kodik', sourceId: '1', query: {} });
  await client.resolvePlaybacks([
    { id: 'current', provider: 'kodik', sourceId: '1', query: {} },
  ]);

  assert.deepEqual(calls.map(({ url, options }) => ({
    path: new URL(url).pathname,
    method: options.method,
    headers: options.headers,
    body: JSON.parse(options.body),
  })), [
    {
      path: '/api/v1/episodes',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Potok-Online-Session': 'page-session-batch',
      },
      body: { provider: 'kodik', sourceId: '1', query: {} },
    },
    {
      path: '/api/v1/playback/batch',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Potok-Online-Session': 'page-session-batch',
      },
      body: {
        items: [{ id: 'current', provider: 'kodik', sourceId: '1', query: {} }],
      },
    },
  ]);
});

test('streaming search always uses fetch and never PotokSDK HTTP', async () => {
  const calls = [];
  const done = `${JSON.stringify({ type: 'done', response: { items: [], errors: {} } })}\n`;
  const client = createOnlineBalancersClient({
    apiBase: 'https://online.test',
    sessionId: 'page-session-search',
    http: {
      async request() {
        throw new Error('request transport must not handle streaming search');
      },
      async stream() {
        throw new Error('stream transport must not handle streaming search');
      },
    },
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return {
        ok: true,
        body: new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode(done));
            controller.close();
          },
        }),
      };
    },
  });

  await client.search({ title: 'Anime' }, ['kodik']);

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://online.test/api/v1/search');
  assert.deepEqual(calls[0].options.headers, {
    'Content-Type': 'application/json',
    'X-Potok-Online-Session': 'page-session-search',
  });
});

test('API client derives its origin from the served plugin module and forwards provider filters', async () => {
  const calls = [];
  const client = createOnlineBalancersClient({
    apiBase: resolveApiBase('https://api.test/plugin/app/bootstrap.js'),
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return { ok: true, json: async () => ({ items: [], errors: {} }) };
    },
  });

  await client.search({ title: 'Anime' }, ['kodik']);
  assert.equal(calls[0].url, 'https://api.test/api/v1/search');
  assert.deepEqual(JSON.parse(calls[0].options.body), {
    query: { title: 'Anime' },
    providers: ['kodik'],
  });
  assert.equal(client.audioUrl('ticket', 'mp4'), 'https://api.test/api/v1/audio/ticket.mp4');
});

test('API client falls back to the sandbox page origin when runtime API context is absent', () => {
  const previousDocument = globalThis.document;
  globalThis.document = { baseURI: 'https://online.potok.rip/plugin/media/42' };

  try {
    assert.equal(resolveApiBase(), 'https://online.potok.rip');
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});

test('API client exposes problem details from failed requests', async () => {
  const client = createOnlineBalancersClient({
    apiBase: 'https://api.test',
    fetchImpl: async () => ({
      ok: false,
      status: 502,
      json: async () => ({ detail: 'provider unavailable' }),
    }),
  });

  await assert.rejects(() => client.search({ title: 'Anime' }), /provider unavailable/);
});

test('API client keeps all application operations behind one transport seam', async () => {
  const calls = [];
  const client = createOnlineBalancersClient({
    apiBase: 'https://api.test',
    fetchImpl: async (url, options) => {
      calls.push({ path: new URL(url).pathname, body: JSON.parse(options.body) });
      return { ok: true, json: async () => ({}) };
    },
  });

  await client.getEpisodes({ provider: 'kodik', sourceId: '1', query: {} });
  await client.resolvePlayback({ provider: 'kodik', sourceId: '1', query: {} });
  await client.resolvePlaybacks(
    [{ id: 'current', provider: 'kodik', sourceId: '1', query: {} }],
    { kinopub: { provider: 'kinopub', values: { accessToken: 'token' } } },
  );
  await client.refreshPlayback('session');
  assert.deepEqual(calls, [
    { path: '/api/v1/episodes', body: { provider: 'kodik', sourceId: '1', query: {} } },
    { path: '/api/v1/playback', body: { provider: 'kodik', sourceId: '1', query: {} } },
    {
      path: '/api/v1/playback/batch',
      body: {
        items: [{ id: 'current', provider: 'kodik', sourceId: '1', query: {} }],
        accounts: { kinopub: { provider: 'kinopub', values: { accessToken: 'token' } } },
      },
    },
    { path: '/api/v1/refresh', body: { session: 'session' } },
  ]);
});

test('API client attaches only the explicitly selected provider account', async () => {
  const calls = [];
  const client = createOnlineBalancersClient({
    apiBase: 'https://api.test',
    fetchImpl: async (_url, options) => {
      calls.push(JSON.parse(options.body));
      return { ok: true, json: async () => ({ items: [], errors: {} }) };
    },
  });

  const account = { provider: 'kinopub', values: { accessToken: 'private-token' } };
  await client.search({ title: 'Movie' }, ['kinopub'], null, { kinopub: account });
  assert.deepEqual(calls[0], {
    query: { title: 'Movie' },
    providers: ['kinopub'],
    accounts: { kinopub: account },
  });
});

test('API client exposes request-local account connection operations', async () => {
  const calls = [];
  const client = createOnlineBalancersClient({
    apiBase: 'https://api.test',
    fetchImpl: async (url, options) => {
      calls.push({ path: new URL(url).pathname, body: JSON.parse(options.body) });
      return { ok: true, json: async () => ({}) };
    },
  });

  await client.startKinoPubDevice();
  await client.pollKinoPubDevice('device-code');
  await client.refreshKinoPubAccount('refresh-token');
  await client.startFilmixDevice();
  await client.pollFilmixDevice('filmix-code');
  await client.loginRezka({ host: 'https://rezka.ag', login: 'user', password: 'secret' });

  assert.deepEqual(calls, [
    { path: '/api/v1/accounts/kinopub/device/start', body: {} },
    { path: '/api/v1/accounts/kinopub/device/poll', body: { code: 'device-code' } },
    { path: '/api/v1/accounts/kinopub/refresh', body: { refreshToken: 'refresh-token' } },
    { path: '/api/v1/accounts/filmix/device/start', body: {} },
    { path: '/api/v1/accounts/filmix/device/poll', body: { code: 'filmix-code' } },
    {
      path: '/api/v1/accounts/rezka/login',
      body: { host: 'https://rezka.ag', login: 'user', password: 'secret' },
    },
  ]);
});

test('search streams NDJSON chunks to the callback in order and resolves with the done payload', async () => {
  const donePayload = {
    items: [{ provider: 'kodik', providerName: 'Kodik', sourceId: '1', title: 'A' }],
    errors: { anidub: 'timeout' },
  };
  const lines = [
    { type: 'provider', provider: 'kodik', items: donePayload.items },
    { type: 'provider-error', provider: 'anidub', error: 'timeout' },
    { type: 'done', response: donePayload },
  ];
  const stream = new ReadableStream({
    start(controller) {
      for (const line of lines) controller.enqueue(new TextEncoder().encode(`${JSON.stringify(line)}\n`));
      controller.close();
    },
  });
  const client = createOnlineBalancersClient({
    apiBase: 'https://api.test',
    fetchImpl: async () => ({ ok: true, json: async () => ({}) , body: stream }),
  });

  const seen = [];
  const final = await client.search({ title: 'A' }, ['kodik', 'anidub'], chunk => seen.push(chunk));
  assert.deepEqual(seen.map(chunk => chunk.type), ['provider', 'provider-error']);
  assert.equal(seen[0].provider, 'kodik');
  assert.deepEqual(final, donePayload);
});

test('search rejects when the stream ends without a done chunk', async () => {
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(`${JSON.stringify({ type: 'provider', provider: 'kodik', items: [] })}\n`));
      controller.close();
    },
  });
  const client = createOnlineBalancersClient({
    apiBase: 'https://api.test',
    fetchImpl: async () => ({ ok: true, json: async () => ({}) , body: stream }),
  });

  await assert.rejects(
    () => client.search({ title: 'A' }, ['kodik']),
    /done chunk/,
  );
});
