import { PotokSDK } from 'potok-sdk';
import { runtimeConfig } from './runtime.js';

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

const sourcesKey = 'torrentSearchSources';
export async function resolveSources() {
  const storage = PotokSDK.storage.local;
  const raw = await storage.getItem(sourcesKey);
  if (raw != null) {
    const sources = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!Array.isArray(sources)) throw new Error('Invalid source settings');
    return sources;
  }
  const selected = await storage.getItem('searchSource') ?? runtimeConfig().searchSource;
  if (selected === 'potok') return [];
  const url = await resolveJacredUrl();
  if (!url) return [];
  return [{type:'jacred',url,apiKey:await resolveJacredApiKey(),enabled:true}];
}

export async function saveSources(sources) {
  const storage = PotokSDK.storage.local;
  // Store endpoint and key together, including an explicit empty list.
  await storage.setItem(sourcesKey,JSON.stringify(sources.map(({type,url,apiKey,enabled}) =>
    ({type,url,apiKey:apiKey || '',enabled:enabled !== false}))));
  for (const key of ['jacredApiKey','jacredURL','jacredUrl','searchSource']) {
    if (await storage.getItem(key) != null) await storage.removeItem(key);
  }
}
