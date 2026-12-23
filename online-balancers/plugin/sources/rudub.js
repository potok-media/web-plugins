import { defineSource } from './defineSource.js';

export const rudub = defineSource({
  id: 'rudub',
  name: 'RuDub',
  category: 'general',
  slow: true,
  capabilities: { movies: false, series: true },
});
