import { PotokSDK } from 'potok-sdk';
import { runtimeConfig } from '../utils/runtime.js';
import { issue } from '../utils/issues.js';
import { createBackend as torrserver } from './torrserver.js';
import { createBackend as torbox } from './torbox.js';
import { createBackend as realdebrid } from './realdebrid.js';

const factories = { torrserver, torbox, realdebrid };
const keys = {
  torrserver: ['torrServerURL', 'torrServerUsername', 'torrServerPassword'],
  torbox: ['torboxApiKey'],
  realdebrid: ['realDebridToken'],
};

const reasons = new Set(['network','auth','timeout','invalid','limit','unconfigured','pending','uncached','noVideo','permission','http','unknown']);

// Rebuild errors at the adapter boundary: never forward messages, URLs or causes.
export function safeBackendIssue(name, error) {
  const reason = reasons.has(error?.reason) ? error.reason : 'unknown';
  const status = Number.isInteger(error?.status) && error.status >= 300 && error.status <= 599 ? error.status : undefined;
  return issue(name,reason,status);
}

export async function selectedBackend(stream) {
  const name = stream?.backend ?? stream?.torrentBackend ?? await PotokSDK.storage.local.getItem('torrentBackend')
    ?? runtimeConfig().torrentBackend;
  if (typeof name !== 'string' || (name !== 'torrentgo' && !Object.hasOwn(factories, name))) throw issue('','unconfigured');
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
  return name === 'torbox' || name === 'realdebrid' ||
    (name === 'torrserver' && !!String(config.torrServerURL || '').trim());
}

// Keep credentials scoped to the chosen adapter. Never relay adapter errors
// (they may include an upstream URL, a response body or a token) to the host.
export function openBackend(name, config, maxTimeout = 90000) {
  if (!configured(name, config)) throw issue(name,'unconfigured');
  const grants = PotokSDK.runtime.context?.permissions;
  if (Array.isArray(grants) && !grants.includes('http-direct')) throw issue(name,'permission');
  const request = async ({ url, method, headers, body, timeout, timeoutMs }) => {
    const tv = PotokSDK.platform?.current === 'androidTv';
    if (!/^https?:\/\//i.test(url) || (tv && !url.startsWith('https://'))) throw issue(name,'invalid');
    // Older Web hosts ignore unknown request fields. The scheme makes them
    // reject the request before their automatic Gateway proxy can run.
    const response = await PotokSDK.http.request({
      url: tv ? url : `potok-direct:${url}`, method, headers, body, directOnly: true,
      timeoutMs: Math.min(timeout || timeoutMs || maxTimeout, maxTimeout),
    });
    return { status: response?.status, data: response?.data };
  };
  return factories[name]({ request, config });
}

export async function withBackend(name, action) {
  try {
    const config = await backendConfig(name);
    return await action(openBackend(name, config), config);
  } catch (error) {
    throw safeBackendIssue(name,error);
  }
}
