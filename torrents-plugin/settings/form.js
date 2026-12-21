import { PotokSDK } from 'potok-sdk';
import { openBackend, configured } from '../backends/index.js';
import { resolveJacredApiKey, resolveSearchSource, resolveStoredJacredUrl, resolveTorrUrl } from '../utils/config.js';
import { runtimeConfig } from '../utils/runtime.js';
import { get } from '../utils/http.js';

const storage = PotokSDK.storage.local;
export const credentials = {
  torrserver: ['torrServerUsername', 'torrServerPassword'],
  torbox: ['torboxApiKey'],
  realdebrid: ['realDebridToken'],
  jacred: ['jacredApiKey'],
};
const bound = { torrServerURL: credentials.torrserver, jacredURL: credentials.jacred };
const secrets = Object.values(credentials).flat();
const addresses = ['torrServerURL', 'torrentGoURL', 'jacredURL'];

// Only screen sensitive input here. Incomplete schemes, IPv6 literals and
// ports are normal edits; echoing '' would replace the host's edit buffer.
function addressDraft(raw) {
  if (typeof raw !== 'string' || /[\\@?#\x00-\x1f\x7f]/.test(raw)) return '';
  const authority = raw.replace(/^https?:\/\//i, '').split('/')[0];
  // Don't echo a partially typed user:password even before the '@' arrives.
  if (!authority.startsWith('[') && /:\d*\D/.test(authority)) return '';
  return raw;
}

// QuickJS has no browser URL constructor. Validate only complete endpoints.
function validIPv4(host) {
  const bytes = host.split('.');
  return bytes.length === 4 && bytes.every(n => /^(?:0|[1-9]\d{0,2})$/.test(n) && Number(n) <= 255);
}

function validIPv6(host) {
  let literal = host.slice(1,-1);
  if (literal.includes('.')) {
    const tail = literal.lastIndexOf(':') + 1;
    if (!tail || !validIPv4(literal.slice(tail))) return false;
    literal = literal.slice(0,tail) + '0:0';
  }
  const halves = literal.split('::');
  const groups = halves.flatMap(half => half ? half.split(':') : []);
  return groups.every(group => /^[a-f\d]{1,4}$/i.test(group)) &&
    (halves.length === 1 ? groups.length === 8 : halves.length === 2 && groups.length < 8);
}

export function safeAddress(value) {
  if (typeof value !== 'string') return false;
  const match = /^(?:https?:\/\/)?([\w.-]+|\[[0-9a-f:.]+\])(?::(\d{1,5}))?(?:\/[^\s\\@?#\x00-\x1f\x7f]*)?$/i.exec(value);
  if (!match) return false;
  const [,host,port] = match;
  if (port && (Number(port) < 1 || Number(port) > 65535)) return false;
  if (host.startsWith('[')) return validIPv6(host);
  if (/^[\d.]+$/.test(host)) return validIPv4(host);
  return host.replace(/\.$/, '').split('.').every(label => /^[\w-]{1,63}$/.test(label) && !label.startsWith('-') && !label.endsWith('-'));
}

export async function loadForm() {
  const config = runtimeConfig();
  const saved = {
    searchSource: await resolveSearchSource(),
    torrentBackend: await storage.getItem('torrentBackend') || config.torrentBackend || 'torrentgo',
    jacredURL: await resolveStoredJacredUrl() || config.jacredURL || 'https://jacred.stream',
    torrentGoURL: await resolveTorrUrl(),
    torrServerURL: await storage.getItem('torrServerURL') || '',
  };
  for (const key of secrets) {
    saved[key] = Boolean(key === 'jacredApiKey' ? await resolveJacredApiKey() : await storage.getItem(key));
  }
  // Only edits live here. A missing secret means unchanged, null means removal.
  const edits = new Map();
  const value = key => edits.has(key) ? edits.get(key) : saved[key];
  const changedServer = key => edits.has(key) && bound[key].some(k => saved[k]);
  const changed = key => edits.has(key);

  function displayAddress(key) {
    const raw = value(key);
    if (changed(key)) return addressDraft(raw);
    return safeAddress(raw) ? raw : '';
  }

  function edit(key, raw) {
    if (secrets.includes(key)) {
      if (raw === null || raw) edits.set(key, raw);
      else edits.delete(key);
      return;
    }
    if (raw === saved[key]) edits.delete(key);
    else edits.set(key, raw);
    // A replacement is bound to the exact address at the time of entry.
    for (const credential of bound[key] || []) edits.delete(credential);
  }

  function effective(key) {
    if (edits.has(key)) return edits.get(key);
    if (Object.entries(bound).some(([address, keys]) => changed(address) && keys.includes(key))) return null;
    return saved[key];
  }

  async function removeCredential(key) {
    // Override the Web runtime's startup snapshot until the next context update.
    if (runtimeConfig()[key]) await storage.setItem(key, '');
    else await storage.removeItem(key);
  }

  async function commit() {
    if (addresses.some(key => changed(key) && !safeAddress(value(key)))) return 'errors.invalidAddress';
    // Never leave credentials from one endpoint available at another, even
    // if a storage operation fails halfway through the sequence.
    for (const [address, keys] of Object.entries(bound)) {
      if (changed(address)) for (const key of keys) {
        await removeCredential(key);
        saved[key] = false;
      }
    }
    for (const key of [...addresses, ...secrets, 'searchSource', 'torrentBackend']) {
      if (!changed(key)) continue;
      const next = value(key);
      if (next === null) await removeCredential(key);
      else await storage.setItem(key, next);
      saved[key] = secrets.includes(key) ? Boolean(next) : next;
      edits.delete(key);
    }
  }

  async function check(checkSaved) {
    const backend = value('torrentBackend');
    const address = backend === 'torrentgo' ? 'torrentGoURL' : 'torrServerURL';
    const keys = credentials[backend] || [];
    if (backend === 'torrentgo' || backend === 'torrserver') {
      if (!value(address) || !safeAddress(value(address))) return { configured: false };
    }
    if (!changed('torrentBackend') && !changed(address) && !keys.some(changed)) return checkSaved();
    if (backend === 'torrentgo') {
      const url = value(address).replace(/\/+$/, '');
      const base = /^https?:\/\//i.test(url) ? url : `http://${url}`;
      const { status } = await get(`${base}/health`, undefined, 20000);
      return { online: status >= 200 && status < 300, status };
    }
    const config = {};
    if (backend === 'torrserver') config.torrServerURL = value(address);
    for (const key of keys) {
      const entry = effective(key);
      config[key] = entry === true ? await storage.getItem(key) : entry || '';
    }
    if (!configured(backend, config)) return { configured: false };
    return { online: await openBackend(backend, config, 20000).health() };
  }

  return {
    edit, value, displayAddress, changed, changedServer, check, commit,
    saved: key => saved[key],
    present: key => Boolean(effective(key)),
    dirty: () => edits.size > 0,
    cancel: () => edits.clear(),
  };
}
