import { defineSource } from './defineSource.js';

export const redheadsound = defineSource({
  id: 'redheadsound',
  name: 'RedHeadSound',
  category: 'general',
  slow: true,
  capabilities: { movies: true, series: true },
});
