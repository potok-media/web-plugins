import { PotokSDK } from 'potok-sdk';
import { cleanHash } from '../utils/hash.js';
import { issue, requestIssue } from '../utils/issues.js';
import { TorrentParser } from '../utils/parser.js';

async function request(source, title) {
  const { type, label } = source;
  const apiKey = source.apiKey?.trim();
  const prowlarr = type === 'prowlarr';
  if (!source.url || !['jackett','torznab','prowlarr'].includes(type)) {
    throw issue(label, 'unconfigured');
  }
  const grants = PotokSDK.runtime.context?.permissions;
  if (!Array.isArray(grants) || !grants.includes('http-direct') || !grants.includes('http-proxy')) {
    throw issue(label, 'permission');
  }

  let url = source.url;
  const headers = {};
  if (prowlarr) {
    if (apiKey) headers['X-Api-Key'] = apiKey;
    // Prowlarr reserves -2 for all torrent indexers (exclude Usenet).
    url += title ? `/api/v1/search?type=search&indexerIds=-2&query=${encodeURIComponent(title)}` : '/api/v1/system/status';
  } else {
    if (type === 'jackett') url += '/api/v2.0/indexers/all/results/torznab/api';
    url += url.includes('?') ? '&' : '?';
    url += title ? `t=search&q=${encodeURIComponent(title)}` : 't=caps';
    if (apiKey) url += `&apikey=${encodeURIComponent(apiKey)}`;
  }

  let response;
  try {
    response = await PotokSDK.http.request({ url, method:'GET', headers, directOnly:true, timeoutMs:30_000 });
  } catch (error) {
    throw requestIssue(label, error);
  }
  const status = response?.status;
  if (!Number.isInteger(status) || !status) throw issue(label, 'network');
  if (status !== 200) throw issue(label, 'http', status);
  if (!prowlarr) return readFeed(response.data, label, !title);
  try {
    return typeof response.data === 'string' ? JSON.parse(response.data) : response.data;
  } catch {
    throw issue(label, 'invalid');
  }
}

const entities = { amp:'&', lt:'<', gt:'>', quot:'"', apos:"'" };
function decode(text) {
  return text.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[\da-fA-F]+);/g, (_, key) => {
    if (key[0] !== '#') return entities[key];
    const code = Number(key.slice(1).replace(/^x/, '0x'));
    return code <= 0x10ffff ? String.fromCodePoint(code) : '\ufffd';
  });
}

function attributes(tag) {
  const values = Object.create(null);
  const pattern = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let match;
  while ((match = pattern.exec(tag))) values[match[1]] = decode(match[2] ?? match[3]);
  return values;
}

// QuickJS has no DOMParser. Consume RSS in one pass, without resolving DTDs or
// interpreting markup inside CDATA, comments or escaped descriptions.
function readFeed(xml, label, checking) {
  const invalid = () => issue(label, 'invalid');
  if (typeof xml !== 'string') throw invalid();
  const token = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<(\/?)([\w:.-]+)(?:[^<>"']|"[^"]*"|'[^']*')*>|[^<]+/gy;
  const stack = [];
  const items = [];
  let root, channel, item, text = '', offset = 0;
  while (offset < xml.length) {
    const match = token.exec(xml);
    if (!match) throw invalid();
    offset = token.lastIndex;
    const [raw, cdata, closing, name] = match;
    if (!name) {
      if (raw.startsWith('<!--') || raw.startsWith('<?')) continue;
      if (!stack.length && raw.trim()) throw invalid();
      if (item && stack.length === 4) text += cdata ?? decode(raw);
      continue;
    }
    if (closing) {
      if (stack.pop() !== name) throw invalid();
      if (item && stack.length === 3) item[name] = text.trim();
      if (item && stack.length === 2) item = null;
      continue;
    }
    if (!stack.length) {
      if (root) throw invalid();
      root = name;
      if (name === 'error') {
        const code = Number(attributes(raw).code);
        if (code === 429 || code === 910) throw issue(label, 'limit');
        if (code >= 100 && code < 200) throw issue(label, 'auth');
        throw invalid();
      }
      if (name !== (checking ? 'caps' : 'rss')) throw invalid();
    } else if (stack.length === 1 && name === 'channel') {
      channel = true;
    } else if (stack.length === 2 && stack[1] === 'channel' && name === 'item') {
      item = Object.create(null);
      items.push(item);
    } else if (item && stack.length === 3) {
      text = '';
      if (name.endsWith(':attr')) {
        const attr = attributes(raw);
        if (attr.name) item[attr.name.toLowerCase()] = attr.value;
      } else if (name === 'enclosure') {
        const attr = attributes(raw);
        item.enclosureUrl = attr.url;
        item.length = attr.length;
      }
    }
    if (!raw.endsWith('/>')) stack.push(name);
    else if (name === 'item') item = null;
  }
  if (!root || stack.length || (!checking && !channel)) throw invalid();
  return items;
}

function count(value) {
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
}

// Pass only bare BTIH values to cleanHash: its magnet branch needs URLSearchParams.
function infoHash(item) {
  for (const raw of [item.infoHash, item.infohash]) {
    if (typeof raw !== 'string' || !/^(?:urn:btih:)?[a-z0-9]+$/i.test(raw.trim())) continue;
    const hash = cleanHash(raw);
    if (hash) return hash;
  }
  for (const uri of [item.magnetUrl,item.magneturl,item.link,item.enclosureUrl,item.downloadUrl,item.guid]) {
    if (typeof uri !== 'string' || !/^magnet:\?/i.test(uri)) continue;
    for (const param of uri.slice(8).split('&')) {
      if (!/^xt=/i.test(param)) continue;
      let xt;
      try { xt = decodeURIComponent(param.slice(3)); } catch { continue; }
      if (!/^urn:btih:[a-z0-9]+$/i.test(xt)) continue;
      const hash = cleanHash(xt);
      if (hash) return hash;
    }
  }
  return '';
}

function metadata(value) {
  return typeof value === 'string' && !/(?:https?:\/\/|magnet:\?|(?:api[_-]?key|passkey)=)/i.test(value)
    ? value.trim() : '';
}

function release(item, label) {
  const title = metadata(item?.title);
  if (!title) return null;
  const hash = infoHash(item);
  if (!hash) return null;
  const size = count(item.size ?? item.length);
  const seeds = count(item.seeders);
  const leechers = count(item.leechers ?? (count(item.peers) - seeds));
  const tracker = item.indexer || item.jackettindexer || item.prowlarrindexer;
  const date = item.publishDate || item.pubDate;
  // Never forward download URLs, tracker passkeys or arbitrary magnet parameters.
  return TorrentParser.enrichRelease({
    title, kind:'torrent', provider:label, tags:[],
    tracker:metadata(tracker) || label, publishDate:metadata(date),
    size, sizeBytes:size, sizeLabel:'', seeds, seeders:seeds, peers:leechers, leechers,
    url:'', hash, magnet:`magnet:?xt=urn:btih:${hash}`,
  });
}

export async function searchIndexer(source, query) {
  const title = query?.title?.trim();
  if (!title) return [];
  const items = await request(source, title);
  if (!Array.isArray(items)) throw issue(source.label, 'invalid');
  const rows = items.map(item => release(item, source.label)).filter(Boolean);
  if (items.length && !rows.length) throw issue(source.label, 'unsupported');
  return rows;
}

export async function checkIndexer(source) {
  const data = await request(source);
  if (source.type === 'prowlarr' && (typeof data?.version !== 'string' || !data.version)) {
    throw issue(source.label, 'invalid');
  }
  return true;
}
