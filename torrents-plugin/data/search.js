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
  if (!sourceTypes.includes(source.type) || !safeAddress(url)) {
    throw issue(label,'unconfigured');
  }
  return {type:source.type,label,url,apiKey};
}

async function request(ready,query) {
  try {
    return ready.type === 'jacred'
      ? await searchJacred(ready,query || {title:'potok-connection-test'})
      : query ? await searchIndexer(ready,query) : await checkIndexer(ready);
  } catch (error) {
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

function searchTitles(query) {
  const manual = query.manualTitle?.trim();
  if (manual) return [manual];
  const {title,englishTitle,romajiTitle,originalTitle} = mediaSearch(query);
  // searchAliases also contains other parts of the series.
  const titles = new Map();
  for (const value of [title,englishTitle,romajiTitle,originalTitle]) {
    if (typeof value !== 'string') continue;
    const name = value.trim().replace(/\s+/g,' ');
    const key = name.toLowerCase();
    if (name && !titles.has(key)) titles.set(key,name);
    if (titles.size === 3) break;
  }
  return [...titles.values()];
}

export async function search(query,onProgress,onWarning) {
  const {source,name} = await searchSetup();
  const titles = searchTitles(query);
  const rows = [], seen = new Set(), errors = [];
  await Promise.all(titles.map(async title => {
    let batch;
    try { batch = await request(source,{title}); }
    catch (error) { errors.push(error); return; }
    const before = rows.length;
    for (const item of batch) {
      const key = item.hash || item.magnet || item.url;
      if (key && seen.has(key)) continue;
      if (key) seen.add(key);
      rows.push({...item,backend:name});
    }
    if (rows.length > before && typeof onProgress === 'function') onProgress(rows.slice());
  }));
  if (errors.length && errors.length === titles.length) throw errors[0];
  if (errors.length && typeof onWarning === 'function') onWarning(errors[0]);
  if (!rows.length || !['torbox','realdebrid'].includes(name)) return rows;
  const labeled = await cacheLabels(name,rows,onWarning);
  if (typeof onProgress === 'function') onProgress(labeled);
  return labeled;
}
