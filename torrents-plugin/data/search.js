import { resolveSources, normalizeUrl, resolveTorrUrl } from '../utils/config.js';
import { safeAddress, sourceTypes } from '../utils/address.js';
import { issue, issueText, serviceName } from '../utils/issues.js';
import { mediaSearch } from '../utils/media.js';
import { backendConfig, configured, selectedBackend } from '../backends/index.js';
import { search as searchJacred } from './search-jacred.js';
import { searchIndexer, checkIndexer } from './search-indexers.js';
import { cacheLabels } from './cache.js';

function prepare(source, label = serviceName(source.type)) {
  const url = normalizeUrl(source.url);
  const apiKey = (source.apiKey || '').trim();
  if (!sourceTypes.includes(source.type) || !safeAddress(url)
      || (['prowlarr','jackett'].includes(source.type) && !apiKey)) {
    throw issue(label,'unconfigured');
  }
  return {type:source.type,label,url,apiKey};
}

export async function activeSources() {
  const saved = await resolveSources();
  const counts = {};
  return saved.flatMap(source => {
    if (!sourceTypes.includes(source?.type)) return [];
    const type = source.type;
    counts[type] = (counts[type] || 0) + 1;
    const suffix = saved.filter(item => item?.type === type).length > 1 ? ` #${counts[type]}` : '';
    return source.enabled === false ? [] : [{...source,label:serviceName(type)+suffix}];
  });
}

// Use actual searches and explicit connection tests for the sidebar.
// Periodic synthetic searches would consume the user's indexer allowance.
let onStatus;
export function observeSearchStatus(callback) {
  onStatus = callback;
}

async function request(source,query) {
  const start = Date.now();
  try {
    const ready = prepare(source,source.label);
    const result = ready.type === 'jacred'
      ? await searchJacred(ready,query || {title:'potok-connection-test'})
      : query ? await searchIndexer(ready,query) : await checkIndexer(ready);
    onStatus?.(ready,true,Date.now()-start);
    return result;
  } catch (error) {
    onStatus?.(source,false,-1);
    throw error?.reason ? error : issue(source.label,'unknown');
  }
}

export async function checkSource(source) {
  await request(prepare(source));
}

export async function searchSetup() {
  const sources = await activeSources();
  const name = await selectedBackend().catch(() => '');
  const player = name && name !== 'torrentgo' ? await backendConfig(name) : null;
  const missingPlayer = !name || (name === 'torrentgo' ? !safeAddress(await resolveTorrUrl())
    : name === 'torrserver' ? !safeAddress(player.torrServerURL) : !configured(name,player));
  const missingSearch = !sources.some(source => {
    try { prepare(source,source.label); return true; }
    catch { return false; }
  });
  if (missingSearch || missingPlayer) {
    const details = {reason:'setup',missingSearch,missingPlayer,player:name,sources:sources.map(s=>s.label)};
    throw Object.assign(new Error(issueText(details)),details);
  }
  return {sources,name};
}

export async function search(query,onProgress,onWarning) {
  const {sources,name} = await searchSetup();
  const context = mediaSearch(query);
  const rows = [], failures = [], seen = new Set();
  await Promise.all(sources.map(async source => {
    let batch;
    try {
      batch = await request(source,context);
    } catch (error) {
      failures.push(error);
      return;
    }
    const before = rows.length;
    for (const item of batch) {
      const key = item.hash || item.magnet || item.url;
      if (key && seen.has(key)) continue;
      if (key) seen.add(key);
      rows.push({...item,backend:name});
    }
    if (rows.length !== before && typeof onProgress === 'function') onProgress(rows.slice());
  }));
  if (failures.length && !rows.length) {
    if (failures.length === 1) throw failures[0];
    throw Object.assign(new Error(issueText({failures})),{failures});
  }
  if (typeof onWarning === 'function') failures.forEach(error => onWarning(error));
  if (!rows.length || !['torbox','realdebrid'].includes(name)) return rows;
  const labeled = await cacheLabels(name,rows,onWarning);
  if (typeof onProgress === 'function') onProgress(labeled);
  return labeled;
}
