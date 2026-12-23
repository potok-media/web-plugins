import { defineSource } from './defineSource.js';

export const gencit = defineSource({
  id: 'gencit',
  name: 'Gencit',
  category: 'general',
  capabilities: { movies: false, series: true },
});
