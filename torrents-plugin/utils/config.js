import { PotokSDK } from 'potok-sdk';
import { runtimeConfig } from './runtime.js';

// Single source of truth for the TorrentGo base URL. Was copy-pasted verbatim in getEpisodes,
// getPlaybackInfo and status.js; deduped here. Prefers an explicitly-configured non-default
// torrentGoURL, then the host's playerServerURL. A value changed in this runtime is read from
// Core storage first so the settings UI takes effect without restarting the plugin.
export async function resolveTorrUrl() {
  const config = runtimeConfig();
  const stored = (await PotokSDK.storage.local.getItem("torrentGoURL") || "").trim();
  const cleanTorrentGo = (config.torrentGoURL || "").trim().replace(/\/$/, "");
  const configured = cleanTorrentGo && cleanTorrentGo !== "https://torrent.potok.rip"
    ? cleanTorrentGo : config.playerServerURL || cleanTorrentGo;
  const base = (stored || configured).trim().replace(/\/+$/, "");
  return !base || /^https?:\/\//i.test(base) ? base : `http://${base}`;
}

// The SearchEngine base URL (search AND overrides live there now). Runtime storage wins over
// the initial config snapshot so a settings change applies immediately.
// Returns "" when unset (callers decide: search throws, overrides skip gracefully). `http://` prefixed, trailing
// slash stripped — matches the shape the search() call was building inline.
export async function resolveSearchEngineUrl() {
  let base = (await PotokSDK.storage.local.getItem("searchEngineURL") || "").trim();
  if (!base) base = (runtimeConfig().searchEngineURL || "").trim();
  if (!base) return "";
  if (!/^https?:\/\//i.test(base)) base = `http://${base}`;
  return base.replace(/\/+$/, "");
}

// Reads the canonical setting and migrates the short-lived legacy spelling used by older builds.
export async function resolveStoredJacredUrl() {
  const canonical = (await PotokSDK.storage.local.getItem("jacredURL") || "").trim();
  if (canonical) return canonical;

  const legacy = (await PotokSDK.storage.local.getItem("jacredUrl") || "").trim();
  if (!legacy) return "";

  try {
    if (typeof PotokSDK.storage.local.setItem === "function") {
      await PotokSDK.storage.local.setItem("jacredURL", legacy);
    }
    if (typeof PotokSDK.storage.local.removeItem === "function") {
      await PotokSDK.storage.local.removeItem("jacredUrl");
    }
  } catch {
    // Migration is best-effort; the legacy value still keeps this search usable.
  }
  return legacy;
}

// JacRed API base URL. Runtime storage wins over the initial config snapshot. Trailing slash stripped.
export async function resolveJacredUrl() {
  let base = await resolveStoredJacredUrl();
  if (!base) base = (runtimeConfig().jacredURL || "").trim();
  if (!base) return "";
  if (!/^https?:\/\//i.test(base)) base = `http://${base}`;
  return base.replace(/\/+$/, "");
}

// An explicit empty value revokes a key still present in the host's initial snapshot.
export async function resolveJacredApiKey() {
  const stored = await PotokSDK.storage.local.getItem("jacredApiKey");
  return (stored ?? runtimeConfig().jacredApiKey ?? "").trim();
}

// Search source stored by the settings UI wins over the initial manifest config snapshot.
export async function resolveSearchSource() {
  const stored = await PotokSDK.storage.local.getItem("searchSource");
  const config = runtimeConfig();
  for (const value of [stored, config.searchSource]) {
    const source = typeof value === 'string' && value.trim().toLowerCase();
    if (source === 'potok' || source === 'jacred') return source;
  }
  // Pre-selector hosts supplied only the SearchEngine address.
  if (stored == null && config.searchSource == null && config.searchEngineURL && !config.jacredURL) return 'potok';
  return 'jacred';
}

// Resolve the search URL based on the selected source.
// Returns the base URL (without trailing slash) for the active search backend.
export async function resolveSearchUrl() {
  const source = await resolveSearchSource();
  return (source === "jacred")
    ? await resolveJacredUrl()
    : await resolveSearchEngineUrl();
}
