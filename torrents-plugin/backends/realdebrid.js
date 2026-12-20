// REST 1.0: https://api.real-debrid.com/
const BASE = 'https://api.real-debrid.com/rest/1.0';
const PAGE = 500;
const VIDEO = /\.(?:mkv|mk3d|mp4|m4v|avi|mov|webm|mpg|mpeg|ts|m2ts|mts|vob|wmv|flv|ogm|ogv|divx|3gp|asf|mxf|rmvb)$/i;
const ACTIVE = ['magnet_conversion', 'waiting_files_selection', 'queued', 'downloading', 'compressing', 'uploading'];
const normalize = value => typeof value === 'string' ? value.trim().toLowerCase() : '';
const validId = id => typeof id === 'string' && /^[a-z0-9_-]+$/i.test(id);
const validLink = url => typeof url === 'string' && /^https?:\/\/[\w.-]+(?::\d+)?\/[^\s\\]+$/i.test(url);
const ready = task => task?.status === 'downloaded' && validId(task.id) &&
  Array.isArray(task.links) && task.links.some(validLink);
const error = message => new Error(`Real-Debrid: ${message}`);

function torrentFiles(task, selecting) {
  if (!Array.isArray(task.files)) throw error('invalid file list');
  const seen = new Set();
  const items = [];
  for (const f of task.files) {
    if (!Number.isSafeInteger(f?.id) || f.id < 0 || seen.has(f.id) ||
        typeof f.path !== 'string' || !Number.isSafeInteger(f.bytes) || f.bytes < 0 ||
        ![0, 1].includes(f.selected)) throw error('invalid file list');
    seen.add(f.id);
    if (selecting || f.selected) items.push({ id: f.id, path: f.path, length: f.bytes });
  }
  return items;
}

