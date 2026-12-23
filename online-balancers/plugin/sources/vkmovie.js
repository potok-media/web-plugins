import { defineSource } from './defineSource.js';

export const vkmovie = defineSource({
  id: 'vkmovie',
  name: 'VK Video',
  category: 'movies',
  capabilities: { movies: true, series: false },
});
