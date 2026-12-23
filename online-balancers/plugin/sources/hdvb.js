import { defineSource } from './defineSource.js';

export const hdvb = defineSource({
  id: 'hdvb',
  name: 'HDVB',
  category: 'general',
  capabilities: { movies: true, series: true },
});
