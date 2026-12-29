import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { parseArgs } from 'node:util';

const usage = `Only for explicitly authorized public streams.
node providerPlaybackProbe.mjs --public --providers id[,id] --title TITLE
  [--year YYYY] [--kp ID] [--mal ID] [--type tv|movie] [--season 1] [--episode 1]
  [--tmdb ID] [--imdb ttID] [--all-hls] [--hosts approved.cdn.example[,host]] [--timeout 15000]
ONLINE_BALANCERS_URL: loopback origin (default port 8090).
node providerPlaybackProbe.mjs --apple-demo [--timeout 15000]`;

function check(condition) {
  if (!condition) throw new Error('Rejected');
}

function positive(value) {
  check(/^[1-9]\d*$/.test(value) && Number.isSafeInteger(Number(value)));
  return Number(value);
}

function config() {
  const string = { type: 'string' };
  const { values: v } = parseArgs({ options: {
    public: { type: 'boolean' }, 'apple-demo': { type: 'boolean' },
    providers: string, title: string, year: string, kp: string, mal: string, type: string,
    season: string, episode: string, hosts: string, timeout: string,
    tmdb: string, imdb: string, 'all-hls': { type: 'boolean' },
  } });
  const timeout = positive(v.timeout ?? '15000');
  check(timeout <= 120000);
  if (v['apple-demo']) {
    check(Object.keys(v).every(key => ['apple-demo', 'timeout'].includes(key)));
    return { timeout, providers: ['apple-demo'], hosts: ['devstreaming-cdn.apple.com'], demo: true };
  }
  check(v.public && v.title?.trim() && v.providers);
  const providers = [...new Set(v.providers.split(','))];
  check(providers.every(id => /^[a-z0-9_-]{1,64}$/.test(id)));
  const api = new URL(process.env.ONLINE_BALANCERS_URL || 'http://127.0.0.1:8090');
  check(['http:', 'https:'].includes(api.protocol) && ['127.0.0.1', 'localhost', '[::1]'].includes(api.hostname));
  check(!api.username && !api.password && api.pathname === '/' && !api.search && !api.hash);
  const query = { title: v.title.trim(), type: v.type ?? 'tv' };
  check(['tv', 'movie'].includes(query.type));
  if (v.year !== undefined) {
    check(/^[1-9]\d{3}$/.test(v.year));
    query.year = positive(v.year);
  }
  if (v.kp !== undefined) query.kinopoiskId = positive(v.kp);
  if (v.tmdb !== undefined) query.tmdbId = positive(v.tmdb);
  if (v.imdb !== undefined) {
    check(/^tt\d+$/.test(v.imdb));
    query.imdbId = v.imdb;
  }
  if (v.mal !== undefined) query.identifiers = [{ type: 'mal', value: String(positive(v.mal)) }];
  const hosts = v.hosts?.toLowerCase().split(',') ?? [];
  check(hosts.every(host => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(host)));
  return { timeout, providers, hosts, api, query, allHls: v['all-hls'],
    season: positive(v.season ?? '1'), episode: positive(v.episode ?? '1') };
}

