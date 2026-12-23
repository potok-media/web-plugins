import { defineSource } from './defineSource.js';

export const aladin = defineSource({
  id: 'aladin',
  name: 'Aladin',
  category: 'general',
  capabilities: { movies: true, series: true },
});
