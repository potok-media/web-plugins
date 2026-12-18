import { PotokSDK } from 'potok-sdk';

PotokSDK.i18n.registerTranslations({
  en: {
    'potok-shikimori': {
      manifest: { name: 'Anime (Shikimori)' },
      sidebar: { title: 'Anime', catalog: 'Shikimori' },
      rows: {
        popular: 'Popular now', top: 'Top 10 by rating', ongoing: 'Airing now',
        fresh: 'Fresh releases', upcoming: 'Coming soon', movies: 'Anime movies',
        action: 'Action', comedy: 'Comedy', romance: 'Romance', fantasy: 'Fantasy', anime: 'Anime',
      },
      seeAll: 'See all',
      homeRow: 'Shikimori',
      backToCollections: 'Home',
      settings: {
        title: 'Shikimori',
        subtitle: 'Plugin cache',
        cacheDesc: 'Shelves and genres are cached locally. Clear the cache to refresh them.',
        clearCache: 'Clear cache',
        cacheCleared: 'Shikimori cache cleared',
      },
      searchPlaceholder: 'Search anime…',
      empty: 'Nothing found',
      emptyHint: 'Try another query or genre.',
      notFound: 'No match found for this title',
      filters: { anyGenre: 'All' },
      order: { popularity: 'Popular', ranked: 'Rating', aired: 'Newest' },
    },
  },
  ru: {
    'potok-shikimori': {
      manifest: { name: 'Аниме (Shikimori)' },
      sidebar: { title: 'Аниме', catalog: 'Shikimori' },
      rows: {
        popular: 'Популярное сейчас', top: 'Топ-10 по рейтингу', ongoing: 'Онгоинги',
        fresh: 'Свежие релизы', upcoming: 'Скоро выйдет', movies: 'Аниме-фильмы',
        action: 'Экшен', comedy: 'Комедия', romance: 'Романтика', fantasy: 'Фэнтези', anime: 'Аниме',
      },
      seeAll: 'Все',
      homeRow: 'Shikimori',
      backToCollections: 'Главная',
      settings: {
        title: 'Shikimori',
        subtitle: 'Кэш плагина',
        cacheDesc: 'Подборки и жанры хранятся на устройстве. Очистите кэш, чтобы обновить их.',
        clearCache: 'Сбросить кэш',
        cacheCleared: 'Кэш Shikimori очищен',
      },
      searchPlaceholder: 'Поиск аниме…',
      empty: 'Ничего не найдено',
      emptyHint: 'Попробуйте другой запрос или жанр.',
      notFound: 'Не нашли совпадение для этого тайтла',
      filters: { anyGenre: 'Все' },
      order: { popularity: 'Популярное', ranked: 'Рейтинг', aired: 'Новинки' },
    },
  },
});
