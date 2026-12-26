import { PotokSDK } from 'potok-sdk';
import { runtimeConfig } from './runtime.js';
import { sourceTypes } from './address.js';

export function normalizeUrl(value) {
  const base = (value || '').trim().replace(/\/+$/, '');
  return !base || /^https?:\/\//i.test(base) ? base : `http://${base}`;
}

export async function resolveTorrUrl() {
  const stored = await PotokSDK.storage.local.getItem('torrentGoURL');
  return normalizeUrl(stored ?? runtimeConfig().torrentGoURL);
}

// Legacy episode bindings only. Never used as a search provider.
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

const sourceKey = 'torrentSearchSource';
export async function resolveSource() {
  const storage = PotokSDK.storage.local;
  const raw = await storage.getItem(sourceKey) ?? await storage.getItem('torrentSearchSources');
  if (raw != null) {
    const saved = typeof raw === 'string' ? JSON.parse(raw) : raw;
    // Older versions saved a list. Never query more than one server.
    const source = Array.isArray(saved)
      ? saved.find(item => item?.enabled !== false && sourceTypes.includes(item?.type)) : saved;
    if (!sourceTypes.includes(source?.type)) return null;
    return {type:source.type,url:source.url || '',apiKey:source.apiKey || ''};
  }
  const selected = await storage.getItem('searchSource') ?? runtimeConfig().searchSource;
  if (selected === 'potok') return null;
  const url = await resolveJacredUrl();
  return url ? {type:'jacred',url,apiKey:await resolveJacredApiKey()} : null;
}

export async function saveSource(source) {
  const storage = PotokSDK.storage.local;
  // Explicit null prevents an old host snapshot from restoring a cleared source.
  await storage.setItem(sourceKey,JSON.stringify(source));
  for (const key of ['torrentSearchSources','jacredApiKey','jacredURL','jacredUrl','searchSource']) {
    if (await storage.getItem(key) != null) await storage.removeItem(key);
  }
}
