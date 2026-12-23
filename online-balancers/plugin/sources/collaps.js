import { defineSource } from './defineSource.js';

export const collaps = defineSource({
  id: 'collaps',
  name: 'Collaps',
  category: 'general',
  capabilities: { movies: true, series: true },
});
