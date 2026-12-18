import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const pluginRoot = dirname(dirname(fileURLToPath(import.meta.url)));

const capabilityPatterns = new Map([
  ['http-proxy', /\bPotokSDK\.http\./],
  ['storage', /\bPotokSDK\.storage\./],
  ['ui-notifications', /\bPotokSDK\.ui\.(?:showHUD|setAccentTheme|registerThemes)\b/],
  ['navigation', /\bPotokSDK\.ui\.navigateTo\b/],
  ['arm', /\bPotokSDK\.arm\./],
  ['slots', /\bPotokSDK\.(?:registerSlotContribution|registerHomeSection)\b/],
  ['timers', /\b(?:setTimeout|setInterval)\s*\(/],
  ['i18n', /\bPotokSDK\.i18n\./],
]);

async function productionJavaScript() {
  async function collect(directory) {
    const entries = await readdir(directory, { withFileTypes: true });
    const nested = await Promise.all(entries.map((entry) => {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) return entry.name === 'tests' ? [] : collect(path);
      return entry.isFile() && entry.name.endsWith('.js') ? [path] : [];
    }));
    return nested.flat();
  }

  const files = await collect(pluginRoot);
  return Promise.all(files.map((path) => readFile(path, 'utf8')));
}

test('manifest grants every capability used by the plugin', async () => {
  const manifest = JSON.parse(await readFile(join(pluginRoot, 'manifest.json'), 'utf8'));
  const sources = await productionJavaScript();
  const required = [...capabilityPatterns]
    .filter(([, pattern]) => sources.some((source) => pattern.test(source)))
    .map(([capability]) => capability)
    .sort();

  assert.deepEqual([...manifest.permissions].sort(), required);
});

test('plugin code does not access the network or browser storage directly', async () => {
  const sources = await productionJavaScript();
  const combined = sources.join('\n');

  assert.doesNotMatch(combined, /\bfetch\s*\(/);
  assert.doesNotMatch(combined, /\b(?:localStorage|sessionStorage|XMLHttpRequest|WebSocket)\b/);
});
