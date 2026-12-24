import { PotokSDK } from 'potok-sdk';

export const ONLINE_SESSION_HEADER = 'X-Potok-Online-Session';
export const ONLINE_REQUEST_TIMEOUT_MS = 60_000;

export function createOnlineSessionId({ now = Date.now, random = Math.random } = {}) {
  const timestamp = Math.trunc(now()).toString(36);
  const entropy = Array.from({ length: 4 }, () =>
    Math.floor(random() * 0x100000000).toString(36).padStart(7, '0')).join('');
  return `${timestamp}-${entropy}`;
}

export function resolveApiBase(baseUri) {
  if (baseUri) return new URL('../', baseUri).origin;
  const runtimeBase = PotokSDK?.runtime?.context?.plugin?.apiBase;
  if (runtimeBase) return String(runtimeBase).replace(/\/+$/, '');
  const pageBase = globalThis.document?.baseURI || globalThis.location?.href;
  if (pageBase) return new URL(pageBase).origin;
  throw new Error('Online Balancers: plugin API base is unavailable');
}

export function createOnlineBalancersClient({
  apiBase = resolveApiBase(),
  sessionId = createOnlineSessionId(),
} = {}) {
  const base = String(apiBase).replace(/\/+$/, '');
  const headers = Object.freeze({
    'Content-Type': 'application/json',
    [ONLINE_SESSION_HEADER]: String(sessionId),
  });

  async function post(path, body) {
    const response = await PotokSDK.http.post(
      `${base}${path}`,
      body,
      headers,
      ONLINE_REQUEST_TIMEOUT_MS,
    );
    return response.data;
  }

  // Streaming search: the backend answers with NDJSON chunks — one per finished provider
  // ("provider" / "provider-error") and a final "done" chunk with the full response.
  // Each provider chunk is forwarded to onProviderResult as it arrives; the promise
  // resolves with the done payload and rejects if the stream ends without it.
  async function streamSearch(path, body, onProviderResult) {
    let buffer = '';
    let doneResponse;

    const consumeLine = (line) => {
      if (!line) return;
      const chunk = JSON.parse(line);
      if (chunk.type === 'done') {
        doneResponse = chunk.response;
        return;
      }
      onProviderResult?.(chunk);
    };

    const consumeChunk = (rawChunk) => {
      buffer += String(rawChunk ?? '');
      let newline = buffer.indexOf('\n');
      while (newline >= 0) {
        consumeLine(buffer.slice(0, newline).trim());
        buffer = buffer.slice(newline + 1);
        newline = buffer.indexOf('\n');
      }
    };

    await PotokSDK.http.stream({
      url: `${base}${path}`,
      method: 'POST',
      headers,
      body,
      timeoutMs: ONLINE_REQUEST_TIMEOUT_MS,
    }, consumeChunk);

    consumeLine(buffer.trim());
    if (doneResponse !== undefined) return doneResponse;
    throw new Error('Online Balancers: search stream ended without a done chunk');
  }

  return Object.freeze({
    apiBase: base,
    search(query, providerIds, onProviderResult = null, accounts = null) {
      return streamSearch('/api/v1/search', { query, providers: providerIds, ...(accounts ? { accounts } : {}) }, onProviderResult);
    },
    getEpisodes(selection) {
      return post('/api/v1/episodes', selection);
    },
    resolvePlayback(selection) {
      return post('/api/v1/playback', selection);
    },
    resolvePlaybacks(items, accounts = null) {
      return post('/api/v1/playback/batch', {
        items,
        ...(accounts && Object.keys(accounts).length > 0 ? { accounts } : {}),
      });
    },
    createLazyStreams(items, accounts = null) {
      return post('/api/v1/playback/lazy', {
        items,
        ...(accounts && Object.keys(accounts).length > 0 ? { accounts } : {}),
      });
    },
    refreshPlayback(session, account = null) {
      return post('/api/v1/refresh', { session, ...(account ? { account } : {}) });
    },
    startKinoPubDevice() {
      return post('/api/v1/accounts/kinopub/device/start', {});
    },
    pollKinoPubDevice(code) {
      return post('/api/v1/accounts/kinopub/device/poll', { code });
    },
    refreshKinoPubAccount(refreshToken) {
      return post('/api/v1/accounts/kinopub/refresh', { refreshToken });
    },
    // Filmix has no activation-status endpoint: start returns a code pair, and the
    // account is stored when the user confirms activation (poll).
    startFilmixDevice() {
      return post('/api/v1/accounts/filmix/device/start', {});
    },
    pollFilmixDevice(code) {
      return post('/api/v1/accounts/filmix/device/poll', { code });
    },
    loginRezka({ host, login, password }) {
      return post('/api/v1/accounts/rezka/login', { host, login, password });
    },
    audioUrl(session, streamType = 'm3u8') {
      const extension = streamType === 'mp4' ? 'mp4' : 'm3u8';
      return `${base}/api/v1/audio/${encodeURIComponent(session)}.${extension}`;
    },
  });
}
