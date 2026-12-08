import { PotokSDK } from 'potok-sdk';

export const ONLINE_SESSION_HEADER = 'X-Potok-Online-Session';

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
  http = PotokSDK?.http,
  fetchImpl = globalThis.fetch,
  sessionId = createOnlineSessionId(),
} = {}) {
  if (!http && typeof fetchImpl !== 'function') {
    throw new Error('Online Balancers: Potok Core HTTP transport is unavailable');
  }
  const base = String(apiBase).replace(/\/+$/, '');
  const headers = Object.freeze({
    'Content-Type': 'application/json',
    [ONLINE_SESSION_HEADER]: String(sessionId),
  });

  async function post(path, body) {
    if (http) {
      const response = await http.request({
        url: `${base}${path}`,
        method: 'POST',
        headers,
        body,
      });
      return response.data;
    }
    const response = await fetchImpl(`${base}${path}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      let message = `Online Balancers: HTTP ${response.status}`;
      try {
        const problem = await response.json();
        message = problem.detail || problem.title || message;
      } catch {}
      throw new Error(message);
    }
    return response.json();
  }

  // Streaming search: the backend answers with NDJSON chunks — one per finished provider
  // ("provider" / "provider-error") and a final "done" chunk with the full response.
  // Each provider chunk is forwarded to onProviderResult as it arrives; the promise
  // resolves with the done payload and rejects if the stream ends without it.
  async function streamSearch(path, body, onProviderResult) {
    if (http) {
      let buffer = '';
      let donePayload;
      const consume = chunk => {
        buffer += String(chunk || '');
        let newline = buffer.indexOf('\n');
        while (newline >= 0) {
          const line = buffer.slice(0, newline).trim();
          buffer = buffer.slice(newline + 1);
          newline = buffer.indexOf('\n');
          if (!line) continue;
          const event = JSON.parse(line);
          if (event.type === 'done') donePayload = event.response;
          else onProviderResult?.(event);
        }
      };
      await http.stream({
        url: `${base}${path}`,
        method: 'POST',
        headers,
        body,
      }, consume);
      if (donePayload === undefined) {
        throw new Error('Online Balancers: search stream ended without a done chunk');
      }
      return donePayload;
    }
    const response = await fetchImpl(`${base}${path}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      let message = `Online Balancers: HTTP ${response.status}`;
      try {
        const problem = await response.json();
        message = problem.detail || problem.title || message;
      } catch {}
      throw new Error(message);
    }
    const reader = response.body?.getReader?.();
    if (!reader) return response.json();
    const decoder = new TextDecoder();
    let buffer = '';
    return new Promise((resolve, reject) => {
      const pump = async () => {
        const { done, value } = await reader.read();
        if (done) {
          reject(new Error('Online Balancers: search stream ended without a done chunk'));
          return;
        }
        buffer += decoder.decode(value, { stream: true });
        let newline = buffer.indexOf('\n');
        while (newline >= 0) {
          const line = buffer.slice(0, newline).trim();
          buffer = buffer.slice(newline + 1);
          newline = buffer.indexOf('\n');
          if (!line) continue;
          const chunk = JSON.parse(line);
          if (chunk.type === 'done') {
            resolve(chunk.response);
            return;
          }
          onProviderResult?.(chunk);
        }
        await pump();
      };
      pump().catch(reject);
    });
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
