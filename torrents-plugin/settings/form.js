import { PotokSDK } from 'potok-sdk';
import { openBackend, configured } from '../backends/index.js';
import { resolveSource, saveSource, resolveTorrUrl } from '../utils/config.js';
import { runtimeConfig } from '../utils/runtime.js';
import { get } from '../utils/http.js';
import { safeAddress } from '../utils/address.js';

const storage = PotokSDK.storage.local;
export const credentials = {
  torrserver: ['torrServerUsername', 'torrServerPassword'],
  torbox: ['torboxApiKey'],
  realdebrid: ['realDebridToken'],
};
const secrets = Object.values(credentials).flat();
const addresses = ['torrServerURL', 'torrentGoURL'];

// Only screen sensitive input here. Incomplete schemes, IPv6 literals and
// ports are normal edits; echoing '' would replace the host's edit buffer.
function addressDraft(raw) {
  if (typeof raw !== 'string' || /[\\@?#\x00-\x1f\x7f]/.test(raw)) return '';
  const authority = raw.replace(/^https?:\/\//i, '').split('/')[0];
  // Don't echo a partially typed user:password even before the '@' arrives.
  if (!authority.startsWith('[') && /:\d*\D/.test(authority)) return '';
  return raw;
}

export async function loadForm() {
  const config = runtimeConfig();
  const saved = {
    torrentBackend: await storage.getItem('torrentBackend') ?? config.torrentBackend ?? '',
    torrentGoURL: await resolveTorrUrl(),
    torrServerURL: await storage.getItem('torrServerURL') ?? config.torrServerURL ?? '',
  };
  for (const key of secrets) {
    saved[key] = Boolean(await storage.getItem(key) ?? config[key]);
  }
  // Only edits live here. A missing secret means unchanged, null means removal.
  const edits = new Map();
  const bound = { torrServerURL: credentials.torrserver,
    'source-1-type':['source-1-apiKey'], 'source-1-url':['source-1-apiKey'] };
  const sourceFields = ['source-1-type','source-1-url','source-1-apiKey'];
  function rememberSource(item) {
    saved['source-1-type'] = item?.type || '';
    saved['source-1-url'] = item?.url || '';
    saved['source-1-apiKey'] = item?.apiKey || '';
  }
  rememberSource(await resolveSource());
  const value = key => edits.has(key) ? edits.get(key) : saved[key];
  const changedServer = key => edits.has(key) && bound[key].some(k => saved[k]);
  const changed = key => edits.has(key);

  function displayAddress(key) {
    const raw = value(key);
    if (changed(key)) return addressDraft(raw);
    return safeAddress(raw) ? raw : '';
  }

  function edit(key, raw) {
    if (secrets.includes(key) || key.endsWith('-apiKey')) {
      if (raw === null || raw) edits.set(key, raw);
      else edits.delete(key);
      return;
    }
    if (raw === value(key)) return;
    if (raw === saved[key]) edits.delete(key);
    else edits.set(key, raw);
    if (key === 'source-1-type') {
      // Only restore the saved endpoint when returning to its own provider.
      if (changed(key) && saved['source-1-url']) edits.set('source-1-url','');
      else edits.delete('source-1-url');
    }
    // A replacement is bound to the exact address at the time of entry.
    for (const credential of bound[key] || []) edits.delete(credential);
  }

  function effective(key) {
    if (edits.has(key)) return edits.get(key);
    if (Object.entries(bound).some(([address, keys]) => changed(address) && keys.includes(key))) return null;
    return saved[key];
  }

  function source() {
    const type = value('source-1-type');
    return type ? {type,url:value('source-1-url'),apiKey:effective('source-1-apiKey') || ''} : null;
  }

  async function removeCredential(key) {
    // Override the Web runtime's startup snapshot until the next context update.
    if (runtimeConfig()[key]) await storage.setItem(key, '');
    else await storage.removeItem(key);
  }

  async function commit() {
    if (addresses.some(key => changed(key) && value(key) !== '' && !safeAddress(value(key)))) return 'errors.invalidAddress';
    const updateSource = sourceFields.some(changed);
    const nextSource = source();
    if (updateSource && nextSource && !safeAddress(nextSource.url)) return 'errors.invalidAddress';
    // Never leave credentials from one endpoint available at another, even
    // if a storage operation fails halfway through the sequence.
    if (changed('torrServerURL')) {
      for (const key of credentials.torrserver) {
        await removeCredential(key);
        saved[key] = false;
      }
    }
    for (const key of [...addresses, ...secrets, 'torrentBackend']) {
      if (!changed(key)) continue;
      const next = value(key);
      if (next === null) await removeCredential(key);
      else await storage.setItem(key, next);
      saved[key] = secrets.includes(key) ? Boolean(next) : next;
      edits.delete(key);
    }
    if (updateSource) {
      await saveSource(nextSource);
      rememberSource(nextSource);
      for (const key of sourceFields) edits.delete(key);
    }
  }

  async function check(checkSaved) {
    const backend = value('torrentBackend');
    if (!backend) return { configured: false };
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
      config[key] = entry === true ? await storage.getItem(key) ?? runtimeConfig()[key] ?? '' : entry || '';
    }
    if (!configured(backend, config)) return { configured: false };
    return { online: await openBackend(backend, config, 20000).health() };
  }

  return {
    edit, value, displayAddress, changed, changedServer, check, commit,
    saved: key => saved[key],
    present: key => Boolean(effective(key)),
    source,
    dirty: () => edits.size > 0,
    cancel: () => edits.clear(),
  };
}