async function request(url, timeout, options = {}, limit = 4 * 1024 ** 2, validateMedia = null) {
  const signal = AbortSignal.timeout(timeout);
  try {
    let response;
    for (let hop = 0; ; hop++) {
      validateMedia?.(url);
      response = await fetch(url, { ...options, redirect: 'manual', signal });
      if (!validateMedia || ![301, 302, 303, 307, 308].includes(response.status)) break;
      await response.body?.cancel();
      const location = response.headers.get('location');
      check(location && hop < 3);
      url = new URL(location, url);
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error('HTTP');
    }
    let size = 0;
    const chunks = [];
    for await (const chunk of response.body) {
      size += chunk.length;
      check(size <= limit);
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  } catch (error) {
    throw signal.aborted ? signal.reason : error;
  }
}

function select(items, provider, query) {
  const normalize = text => text.trim().toLowerCase().replace(/\s+/gu, ' ');
  const matches = items.filter(item => item.provider === provider && item.mediaType === query.type
    && (!query.year || item.year === query.year)
    && item.title.split(' / ').some(title => normalize(title) === normalize(query.title)));
  check(matches.length === 1 && matches[0].sourceId);
  return matches[0];
}

async function resolve(config, provider, state) {
  const { api, timeout, query, season, episode } = config;
  const headers = { 'Content-Type': 'application/json', 'X-Potok-Online-Session': randomUUID() };
  async function post(path, payload) {
    state.stage = path;
    const data = await request(new URL(`/api/v1/${path}`, api), timeout,
      { method: 'POST', headers, body: JSON.stringify(payload) });
    return data.toString('utf8');
  }
  const ndjson = await post('search', { query, providers: [provider] });
  const events = ndjson.trim().split(/\r?\n/).filter(line => line.trim()).map(line => JSON.parse(line));
  const last = events.at(-1);
  check(last?.type === 'done' && Array.isArray(last.response.items) && !last.response.errors?.[provider]);
  state.stage = 'selection';
  const source = select(last.response.items, provider, query);
  const selection = { provider, sourceId: source.sourceId, query };
  const { episodes } = JSON.parse(await post('episodes', selection));
  const row = episodes.find(item => item.season === season && item.number === episode);
  check(row || (query.type === 'movie' && !episodes.length));
  const audio = row?.audios?.[0];
  const playback = JSON.parse(await post('playback', { ...selection,
    season: row?.season ?? null, episode: row?.number ?? null,
    voice: audio?.name ?? row?.voice ?? source.voice ?? null, locator: audio?.locator ?? null }));
  check(playback.streamUrl && !Object.keys(playback.headers ?? {}).length);
  if (!config.allHls || !playback.variants?.length) return [{ url: playback.streamUrl }];
  const variants = playback.variants.filter(v => v.url && !/\.mpd(?:[?#]|$)/i.test(v.url));
  check(variants.length > 0);
  return variants;
}

// RFC 8216: follow one variant and one unencrypted media segment only.
async function sample(url, { api, hosts, timeout }, state) {
  function validateMedia(target) {
    check(!target.username && !target.password);
    check((target.origin === api?.origin && target.pathname.startsWith('/stream/'))
      || (target.protocol === 'https:' && !target.port && hosts.includes(target.hostname)));
  }
  const get = (target, limit) => request(target, timeout, {}, limit, validateMedia);
  state.stage = 'manifest';
  for (let depth = 0; depth < 3; depth++) {
    const text = (await get(url, 1024 ** 2)).toString('utf8');
    const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    check(lines[0] === '#EXTM3U' && !/#EXT-X-(?:SESSION-KEY|KEY|BYTERANGE):/.test(text));
    const variant = lines.findIndex(line => line.startsWith('#EXT-X-STREAM-INF:'));
    if (variant >= 0) {
      const next = lines[variant + 1];
      check(next && !next.startsWith('#'));
      url = new URL(next, url);
      continue;
    }
    const index = lines.findIndex(line => line.startsWith('#EXTINF:'));
    const segment = lines.slice(index + 1).find(line => !line.startsWith('#'));
    check(index >= 0 && segment);
    const map = lines.slice(0, index + 1).find(line => line.startsWith('#EXT-X-MAP:'));
    state.stage = 'segment';
    const chunks = [];
    if (map) {
      const init = map.match(/URI="([^"]+)"/)?.[1];
      check(init && !map.includes('BYTERANGE'));
      chunks.push(await get(new URL(init, url), 2 * 1024 ** 2));
    }
    chunks.push(await get(new URL(segment, url), 16 * 1024 ** 2));
    return Buffer.concat(chunks);
  }
  throw new Error('Manifest depth');
}

function decode(input, timeout, state) {
  function run(tool, args) {
    state.stage = tool;
    // Keep signed URLs out of argv and prevent FFmpeg from opening nested network inputs.
    const result = spawnSync(tool, ['-v', 'error', '-protocol_whitelist', 'pipe', ...args], {
      input, timeout, killSignal: 'SIGKILL', env: { PATH: process.env.PATH },
    });
    if (result.error?.code === 'ETIMEDOUT') throw new DOMException('Timeout', 'TimeoutError');
    check(result.status === 0);
    return result.stdout.toString();
  }
  const probe = run('ffprobe', ['-select_streams', 'V:0', '-show_entries', 'stream=width,height',
    '-of', 'json', 'pipe:0']);
  const video = JSON.parse(probe).streams[0];
  check(video?.width > 0 && video.height > 0);
  const frames = run('ffmpeg', ['-xerror', '-i', 'pipe:0', '-map', '0:V:0',
    '-frames:v', '1', '-f', 'framecrc', 'pipe:1']);
  check(/^0,\s*/m.test(frames));
  return { width: video.width, height: video.height };
}

async function main() {
  if (process.argv.includes('--help')) return console.log(usage);
  let settings;
  try {
    settings = config();
  } catch {
    console.error(usage);
    process.exitCode = 2;
    return;
  }
  for (const provider of settings.providers) {
    const state = { stage: 'search' };
    try {
      const variants = settings.demo
        ? [{ url: 'https://devstreaming-cdn.apple.com/videos/streaming/examples/bipbop_4x3/bipbop_4x3_variant.m3u8' }]
        : await resolve(settings, provider, state);
      for (const [index, { url, quality }] of variants.entries()) {
        const info = { provider };
        if (settings.allHls) {
          info.variant = index + 1;
          if (/^\d{2,4}p$/.test(quality)) info.quality = quality;
        }
        state.stage = 'manifest';
        try {
          const bytes = await sample(new URL(url, settings.api), settings, state);
          const video = decode(bytes, settings.timeout, state);
          console.log(JSON.stringify({ ...info, status: 'decoded', ...video }));
        } catch (error) {
          reportFailure(info, state, error);
        }
      }
    } catch (error) {
      reportFailure({ provider }, state, error);
    }
  }
}

function reportFailure(info, state, error) {
  process.exitCode = 1;
  console.log(JSON.stringify({ ...info, stage: state.stage,
    status: error?.name === 'TimeoutError' ? 'timeout' : 'failed' }));
}

await main();
