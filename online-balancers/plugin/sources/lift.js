import { defineSource } from './defineSource.js';

export const lift = defineSource({
  id: 'lift',
  name: 'Lift',
  category: 'general',
  capabilities: { movies: true, series: true },
});
