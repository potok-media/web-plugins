import test from 'node:test';
import assert from 'node:assert/strict';
import { createPlaybackService } from '../plugin/playback/playbackController.js';
import { createSessionStore } from '../plugin/playback/sessionStore.js';
import { PotokSDK } from 'potok-sdk';

const stream = { title: 'Test', mediaType: 'tv', providerId: 'kodik', sourceId: 'A' };
const episode = { id: '1:1', season: 1, episode: 1 };
const audios = ['A', 'B'].map(voice => ({ id: voice, providerId: 'kodik', sourceId: voice, voice }));
const response = voice => ({ voice, session: voice, streamUrl: `https://cdn.test/${voice}.m3u8` });

function setup(client) {
  const sessionStore = createSessionStore();
  const opened = [];
  const service = createPlaybackService({
    client, sessionStore, pluginId: 'potok-online-balancers', translate: key => key,
    playVideo: payload => opened.push(payload),
  });
  const play = (audio, candidates = [audio]) => service.play(stream,
    { ...episode, voice: audio.voice, audios: candidates }, { title: 'Test' }, [episode], episode.id);
  return { service, sessionStore, play, opened };
}

test('a late A response cannot replace B or open a second player', async () => {
  const pending = Promise.withResolvers();
  const { play, sessionStore, opened } = setup({
    resolvePlayback: ({ sourceId }) => sourceId === 'A' ? pending.promise : response('B'),
  });
  const old = play(audios[0]);
  await play(audios[1]);
  pending.resolve(response('A'));
  await assert.rejects(old, /cancelled/i);
  assert.equal(sessionStore.get().session, 'B');
  assert.equal(opened.length, 1);
});

test('stopping during a request prevents fallback, sibling requests and reopening', async () => {
  const pending = Promise.withResolvers();
  const calls = [];
  const { service, play, opened } = setup({
    resolvePlayback: ({ sourceId }) => { calls.push(sourceId); return pending.promise; },
  });
  const old = play(audios[0], audios);
  service.cancelPlayback();
  pending.reject(new Error('network disconnected'));
  await assert.rejects(old, /cancelled/i);
  assert.deepEqual(calls, ['A']);
  assert.deepEqual(opened, []);
});

test('SDK cancellation never retries a different voice', async () => {
  const calls = [];
  const { play } = setup({
    resolvePlayback: ({ sourceId }) => { calls.push(sourceId); throw new Error('Effect cancelled'); },
  });
  await assert.rejects(play(audios[0], audios), /cancelled/i);
  assert.deepEqual(calls, ['A']);
});

test('cancelled lazy ticket creation must not reopen the player', async () => {
  const { play, opened } = setup({
    resolvePlayback: () => response('A'),
    createLazyStreams: () => { throw new Error('Playback cancelled'); },
  });
  await assert.rejects(play(audios[0], [audios[0], { ...audios[1], providerId: 'other' }]), /cancelled/i);
  assert.deepEqual(opened, []);
});

test('only the owning player stop cancels a pending refresh', async () => {
  const pending = Promise.withResolvers();
  const { service, sessionStore } = setup({ refreshPlayback: () => pending.promise });
  let stop;
  Object.assign(PotokSDK, {
    playback: { onPlaybackStopped: callback => { stop = callback; } },
    ui: { components: {} }, i18n: { t: key => key },
    streams: { registerStreamSource() {} }, registerSlotContribution() {},
  });
  const { registerPlugin } = await import('../plugin/app/register.js');
  registerPlugin({ playbackService: service });
  sessionStore.set('original', 'kodik');
  const first = service.refresh({});
  stop({ providerId: 'other' });
  pending.resolve(response('refreshed'));
  await first;
  assert.equal(sessionStore.get().session, 'refreshed');
  const late = service.refresh({});
  stop({ providerId: 'potok-online-balancers' });
  await assert.rejects(late, /cancelled/i);
});

test('stop while reading an account prevents starting the HTTP request', async () => {
  const pending = Promise.withResolvers();
  const calls = [];
  const service = createPlaybackService({
    client: { resolvePlayback: request => calls.push(request) },
    sessionStore: createSessionStore(), accountVault: { getAccount: () => pending.promise },
    translate: key => key,
  });
  const old = service.resolvePlayback(stream, episode, {});
  service.cancelPlayback();
  pending.resolve(null);
  await assert.rejects(old, /cancelled/i);
  assert.deepEqual(calls, []);
});
