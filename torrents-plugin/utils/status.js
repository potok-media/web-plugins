import { PotokSDK } from 'potok-sdk';
import { normalizeUrl, resolveSource, resolveTorrUrl } from './config.js';
import { observeSearchStatus } from '../data/search.js';
import { serviceName, requestIssue, responseIssue } from './issues.js';
import { safeAddress } from './address.js';
import { initSettings } from '../settings/ui.js';
import { get } from './http.js';
import { backendConfig, configured, openBackend, selectedBackend } from '../backends/index.js';

const { VStack, StatusRow } = PotokSDK.ui.components;

const FAIL_THRESHOLD = 3;
const LATENCY_JITTER_MS = 20;
const HEALTH_TIMEOUT_MS = 20000;

let player = { configured: false, online: false, latency: -1 };
let playerName = '';
let search = {configured:false};
let failCount = 0;
let pingTimerStarted = false;
let statusRegistered = false;

function getStatusLabel(info) {
  if (info.pending) return '—';
  if (!info.configured) return PotokSDK.i18n.t("potok-torrents:status.off");
  if (!info.online || info.latency < 0) return PotokSDK.i18n.t("potok-torrents:status.offline");
  return `${info.latency} ms`;
}

function getStatusColor(info) {
  if (info.pending) return 'offline';
  if (!info.configured) return "offline";
  if (!info.online || info.latency < 0) return "error";
  if (info.latency <= 400) return "success";
  return "warning";
}

function buildStatusLayout() {
  const row = (label,state) => StatusRow(label).status(getStatusColor(state)).value(getStatusLabel(state));
  return VStack()
    .spacing(8)
    .children([
      row(search.label || PotokSDK.i18n.t('potok-torrents:status.mediaSearch'),search),
      row(serviceName(playerName) || PotokSDK.i18n.t('potok-torrents:status.torrentPlayer'),player)
    ]);
}

function statusesEqual(prev, next) {
  if (prev.configured !== next.configured || prev.online !== next.online) return false;
  if (getStatusColor(prev) !== getStatusColor(next)) return false;
  return Math.abs(prev.latency - next.latency) <= LATENCY_JITTER_MS;
}

function renderStatus() {
  if (statusRegistered) {
    PotokSDK.ui.render(buildStatusLayout(), "torrents-sidebar-status");
  }
}

function recordSearch(source,online,latency) {
  if (search.label!==source.label || search.url!==source.url) return;
  Object.assign(search,{pending:false,online,latency});
  renderStatus();
}

export async function checkConnection() {
  const start = Date.now();
  const name = await selectedBackend().catch(()=>'');
  const off = {configured:false,online:false,latency:-1};
  if (!name) return off;
  try {
    if (name === 'torrentgo') {
      const base = await resolveTorrUrl();
      if (!safeAddress(base)) return off;
      const {status} = await get(`${base}/health`, undefined, HEALTH_TIMEOUT_MS);
      if (!(status >= 200 && status < 300)) throw responseIssue(name,status);
      return {configured:true,online:true,latency:Date.now()-start};
    }
    const config = await backendConfig(name);
    if (!configured(name, config)) return { configured: false, online: false, latency: -1 };
    const online = await openBackend(name, config, HEALTH_TIMEOUT_MS).health();
    return { configured: true, online: online === true, latency: Date.now() - start };
  } catch (error) {
    const problem = error?.reason ? error : requestIssue(name,error);
    return { configured: true, online: false, latency: -1, status:problem.status,issue:problem };
  }
}

async function checkPings() {
  const source = await resolveSource().catch(()=>null);
  const label = serviceName(source?.type);
  const url = normalizeUrl(source?.url);
  if (search.label!==label || search.url!==url) {
    search = {label,url,configured:!!source,pending:!!source};
    renderStatus();
  }
  const name = await selectedBackend().catch(()=>'');
  const ping = await checkConnection();
  if (name !== playerName || !ping.configured || ping.online) failCount = 0;
  else if (++failCount < FAIL_THRESHOLD && player.online) return;
  if (name === playerName && statusesEqual(player,ping)) return;
  playerName = name;
  player = ping;
  renderStatus();
}

export function registerSidebarStatus() {
  observeSearchStatus(recordSearch);
  PotokSDK.registerSlotContribution({
    slotName: "sidebar-status",
    id: "torrents-sidebar-status",
    render: () => {
      return {
        label: PotokSDK.i18n.t("potok-torrents:manifest.statusTitle"),
        layout: buildStatusLayout()
      };
    }
  });
  statusRegistered = true;

  if (!pingTimerStarted) {
    pingTimerStarted = true;
    setInterval(checkPings, 30000);
  }

  // Install settings styles and register the search-source selector
  initSettings(checkConnection,checkPings);

  checkPings();
}
