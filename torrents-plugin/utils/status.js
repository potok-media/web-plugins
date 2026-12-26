import { resolveTorrUrl } from './config.js';
import { requestIssue, responseIssue } from './issues.js';
import { safeAddress } from './address.js';
import { get } from './http.js';
import { backendConfig, configured, openBackend, selectedBackend } from '../backends/index.js';

const HEALTH_TIMEOUT_MS = 20000;

export async function checkConnection() {
  const name = await selectedBackend().catch(()=>'');
  const off = {configured:false,online:false};
  if (!name) return off;
  try {
    if (name === 'torrentgo') {
      const base = await resolveTorrUrl();
      if (!safeAddress(base)) return off;
      const {status} = await get(`${base}/health`, undefined, HEALTH_TIMEOUT_MS);
      if (!(status >= 200 && status < 300)) throw responseIssue(name,status);
      return {configured:true,online:true};
    }
    const config = await backendConfig(name);
    if (!configured(name, config)) return off;
    const online = await openBackend(name, config, HEALTH_TIMEOUT_MS).health();
    return { configured: true, online: online === true };
  } catch (error) {
    const problem = error?.reason ? error : requestIssue(name,error);
    return { configured: true, online: false, status:problem.status,issue:problem };
  }
}
