import { defineSource } from './defineSource.js';

export const animedia = defineSource({
  id: 'animedia',
  name: 'AniMedia',
  category: 'anime',
  slow: true,
  capabilities: { movies: false, series: true },
});
