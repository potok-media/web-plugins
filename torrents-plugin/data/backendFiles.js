import { backendError, withBackend } from '../backends/index.js';
import { cleanHash, streamHash } from '../utils/hash.js';

// Provider context is valid only in this runtime and for the same account.
// Neither context nor a resolved download URL belongs in an episode descriptor.
const releases = new Map();
const video = /\.(?:mkv|mk3d|mp4|m4v|avi|mov|webm|mpg|mpeg|ts|m2ts|mts|vob|wmv|flv|ogm|ogv|divx|3gp|asf|mxf|rmvb)$/i;

function fileId(name, file) {
  const id = String(file.id);
  if (file.id == null || !/^[\w.-]{1,108}$/.test(id)) throw backendError();
  return `${name}.${id}`;
}

function sameAccount(previous, config) {
  return previous && Object.keys(config).every(k => previous.config[k] === config[k]);
}

async function loadFiles(backend, name, config, stream, hash) {
  const key = `${name}:${hash}`;
  const previous = releases.get(key);
  if (sameAccount(previous, config) && previous.expires > Date.now()) {
    return previous.promise;
  }
  const magnet = name === 'torrserver' && cleanHash(stream.magnet) === hash
    ? stream.magnet : `magnet:?xt=urn:btih:${hash}`;
  const promise = backend.resolveFiles({ magnet, hash, title: stream.title || '' }).then(result => {
    if (cleanHash(result.hash) !== hash || !Array.isArray(result.items)) throw backendError();
    const byId = new Map();
    for (const file of result.items) {
      if (!video.test(file?.path)) continue;
      const id = fileId(name, file);
      if (byId.has(id)) throw backendError();
      byId.set(id, file);
    }
    return { byId, context: result.context };
  });
  releases.delete(key);
  releases.set(key, { promise, config, expires: Date.now() + 10 * 60_000 });
  if (releases.size > 8) releases.delete(releases.keys().next().value);
  try {
    return await promise;
  } catch (error) {
    if (releases.get(key)?.promise === promise) releases.delete(key);
    throw error;
  }
}

export async function inspectFiles(name, stream) {
  const hash = streamHash(stream);
  const magnetHash = cleanHash(stream.magnet);
  if (!hash || (magnetHash && magnetHash !== hash)) throw backendError();
  return withBackend(name, async (backend, config) => {
    const { byId } = await loadFiles(backend, name, config, stream, hash);
    const items = Array.from(byId, ([id, file]) => ({
      id, path: file.path, title: file.path.split(/[\\/]/).pop(), sizeBytes: file.length,
    }));
    return { hash, items };
  });
}

export async function resolveFile(name, stream, id) {
  const hash = streamHash(stream);
  if (!hash || typeof id !== 'string' || !id.startsWith(`${name}.`)
      || !/^[\w.-]{1,108}$/.test(id.slice(name.length + 1))) throw backendError();
  return withBackend(name, async (backend, config) => {
    // Only getEpisodes may start or inspect a task. A stale playlist must not
    // re-add a torrent after a logout, host restart or account switch.
    const release = releases.get(`${name}:${hash}`);
    if (!sameAccount(release, config)) throw backendError();
    const { byId, context } = await release.promise;
    const file = byId.get(String(id));
    if (!file) throw backendError();
    const { streamUrl, streamType, headers, subtitles } = await backend.resolvePlayback({ hash, file, context });
    if (!/^https?:\/\/[^/@\s\\?#]+(?:[/?]|$)/i.test(streamUrl)) throw backendError();
    if (name === 'torrserver') {
      let base = config.torrServerURL.trim().replace(/\/+$/, '');
      if (!base.includes('://')) base = `http://${base}`;
      if (!streamUrl.startsWith(`${base}/`)) throw backendError();
    } else if (!/^https:\/\//i.test(streamUrl)) throw backendError();
    return {
      streamUrl, streamType: streamType || (/\.(mkv|mk3d)$/i.test(file.path) ? 'mkv' : undefined),
      ...(headers && name === 'torrserver' && { headers }), ...(subtitles && { subtitles }),
    };
  });
}
