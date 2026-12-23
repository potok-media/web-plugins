import { defineSource } from './defineSource.js';

export const eneyida = defineSource({
  id: 'eneyida',
  name: 'Eneyida (UA)',
  category: 'general',
  slow: true,
  capabilities: { movies: true, series: true },
});
