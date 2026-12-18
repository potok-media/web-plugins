import test from 'node:test';
import assert from 'node:assert/strict';
import { PotokSDK } from 'potok-sdk';
import { state } from '../state.js';
import { cardToItem } from '../data/cardAdapter.js';
import { rememberCard } from '../data/cardMeta.js';

test('home and collections keep the correct artwork and rating for each widget', async () => {
  for (const type of ['VStack', 'MediaRow', 'TopTenRow']) {
    PotokSDK.ui.components[type] = () => ({
      type,
      id(value) { this.key = value; return this; },
      title() { return this; },
      spacing() { return this; },
      children(value) { this.rows = value; return this; },
      items(value) { this.cards = value; return this; },
      onCardClick(fn) { this.click = fn; return this; },
      onSeeAllClick(fn) { this.more = fn; return this; },
    });
  }
  const { SHELVES } = await import('../constants.js');
  const { homeRowLayout } = await import('../views/home.js');
  const { buildCollections } = await import('../views/collections.js');
  const item = cardToItem({ shikiId: '42', mediaType: 'tv', title: 'A', posterSrc: 'poster', rating: 8, subtitle: null });
  state.shelves = Object.fromEntries(SHELVES.map(s => [s.id, [item]]));
  const [popular, top] = buildCollections().rows;
  rememberCard({ shikiId: '42', malId: '52991', kind: 'tv' });
  const paths = [];
  PotokSDK.ui.navigateTo = path => paths.push(path);
  for (const row of [homeRowLayout().rows[0], popular]) {
    assert.equal(row.type, 'MediaRow');
    assert.deepEqual(row.cards, [{ id: '42', mediaType: 'series', title: 'A', posterSrc: 'poster', tmdbRating: 8 }]);
    assert.equal(typeof row.click, 'function');
    assert.equal(typeof row.more, 'function');
    await row.click(row.cards[0]);
    assert.equal(paths.at(-1), '/media/series/mal:52991');
  }
  assert.equal(top.type, 'TopTenRow');
  assert.deepEqual(top.cards, [{ id: 42, mediaType: 'tv', title: 'A', image: 'poster', rating: 8 }]);
});
