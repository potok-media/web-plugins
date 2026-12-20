import { PotokSDK } from 'potok-sdk';
import { runtimeConfig } from '../utils/runtime.js';
import { createBackend as torrserver } from './torrserver.js';
import { createBackend as torbox } from './torbox.js';
import { createBackend as realdebrid } from './realdebrid.js';

const factories = { torrserver, torbox, realdebrid };
const keys = {
  torrserver: ['torrServerURL', 'torrServerUsername', 'torrServerPassword'],
  torbox: ['torboxApiKey'],
  realdebrid: ['realDebridToken'],
};

export function backendError(key = 'backendUnavailable') {
  return new Error(PotokSDK.i18n.t(`potok-torrents:errors.${key}`));
}

export async function selectedBackend(stream) {
  const name = stream?.backend ?? stream?.torrentBackend ?? (await PotokSDK.storage.local.getItem('torrentBackend')
    || runtimeConfig().torrentBackend || 'torrentgo');
  if (typeof name !== 'string' || (name !== 'torrentgo' && !Object.hasOwn(factories, name))) throw backendError();
  return name;
}

export async function backendConfig(name) {
  const config = {};
  for (const key of keys[name]) {
    config[key] = await PotokSDK.storage.local.getItem(key) ?? runtimeConfig()[key] ?? '';
  }
  return config;
}

export function configured(name, config) {
  return !!String(config[keys[name][0]] || '').trim();
}

// Keep credentials scoped to the chosen adapter. Never relay adapter errors
// (they may include an upstream URL, a response body or a token) to the host.
export function openBackend(name, config, maxTimeout = 90000) {
  if (!configured(name, config)) throw backendError('backendNotConfigured');
  const request = async ({ url, method, headers, body, timeout, timeoutMs }) => {
    const tv = PotokSDK.platform?.current === 'androidTv';
    if (!/^https?:\/\//i.test(url) || (tv && !url.startsWith('https://'))) throw backendError();
    // Older Web hosts ignore unknown request fields. The scheme makes them
    // reject the request before their automatic Gateway proxy can run.
    const response = await PotokSDK.http.request({
      url: tv ? url : `potok-direct:${url}`, method, headers, body, directOnly: true,
      timeoutMs: Math.min(timeout || timeoutMs || maxTimeout, maxTimeout),
    });
    if (response.status >= 300 && response.status < 400) throw backendError();
    return { status: response.status, data: response.data };
  };
  return factories[name]({ request, config });
}

export async function withBackend(name, action) {
  const config = await backendConfig(name);
  if (!configured(name, config)) throw backendError('backendNotConfigured');
  try {
    return await action(openBackend(name, config), config);
  } catch (error) {
    throw backendError(/\b(401|403)\b/.test(error?.message) ? 'backendUnauthorized' : 'backendUnavailable');
  }
}