export function createBackend({ request, config }) {
  const token = typeof config?.realDebridToken === 'string' ? config.realDebridToken.trim() : '';
  const pending = new Map();
  let blockedUntil = 0;

  function failure(status, code) {
    if (status === 429 || code === 5 || code === 34) {
      blockedUntil = Date.now() + 60000;
      return error('rate limit reached; try later');
    }
    if ([18, 21, 23, 36].includes(code)) return error('account limit reached');
    if (status === 401 || code === 8) return error('check API token');
    if (status === 403) return error('access denied');
    if (code === 33) return error('torrent already active');
    return error('request failed');
  }

  async function call(path, body) {
    if (!/^[\x21-\x7e]+$/.test(token)) throw error('check API token');
    if (Date.now() < blockedUntil) throw error('rate limit reached; try later');
    const headers = { Authorization: `Bearer ${token}` };
    if (body) headers['Content-Type'] = 'application/x-www-form-urlencoded';
    let response;
    try {
      response = await request({
        url: BASE + path, method: body ? 'POST' : 'GET', headers, body,
        timeout: 15000, timeoutMs: 15000,
      });
    } catch (reason) {
      const message = String(reason?.message || reason);
      if (/too many requests|slow_down|too_many_requests/i.test(message)) throw failure(429);
      throw failure(Number(message.match(/HTTP[ _](\d{3})/)?.[1]));
    }
    const status = response?.status;
    let data = response?.data;
    if (typeof data === 'string' && data) {
      try { data = JSON.parse(data); } catch { throw failure(status); }
    }
    if (path.startsWith('/torrents/selectFiles/') && (status === 204 || status === 202)) return;
    if (status !== (path === '/torrents/addMagnet' ? 201 : 200) || data?.error || data?.error_code)
      throw failure(status, data?.error_code);
    return data;
  }

  async function health() {
    const user = await call('/user');
    if (user?.type !== 'premium' || user.premium === 0) throw error('premium account required');
    return true;
  }

  // No global availability method: https://x.com/RealDebrid/status/1859673163681960169
  async function personalTorrents(visit) {
    for (let page = 1; page <= 10; page++) {
      const rows = await call(`/torrents?page=${page}&limit=${PAGE}`);
      if (!Array.isArray(rows)) throw error('invalid torrent list');
      if (rows.some(visit) || rows.length < PAGE) return;
    }
    // An incomplete scan cannot safely authorize creation of another task.
    throw error('torrent list limit reached');
  }

  async function checkCache(hashes) {
    const missing = new Set(hashes.map(normalize));
    const result = Object.fromEntries([...missing].map(hash => [hash, 'unknown']));
    if (!missing.size) return result;
    try {
      await personalTorrents(task => {
        const hash = normalize(task?.hash);
        if (ready(task) && missing.delete(hash)) result[hash] = 'cached';
        return !missing.size;
      });
    } catch {
      // Availability is optional. Keep confirmed matches from earlier pages.
    }
    return result;
  }

  async function waitForTask(id, hash, playback) {
    if (!validId(id)) throw error('invalid torrent ID');
    for (let attempt = 0; attempt < 6; attempt++) {
      if (attempt) await new Promise(resolve => setTimeout(resolve, Math.min(2000, 500 * attempt)));
      const data = await call(`/torrents/info/${id}`);
      // The published schema wraps the single torrent in an array.
      const task = Array.isArray(data) && data.length === 1 ? data[0] : data;
      if (task?.id !== id || normalize(task.hash) !== hash) throw error('invalid torrent');
      if (task.status === 'downloaded') return task;
      if (!ACTIVE.includes(task.status)) throw error('torrent unavailable');
      if (!playback && task.status !== 'magnet_conversion' && task.files?.length) return task;
    }
    throw error('torrent not ready; try later');
  }

  async function openTorrent(hash, magnet) {
    let existing;
    const previousIds = new Set();
    await personalTorrents(task => {
      if (validId(task?.id)) previousIds.add(task.id);
      if (normalize(task?.hash) !== hash) return false;
      if (ready(task)) {
        existing = task;
        return true;
      }
      if (!existing && (ACTIVE.includes(task.status) || task.status === 'downloaded')) existing = task;
      return false;
    });
    let id = existing?.id;
    if (existing?.status === 'waiting_files_selection') throw error('pending user file selection');
    if (!existing) {
      const uri = magnet || `magnet:?xt=urn:btih:${hash}`;
      if (!/^magnet:\?/i.test(uri) || normalize(uri.match(/[?&]xt=urn:btih:([a-f0-9]{40})(?:&|$)/i)?.[1]) !== hash)
        throw error('invalid magnet');
      const count = await call('/torrents/activeCount');
      if (!Number.isInteger(count?.nb) || !Number.isInteger(count.limit) || count.nb < 0 || count.nb >= count.limit)
        throw error('active torrent limit reached');
      const added = await call('/torrents/addMagnet', `magnet=${encodeURIComponent(uri)}`);
      id = added?.id;
      if (previousIds.has(id)) throw error('existing torrent returned by add');
    }
    const task = await waitForTask(id, hash, false);
    const selecting = task.status === 'waiting_files_selection';
    if (existing && selecting) throw error('pending user file selection');
    const items = torrentFiles(task, selecting).filter(f => VIDEO.test(f.path));
    if (!items.length) throw error('no available video files');
    if (selecting) {
      const ids = items.map(f => f.id).join(',');
      await call(`/torrents/selectFiles/${id}`, `files=${encodeURIComponent(ids)}`);
    }
    return { hash, items, context: { hash, torrentId: id } };
  }

  async function resolveFiles({ hash, magnet }) {
    hash = normalize(hash);
    if (!/^[a-f0-9]{40}$/.test(hash)) throw error('invalid hash');
    if (!pending.has(hash)) pending.set(hash, openTorrent(hash, magnet).finally(() => pending.delete(hash)));
    return pending.get(hash);
  }

  async function resolvePlayback({ hash, file, context }) {
    hash = normalize(hash);
    if (!hash || context?.hash !== hash) throw error('invalid playback context');
    const task = await waitForTask(context.torrentId, hash, true);
    // Links have no file IDs. Count every selected file in API order, including sidecars.
    const selected = torrentFiles(task, false);
    const index = selected.findIndex(f => f.id === file?.id && f.path === file.path && f.length === file.length);
    if (index < 0 || !VIDEO.test(file.path) || !Array.isArray(task.links) ||
        task.links.length !== selected.length || new Set(task.links).size !== selected.length ||
        !task.links.every(validLink)) throw error('ambiguous file link');
    const data = await call('/unrestrict/link', `link=${encodeURIComponent(task.links[index])}`);
    if (!validLink(data?.download) || (data.filesize > 0 && data.filesize !== file.length) ||
        (data.filename && normalize(data.filename) !== normalize(file.path.split('/').pop())))
      throw error('invalid download link');
    return { streamUrl: data.download };
  }

  return { health, checkCache, resolveFiles, resolvePlayback };
}
