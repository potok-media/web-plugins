import { PotokSDK } from 'potok-sdk';
import { backendConfig, openBackend, safeBackendIssue } from '../backends/index.js';
import { issue } from '../utils/issues.js';

const budgetMs = 4500;

export async function cacheLabels(name, rows, onWarning) {
  const hashes = [...new Set(rows.map(row => row.hash).filter(Boolean))];
  // TorBox accepts 100 hashes per request. Real-Debrid pages through the
  // account list; splitting that input would scan the same account repeatedly.
  const batchSize = name === 'realdebrid' ? hashes.length : 100;
  const states = new Map();
  const deadline = Date.now() + budgetMs;
  try {
    const backend = openBackend(name, await backendConfig(name), budgetMs);
    for (let i = 0; i < hashes.length; i += batchSize) {
      const batch = hashes.slice(i, i + batchSize);
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw issue(name,'timeout');
      let timer;
      let warning;
      try {
        const reply = await Promise.race([
          backend.checkCache(batch, error => { warning = error; }),
          new Promise((_,reject) => { timer = setTimeout(() => reject(issue(name,'timeout')), remaining); }),
        ]);
        if (!reply) throw issue(name,'invalid');
        for (const hash of batch) {
          if (reply[hash] === 'cached' || reply[hash] === 'uncached') states.set(hash, reply[hash]);
        }
        if (warning) throw warning;
      } finally {
        clearTimeout(timer);
      }
    }
  } catch (error) {
    if (typeof onWarning === 'function') onWarning(safeBackendIssue(name,error));
  }
  const labels = name === 'realdebrid'
    ? { cached: 'accountReady', uncached: 'accountUnknown', unknown: 'accountUnknown' }
    : { cached: 'cached', uncached: 'uncached', unknown: 'unknown' };
  return rows.map(row => {
    const key = labels[states.get(row.hash) || 'unknown'];
    const label = PotokSDK.i18n.t(`potok-torrents:cache.${key}`);
    return { ...row, provider: `${row.provider} · ${label}` };
  });
}
