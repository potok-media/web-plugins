import { PotokSDK } from 'potok-sdk';
import { cleanHash } from '../utils/hash.js';
import { resolveJacredUrl, resolveJacredApiKey } from '../utils/config.js';
import { TorrentParser } from '../utils/parser.js';
import { get } from '../utils/http.js';

// --- JacRed API response → RawStreamPayload mapping ---------------------------
// JacRed returns: { tracker, url, title, size, sizeName, createTime, updateTime, sid, pir,
//                   magnet, name, originalname, relased, videotype, quality, voices, seasons, types }

function mapJacredItem(item) {
  // Compute hash from magnet or url
  let hash = '';
  if (item.magnet) {
    hash = cleanHash(item.magnet);
  }
  if (!hash && item.url) {
    const urlMatch = String(item.url).split(/[?#]/)[0].match(/\/(api\/torrents\/)?([0-9a-fA-F]{40})\b/);
    hash = urlMatch ? urlMatch[2].toLowerCase() : '';
  }

  const bt = TorrentParser.enrichRelease({
    title: [item.title,item.name].find(value=>typeof value === 'string' && value.trim())?.trim() || '',
    url: item.url || '',
    magnet: item.magnet || '',
    size: item.size || 0,
    sizeBytes: typeof item.size === 'number' ? item.size : (typeof item.size === 'string' ? parseInt(item.size, 10) || 0 : 0),
    sizeLabel: item.sizeName || '',
    seeds: typeof item.sid === 'number' ? item.sid : 0,
    seeders: typeof item.sid === 'number' ? item.sid : 0,
    peers: typeof item.pir === 'number' ? item.pir : 0,
    leechers: typeof item.pir === 'number' ? item.pir : 0,
    tracker: item.tracker || 'JacRed',
    provider: 'JacRed',
    kind: 'torrent',
    hash,
    publishDate: item.createTime || '',
    tags: [],
  });

  // Add extra metadata as tags
  const tagsSet = new Set(bt.tags);

  // Map videotype to resolution tag
  if (typeof item.videotype === 'string' && item.videotype) {
    tagsSet.add(item.videotype.toUpperCase());
  }

  // Map quality field
  if (item.quality) {
    bt.quality = String(item.quality);
    tagsSet.add(String(item.quality));
  }

  // Add original name
  if (item.originalname) {
    bt.originalname = item.originalname;
  }

  // Add released year
  if (item.relased) {
    bt.year = item.relased;
    bt.releaseYear = item.relased;
    tagsSet.add(String(item.relased));
  }

  // Add voices
  if (Array.isArray(item.voices) && item.voices.length > 0) {
    bt.voices = item.voices;
    for (const voice of item.voices) {
      tagsSet.add(voice);
    }
  }

  // Add types
  if (Array.isArray(item.types) && item.types.length > 0) {
    bt.types = item.types;
  }

  bt.tags = Array.from(tagsSet);
  return bt;
}

// --- JacRed search -------------------------------------------------------------
export async function search(query, onProgress) {
  const configuredUrl = await resolveJacredUrl();
  const apiKey = await resolveJacredApiKey();
  // Match the settings form's default, but never move a key to another host.
  if (!configuredUrl && apiKey) {
    throw new Error(PotokSDK.i18n.t('potok-torrents:errors.noJacredUrl'));
  }
  const jacredUrl = configuredUrl || 'https://jacred.stream';
  const queryTitle = query.title || '';
  if (!queryTitle) return [];

  // Build search URL: GET {jacredUrl}/api/v1.0/torrents?search={name}
  const encodedQuery = encodeURIComponent(queryTitle);
  const url = `${jacredUrl}/api/v1.0/torrents?search=${encodedQuery}`;

  const headers = {};
  if (apiKey) {
    // A broker denial during resolveEffect can leave the original invocation
    // pending. Reject inside the provider before handing any key to the host.
    const grants = PotokSDK.runtime.context?.permissions;
    if (!Array.isArray(grants) || !grants.includes('http-direct') || !grants.includes('http-proxy')) {
      const error = new Error('JacRed requires http-proxy and http-direct');
      error.code = 'JACRED_PERMISSION';
      throw error;
    }
    headers['x-api-key'] = apiKey;
  }

  let response;
  try {
    response = apiKey
      ? await PotokSDK.http.request({url,method:'GET',headers,directOnly:true,timeoutMs:30_000})
      : await get(url, headers, 30_000);
  } catch {
    throw new Error(PotokSDK.i18n.t('potok-torrents:errors.backendUnavailable'));
  }

  if (response.status !== 200) {
    throw new Error(PotokSDK.i18n.t('potok-torrents:errors.jacredError', { status: response.status }));
  }

  let items;
  try {
    const data = typeof response.data === 'string' ? JSON.parse(response.data) : response.data;
    items = Array.isArray(data) ? data : (data?.results || data?.items || []);
  } catch {
    throw new Error(PotokSDK.i18n.t('potok-torrents:errors.jacredParseError'));
  }

  if (!Array.isArray(items) || items.length === 0) return [];

  // Map JacRed items to RawStreamPayload format
  const mapped = items.filter(Boolean).map(mapJacredItem);

  if (typeof onProgress === 'function') {
    onProgress(mapped);
  }

  return mapped;
}
