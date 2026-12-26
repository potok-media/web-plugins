import { resolveSource, normalizeUrl, resolveTorrUrl } from '../utils/config.js';
import { safeAddress, sourceTypes } from '../utils/address.js';
import { issue, issueText, serviceName } from '../utils/issues.js';
import { mediaSearch } from '../utils/media.js';
import { backendConfig, configured, selectedBackend } from '../backends/index.js';
import { search as searchJacred } from './search-jacred.js';
import { searchIndexer, checkIndexer } from './search-indexers.js';
import { cacheLabels } from './cache.js';

function prepare(source) {
  const label = serviceName(source.type);
  const url = normalizeUrl(source.url);
  const apiKey = (source.apiKey || '').trim();
  if (!sourceTypes.includes(source.type) || !safeAddress(url)
      || (['prowlarr','jackett'].includes(source.type) && !apiKey)) {
    throw issue(label,'unconfigured');
  }
  return {type:source.type,label,url,apiKey};
}

// Use actual searches and explicit connection tests for the sidebar.
// Periodic synthetic searches would consume the user's indexer allowance.
let onStatus;
export function observeSearchStatus(callback) {
  onStatus = callback;
}

async function request(ready,query) {
  const start = Date.now();
  try {
    const result = ready.type === 'jacred'
      ? await searchJacred(ready,query || {title:'potok-connection-test'})
      : query ? await searchIndexer(ready,query) : await checkIndexer(ready);
    onStatus?.(ready,true,Date.now()-start);
    return result;
  } catch (error) {
    onStatus?.(ready,false,-1);
    throw error?.reason ? error : issue(ready.label,'unknown');
  }
}

export async function checkSource(source) {
  await request(prepare(source));
}

export async function searchSetup() {
  const saved = await resolveSource();
  const name = await selectedBackend().catch(() => '');
  const player = name && name !== 'torrentgo' ? await backendConfig(name) : null;
  const missingPlayer = !name || (name === 'torrentgo' ? !safeAddress(await resolveTorrUrl())
    : name === 'torrserver' ? !safeAddress(player.torrServerURL) : !configured(name,player));
  let source;
  if (saved) {
    try { source = prepare(saved); }
    catch (error) { if (error.reason !== 'unconfigured') throw error; }
  }
  if (!source || missingPlayer) {
    const details = {reason:'setup',missingSearch:!source,missingPlayer,player:name,source:saved?.type};
    throw Object.assign(new Error(issueText(details)),details);
  }
  return {source,name};
}

export async function search(query,onProgress,onWarning) {
  const {source,name} = await searchSetup();
  const batch = await request(source,mediaSearch(query));
  const rows = [], seen = new Set();
  for (const item of batch) {
    const key = item.hash || item.magnet || item.url;
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    rows.push({...item,backend:name});
  }
  if (rows.length && typeof onProgress === 'function') onProgress(rows.slice());
  if (!rows.length || !['torbox','realdebrid'].includes(name)) return rows;
  const labeled = await cacheLabels(name,rows,onWarning);
  if (typeof onProgress === 'function') onProgress(labeled);
  return labeled;
}
