export const sourceTypes = ['jacred', 'prowlarr', 'jackett', 'torznab'];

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
