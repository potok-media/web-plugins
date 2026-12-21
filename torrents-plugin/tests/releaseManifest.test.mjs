import assert from 'node:assert/strict';
import test from 'node:test';
import { rawCompatibilityProjection } from '../utils/releaseManifest.js';

test('raw display projection never invents an episode from file order', () => {
  assert.deepEqual(rawCompatibilityProjection({ mediaType: 'tv', parsed: { episode: 4 }, indexInGroup: 10 }), {
    season: undefined, episode: 4,
  });
  assert.deepEqual(rawCompatibilityProjection({ mediaType: 'tv', parsed: {}, titleSeason: 2, indexInGroup: 10 }), {
    season: 2, episode: undefined,
  });
});
