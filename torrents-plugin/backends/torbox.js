// TorBox v1: https://api.torbox.app/openapi.json
import { issue, requestIssue, responseIssue } from '../utils/issues.js';
const BASE = 'https://api.torbox.app/v1/api';
const HASH = /^[a-f0-9]{40}$/;
const TIMEOUT = 15000;
const PAGE = 500;
const BATCH = 100;
const error = (reason,status) => issue('torbox',reason,status);
const normalize = value => typeof value === 'string' ? value.trim().toLowerCase() : '';
const validId = id => Number.isSafeInteger(id) && id > 0;

// Android rejects with HTTP_<status>; WebEffectHost can reject with only API detail.
// Never propagate the original message, request URL, response body or cause.
function failure(path, status, code, message = '', fallback) {
  if (status === 429 || code === 'RATE_LIMIT_EXCEEDED' || /limit|cooldown|^\d+ per \d+ (minute|hour)/i.test(message))
    return error('limit',status);
  if (status === 401 || code === 'BAD_TOKEN' || /invalid.*token|token is invalid|valid API token/i.test(message))
    return error('auth',status);
  if (code === 'DOWNLOAD_NOT_CACHED' || /not found in cache/i.test(message) ||
      (status === 404 && path === '/torrents/createtorrent')) return error('uncached',status);
  return fallback || responseIssue('torbox',status);
}

function filesFor(task, hash, id) {
  if (!validId(id) || task?.id !== id || normalize(task.hash) !== hash) throw error('invalid');
  if (task.download_present !== true || task.download_finished !== true) throw error('pending');
  if (!Array.isArray(task.files)) throw error('invalid');
  const seen = new Set();
  const items = task.files.filter(file => !file?.infected && !file?.zipped).map(file => {
    if (!Number.isSafeInteger(file?.id) || file.id < 0 || seen.has(file.id) ||
        typeof file.name !== 'string' || !file.name.trim() || !Number.isSafeInteger(file.size) || file.size < 0)
      throw error('invalid');
    seen.add(file.id);
    return { id: file.id, path: file.name, length: file.size };
  });
  if (!items.length) throw error('noVideo');
  return { hash, items, context: { hash, torrentId: id, files: items.map(item => ({ ...item })) } };
}

