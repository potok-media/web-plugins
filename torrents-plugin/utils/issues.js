import { PotokSDK } from 'potok-sdk';

const names = {torbox:'TorBox',realdebrid:'Real-Debrid',torrentgo:'TorrentGo',torrserver:'TorrServer',
  jacred:'JacRed',prowlarr:'Prowlarr',jackett:'Jackett',torznab:'Torznab'};
export function serviceName(id) {
  if (Object.hasOwn(names,id)) return names[id];
  return /^(JacRed|Prowlarr|Jackett|Torznab)( #?\d+)?$/.test(id) ? id : '';
}

const messages = {
  network:['Не удалось подключиться. Проверьте адрес сервиса и подключение.','Connection failed. Check the service address and your connection.'],
  timeout:['Сервис не ответил вовремя. Проверьте подключение и повторите попытку.','Request timed out. Check your connection and try again.'],
  auth:['Доступ запрещён. Проверьте ключ или данные авторизации и доступ к сервису.','Access denied. Check your API key or credentials and service access.'],
  limit:['Превышен лимит запросов. Повторите попытку позже.','Request limit reached. Try again later.'],
  invalid:['Некорректный ответ. Проверьте адрес и настройки сервиса.','Invalid response. Check the service address and settings.'],
  http:['Запрос отклонён. Проверьте адрес сервиса и подключение.','Request failed. Check the service address and connection.'],
  unconfigured:['Завершите настройку сервиса.','Finish configuring this service.'],
  permission:['Разрешите прямые запросы в настройках расширения.','Allow direct requests in extension settings.'],
  pending:['Файлы ещё не готовы. Повторите попытку позже.','Files are not ready yet. Try again later.'],
  uncached:['Раздачи нет в кеше. Выберите другую раздачу.','Release is not cached. Choose another release.'],
  noVideo:['В раздаче нет видеофайлов.','No video files in this release.'],
  unsupported:['Нет раздач с поддерживаемой magnet-ссылкой или хешем.','No releases with a supported magnet link or hash.'],
  unknown:['Не удалось выполнить запрос. Проверьте подключение к сервису.','Request failed. Check your connection to the service.'],
};

// Only known labels and local messages may leave the provider. HTTP failures
// can include private tracker URLs and credentials in both body and message.
export function issueText(error, fallback) {
  const ru = PotokSDK.i18n.language?.startsWith('ru');
  if (error?.reason === 'setup') {
    const player = serviceName(error.player);
    const sources = error.sources?.map(serviceName).filter(Boolean).join(', ');
    return [
      ru ? 'Перед началом работы настройте торрент-плагин.' : 'Set up the torrent plugin before you start.',
      error.missingSearch && (sources
        ? (ru ? `Проверьте адрес и ключ API: ${sources}.` : `Check the address and API key: ${sources}.`)
        : (ru ? 'Добавьте и включите источник поиска.' : 'Add and enable a search source.')),
      error.missingPlayer && (player
        ? (ru ? `Завершите настройку ${player}.` : `Finish setting up ${player}.`)
        : (ru ? 'Настройте сервис воспроизведения.' : 'Configure a playback service.')),
    ].filter(Boolean).join(' ');
  }
  if (Array.isArray(error?.failures)) return error.failures.map(e=>issueText(e)).join('\n');
  const name = serviceName(error?.service);
  if (!name && fallback) return fallback;
  const text = Object.hasOwn(messages,error?.reason) ? messages[error.reason] : messages.unknown;
  const status = Number.isInteger(error?.status) && error.status >= 300 && error.status <= 599 ? ` (HTTP ${error.status})` : '';
  return `${name ? name + status + ': ' : ''}${text[ru ? 0 : 1]}`;
}

export function issue(service,reason,status) {
  if (status === 401 || status === 403) reason='auth';
  if (status === 429) reason='limit';
  if (status === 408 || status === 504) reason='timeout';
  const details = {service,reason,status};
  return Object.assign(new Error(issueText(details)),details);
}

// Some hosts reject the promise for non-2xx responses instead of returning
// a response object. Extract only a recognizable HTTP status.
export function requestIssue(service,error) {
  const message = `${error?.code || ''} ${error?.message || error || ''}`;
  if (/http[-_ ]?(direct|proxy).*?(denied|not granted)|permission[ _]denied/i.test(message)) return issue(service,'permission');
  const status = Number(error?.status || /\bHTTP[_\s]+([345]\d\d)\b/i.exec(message)?.[1]) || undefined;
  const timeout = /timeout|timed out|время ожидания/i.test(message);
  return issue(service,timeout ? 'timeout' : status ? 'http' : 'network',status);
}

export function responseIssue(service,status) {
  return Number.isInteger(status) && status >= 300 && status <= 599
    ? issue(service,'http',status) : issue(service,'invalid');
}
