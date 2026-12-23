import { defineSource } from './defineSource.js';

export const ninepeso = defineSource({
  id: 'ninepeso',
  name: 'NinePeso',
  category: 'general',
  capabilities: { movies: true, series: true },
});
