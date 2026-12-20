import { cleanHash } from '../utils/hash.js';

const VIDEO = /\.(?:mkv|mk3d|mp4|m4v|avi|mov|webm|mpg|mpeg|ts|m2ts|mts|vob|wmv|flv|ogm|ogv|divx|3gp|asf|mxf|rmvb)$/i;
const HEX_HASH = /^[a-f0-9]{40}$/i;

function serverURL(value) {
  let url = String(value || '').trim().replace(/\/+$/, '');
  if (!url.includes('://')) url = 'http://' + url;
  // QuickJS has no browser URL parser. Reject userinfo, queries and fragments.
  if (!/^https?:\/\/(?:[\w.-]+|\[[0-9a-f:.]+\])(?::\d+)?(?:\/[^\s\\?#@]*)?$/i.test(url)) {
    throw new Error('TorrServer: invalid server URL');
  }
  return url;
}

// UTF-8 Basic auth without Buffer, TextEncoder or btoa in the plugin runtime.
function authHeaders({ torrServerUsername: user, torrServerPassword: password }) {
  if (!user && !password) return {};
  if (!user || user.includes(':')) throw new Error('TorrServer: invalid username');
  const bytes = encodeURIComponent(`${user}:${password || ''}`)
    .replace(/%([0-9a-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let encoded = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes.charCodeAt(i) << 16) | (bytes.charCodeAt(i + 1) << 8) | bytes.charCodeAt(i + 2);
    encoded += chars[n >>> 18] + chars[(n >>> 12) & 63]
      + (i + 1 < bytes.length ? chars[(n >>> 6) & 63] : '=')
      + (i + 2 < bytes.length ? chars[n & 63] : '=');
  }
  return { Authorization: 'Basic ' + encoded };
}

function torrentLink(magnet, hash) {
  if (typeof magnet === 'string' && /^magnet:\?/i.test(magnet.trim())) return magnet.trim();
  const id = cleanHash(hash);
  if (HEX_HASH.test(id)) return 'magnet:?xt=urn:btih:' + id;
  if (/^[a-z2-7]{32}$/i.test(id)) return 'magnet:?xt=urn:btih:' + id.toUpperCase();
  throw new Error('TorrServer: invalid magnet or hash');
}

function validateFile(file) {
  if (!Number.isSafeInteger(file?.id) || file.id < 1 || typeof file.path !== 'string' || !file.path) {
    throw new Error('TorrServer: invalid file');
  }
}

export function createBackend({ request, config }) {
  async function call(path, body, timeout = 10000) {
    const url = serverURL(config.torrServerURL) + path;
    const headers = authHeaders(config);
    if (body) headers['Content-Type'] = 'application/json';
    let response;
    try {
      response = await request({ url, method: body ? 'POST' : 'GET', headers, body, timeout });
    } catch {
      // Transport errors can include the original request headers.
      throw new Error('TorrServer: request failed');
    }
    if (response?.status !== 200) {
      const status = Number.isInteger(response?.status) ? response.status : 'unknown';
      throw new Error(`TorrServer: HTTP ${status}`);
    }
    if (!body || typeof response.data !== 'string') return response.data;
    try {
      return JSON.parse(response.data);
    } catch {
      throw new Error('TorrServer: invalid JSON');
    }
  }

  async function health() {
    const version = await call('/echo');
    if (typeof version !== 'string' || !/^matrix\.\d+(?:\.\d+)*$/i.test(version.trim())) {
      throw new Error('TorrServer: expected MatriX version');
    }
    // /echo is public even when the management API requires Basic auth.
    const settings = await call('/settings', { action: 'get' });
    if (!Number.isFinite(settings?.CacheSize)) throw new Error('TorrServer: invalid settings');
    return true;
  }

  async function checkCache(hashes) {
    return Object.fromEntries(hashes.map(hash => [hash.toLowerCase(), 'unknown']));
  }

  async function resolveFiles({ magnet, hash }) {
    const link = torrentLink(magnet, hash);
    let state = await call('/torrents', { action: 'add', link, save_to_db: false });
    const id = cleanHash(typeof state?.hash === 'string' ? state.hash : hash);
    if (!HEX_HASH.test(id)) throw new Error('TorrServer: missing torrent hash');

    const deadline = Date.now() + 60000;
    for (let attempt = 0; ; attempt++) {
      if (!state || typeof state !== 'object' || Array.isArray(state)
          || (state.hash != null && String(state.hash).toLowerCase() !== id)
          || (state.file_stats != null && !Array.isArray(state.file_stats))) {
        throw new Error('TorrServer: invalid metadata');
      }
      if (state.stat === 4) throw new Error('TorrServer: torrent closed');
      if (state.file_stats?.length) break;
      if (attempt >= 40) throw new Error('TorrServer: metadata timeout');
      if (attempt) await new Promise(resolve => setTimeout(resolve, 1500));
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new Error('TorrServer: metadata timeout');
      state = await call('/torrents', { action: 'get', hash: id }, Math.min(remaining, 10000));
    }

    // MatriX assigns IDs after sorting ALL paths. Filtering must preserve those IDs.
    const items = state.file_stats.filter(f => VIDEO.test(f?.path)).map(file => {
      validateFile(file);
      const length = file.length ?? 0;
      if (!Number.isSafeInteger(length) || length < 0) throw new Error('TorrServer: invalid metadata');
      return { id: file.id, path: file.path, length };
    });
    return { hash: id, items };
  }

  async function resolvePlayback({ hash, file }) {
    validateFile(file);
    if (!HEX_HASH.test(hash)) throw new Error('TorrServer: invalid torrent hash');
    const base = serverURL(config.torrServerURL);
    const name = encodeURIComponent(file.path.split(/[\\/]/).pop());
    const streamUrl = `${base}/stream/${name}?link=${hash.toLowerCase()}&index=${file.id}&play`;
    const headers = authHeaders(config);
    return headers.Authorization ? { streamUrl, headers } : { streamUrl };
  }

  return { health, checkCache, resolveFiles, resolvePlayback };
}