export function createBackend({ request, config }) {
  const key = typeof config?.torboxApiKey === 'string' ? config.torboxApiKey.trim() : '';
  const pending = new Map();

  async function call(path, form) {
    if (key && !/^[\x21-\x7e]+$/.test(key)) throw error('auth');
    // requestdl requires a query token. The host transport must redact request URLs.
    const download = path.startsWith('/torrents/requestdl?');
    const headers = download || !key ? {} : { Authorization: `Bearer ${key}` };
    if (form) headers['Content-Type'] = `multipart/form-data; boundary=${form.boundary}`;
    let response;
    try {
      response = await request({
        url: BASE + path + (download && key ? `&token=${encodeURIComponent(key)}` : ''),
        method: form ? 'POST' : 'GET', headers, body: form?.body,
        timeout: TIMEOUT, timeoutMs: TIMEOUT,
      });
    } catch (reason) {
      const message = String(reason?.message || reason);
      const fallback = requestIssue('torbox',reason);
      throw failure(path, fallback.status, null, message, fallback);
    }
    let payload = response?.data;
    if (typeof payload === 'string') {
      try { payload = JSON.parse(payload); } catch { payload = null; }
    }
    if (response?.status !== 200 || payload?.success !== true)
      throw failure(path, Number.isInteger(response?.status) ? response.status : undefined, payload?.error);
    return payload.data;
  }

  async function health() {
    const user = await call('/user/me');
    if (!Number.isSafeInteger(user?.id)) throw error('invalid');
    return true;
  }

  async function checkCache(hashes,onWarning) {
    const result = Object.fromEntries(hashes.map(value => [normalize(value), 'unknown']));
    const unique = Object.keys(result).filter(hash => HASH.test(hash));
    for (let i = 0; i < unique.length; i += BATCH) {
      const batch = unique.slice(i, i + BATCH);
      let data;
      try {
        data = await call(`/torrents/checkcached?format=list&list_files=false&hash=${batch.join(',')}`);
        if (!Array.isArray(data) || data.some(entry => !batch.includes(normalize(entry?.hash)))) throw error('invalid');
      } catch (failure) {
        onWarning?.(failure);
        break; // Preserve successful batches and avoid further requests on quota/auth failure.
      }
      const hits = new Set(data.map(entry => normalize(entry.hash)));
      for (const hash of batch) result[hash] = hits.has(hash) ? 'cached' : 'uncached';
    }
    return result;
  }

  async function loadFiles(hash) {
    // mylist has no hash filter. Fail closed if we can't establish absence.
    let id;
    for (let offset = 0; ; offset += PAGE) {
      if (offset >= 10000) throw error('limit');
      const page = await call(`/torrents/mylist?files=false&bypass_cache=true&limit=${PAGE}&offset=${offset}`);
      if (!Array.isArray(page) || page.some(item => !validId(item?.id) || !normalize(item.hash)))
        throw error('invalid');
      const match = page.find(item => normalize(item.hash) === hash);
      if (match) {
        id = match.id;
        break;
      }
      if (page.length < PAGE) break;
    }
    if (!id) {
      // Rebuild a minimal magnet from the authoritative BTIH. No trackers, passkeys
      // or untrusted multipart fields are needed for a cached-only add.
      const boundary = `PotokTorBox${hash}`;
      const fields = { magnet: `magnet:?xt=urn:btih:${hash}`, add_only_if_cached: true, allow_zip: false, details: true };
      const body = Object.entries(fields).map(([name, value]) =>
        `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`
      ).join('') + `--${boundary}--\r\n`;
      const added = await call('/torrents/createtorrent', { boundary, body });
      if (normalize(added?.hash) !== hash || !validId(added.torrent_id)) throw error('invalid');
      id = added.torrent_id;
      if (added.details) return filesFor(added.details, hash, id);
    }
    return filesFor(await call(`/torrents/myitem?id=${id}&bypass_cache=true&files=true`), hash, id);
  }

  async function resolveFiles({ hash, magnet }) {
    const fromMagnet = /^magnet:\?/i.test(magnet) && /[?&]xt=urn:btih:([a-f0-9]{40})(?:&|$)/i.exec(magnet);
    const target = normalize(hash || fromMagnet?.[1]);
    if (!HASH.test(target) || (fromMagnet && normalize(fromMagnet[1]) !== target)) throw error('invalid');
    if (pending.has(target)) return pending.get(target);
    const operation = loadFiles(target);
    pending.set(target, operation);
    try { return await operation; } finally { pending.delete(target); }
  }

  async function resolvePlayback({ hash, file, context }) {
    if (!validId(context?.torrentId) || !HASH.test(context.hash) || normalize(hash) !== context.hash ||
        !Array.isArray(context.files) || !context.files.some(item =>
          item.id === file?.id && item.path === file.path && item.length === file.length) ||
        !Number.isSafeInteger(file.id) || file.id < 0) throw error('invalid');
    const streamUrl = await call(`/torrents/requestdl?torrent_id=${context.torrentId}&file_id=${file.id}&redirect=false`);
    if (typeof streamUrl !== 'string' || !/^https:\/\/[a-z0-9.-]+\/[^\s\\]+$/i.test(streamUrl) ||
        /^https:\/\/api\.torbox\.app\//i.test(streamUrl) || (key && (streamUrl.includes(key) || streamUrl.includes(encodeURIComponent(key)))))
      throw error('invalid');
    return { streamUrl };
  }

  return { health, checkCache, resolveFiles, resolvePlayback };
}
