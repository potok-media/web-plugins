import { fetchAnimes, toCards } from '../shikimori.js';
import { rememberCard } from './cardMeta.js';

export function cardToItem(card) {
  return {
    id: Number(card.shikiId),
    mediaType: card.mediaType,
    title: card.title,
    ...(card.subtitle != null ? { subtitle: card.subtitle } : {}),
    ...(card.posterSrc != null ? { image: card.posterSrc } : {}),
    ...(Number.isFinite(card.rating) ? { rating: card.rating } : {}),
  };
}

export function toMediaCard({ image, rating, ...item }) {
  return {
    ...item,
    id: String(item.id),
    mediaType: item.mediaType === 'movie' ? 'movie' : 'series',
    ...(image != null ? { posterSrc: image } : {}),
    ...(rating != null ? { tmdbRating: rating } : {}),
  };
}

export async function loadItems(filters) {
  const animes = await fetchAnimes(filters);
  const cards = toCards(animes);
  cards.forEach(rememberCard);
  return { items: cards.map(cardToItem), cards, rawCount: animes.length };
}
