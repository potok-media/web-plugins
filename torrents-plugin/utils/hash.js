// Infohash helpers. Kept pure (no I/O) so search/episodes/playback/overrides all derive the hash the same way.

// BEP 9: xt can occur anywhere in the query, including after a v2 xt.
export function cleanHash(hash) {
  if (typeof hash !== 'string') return '';
  const raw = hash.trim();
  const values = /^magnet:\?/i.test(raw)
    ? new URLSearchParams(raw.slice(8)).getAll('xt').filter(x => /^urn:btih:/i.test(x))
    : [raw.split('&')[0]];
  for (const value of values) {
    const id = value.replace(/^urn:btih:/i, '').toLowerCase();
    if (/^[a-f0-9]{40}$/.test(id)) return id;
    if (!/^[a-z2-7]{32}$/.test(id)) continue;
    let hex = '', bits = 0, buffer = 0;
    for (const ch of id) {
      buffer = (buffer << 5) | 'abcdefghijklmnopqrstuvwxyz234567'.indexOf(ch);
      bits += 5;
      while (bits >= 4) {
        bits -= 4;
        hex += ((buffer >>> bits) & 15).toString(16);
      }
    }
    return hex;
  }
  return '';
}

// Recover the infohash from a TorrentGo URL (`.../api/torrents/{40-hex}/...`). getEpisodes bakes the
// authoritative hash into each episode URL, so getPlaybackInfo can recover it even if the host strips the
// custom `torrentHash` field off the episode object.
export function parseHashFromUrl(url) {
  if (!url) return "";
  const m = String(url).match(/\/api\/torrents\/([0-9a-fA-F]{40})\b/);
  return m ? m[1].toLowerCase() : "";
}

// SearchEngine can use a URL or a GUID as its id. Never use these as override keys.
export function streamHash(stream) {
  return cleanHash(stream?.hash) || cleanHash(stream?.magnet) || cleanHash(stream?.url)
    || parseHashFromUrl(stream?.url) || '';
}
