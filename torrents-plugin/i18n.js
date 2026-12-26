import { PotokSDK } from 'potok-sdk';

// Full translations for the potok-torrents namespace. Side-effect module: imported once from index.js before
// the stream source registers (its `name` reads i18n at registration time).
PotokSDK.i18n.registerTranslations({
  en: {
    "potok-torrents": {
      manifest: {
        name: "Torrent Search",
        watch: "Watch",
        statusTitle: "Torrents Status"
      },
      config: {
        torrServerURL: "TorrServer address",
        torrServerUsername: "TorrServer username (optional)",
        torrServerPassword: "TorrServer password (optional)",
        torboxApiKey: "TorBox API key (optional)",
        realDebridToken: "Real-Debrid token (optional)",
        torrentGoUrl: "TorrentGo Address",
        sourceUrl: "Server URL",
        sourceApiKey: "API key (optional)",
        jacredUrl: "JacRed API URL",
        jacredApiKey: "JacRed API Key (optional)"
      },
      errors: {
        backendNotConfigured: "Complete the settings for the selected torrent player.",
        backendUnauthorized: "Access denied. Check your credentials and account access.",
        backendUnavailable: "Could not connect to the selected torrent player.",
        invalidAddress: "Enter a server address without credentials, query parameters or fragments.",
        storage: "Could not read or save settings on this device.",
        noSearchUrl: "The search server is not configured.",
        noTorrUrl: "TorrentGo address is not configured.",
        torrGoError: "TorrentGo error (status {{status}})",
        noMediaFiles: "No supported media files found in the torrent.",
        noJacredUrl: "JacRed API URL is not configured.",
        jacredError: "JacRed error (status {{status}})",
        jacredParseError: "Failed to parse JacRed response."
      },
      cache: {
        cached: "Cached",
        uncached: "Not cached",
        unknown: "Cache status unknown",
        accountReady: "Ready in your Real-Debrid account",
        accountNotReady: "Not ready in your Real-Debrid account",
        accountUnknown: "Availability in your Real-Debrid account is unknown"
      },
      sources: {
        jacred: "JacRed"
      },
      settings: {
        title: "Torrents",
        torrentBackend: "Service",
        access: "Access to",
        playback: "Playback",
        search: "Torrent search",
        localStorage: "Stored on this device without extra encryption.",
        basicAuthHttp: "HTTP does not encrypt your Basic Auth username or password. Use HTTPS.",
        serverChange: "Saving this address removes the previous login. Enter new credentials if needed.",
        none: "Not selected",
        sourceChange: "Saving removes the previous key.",
        feedUrl: "Full Torznab API URL without query parameters.",
        save: "Save changes",
        saving: "Saving…",
        cancel: "Cancel",
        undo: "Undo",
        connection: "Connection",
        authorization: "Authentication",
        addAuth: "Set up",
        hideAuth: "Collapse",
        removed: "Will be removed on save",
        replacement: "New value entered",
        clear: "Remove",
        saved: "Saved · enter to replace",
        checkConnection: "Test connection",
        checking: "Testing…",
        connected: "Connection successful",
        searchSource: "Source"
      },
      status: {
        mediaSearch: "Media Search",
        torrentPlayer: "Torrent Player",
        off: "off",
        offline: "offline"
      },
      ui: {
        seasonNotDetected: "Season not detected",
        subtitles: "Subtitles",
        file: "File",
        episode: "Episode",
        serial: "Series",
        video: "Video"
      }
    }
  },
  ru: {
    "potok-torrents": {
      manifest: {
        name: "Поиск торрентов",
        watch: "Смотреть",
        statusTitle: "Статус Торрентов"
      },
      config: {
        torrServerURL: "Адрес TorrServer",
        torrServerUsername: "Логин TorrServer (необязательно)",
        torrServerPassword: "Пароль TorrServer (необязательно)",
        torboxApiKey: "Ключ API TorBox (необязательно)",
        realDebridToken: "Токен Real-Debrid (необязательно)",
        torrentGoUrl: "Адрес TorrentGo",
        sourceUrl: "Адрес сервера",
        sourceApiKey: "Ключ API (необязательно)",
        jacredUrl: "JacRed API URL",
        jacredApiKey: "JacRed API Key (необязательно)"
      },
      errors: {
        backendNotConfigured: "Заполните настройки выбранного торрент-плеера.",
        backendUnauthorized: "Доступ запрещён. Проверьте данные для входа и права аккаунта.",
        backendUnavailable: "Не удалось подключиться к выбранному торрент-плееру.",
        invalidAddress: "Введите адрес сервера без логина, пароля, параметров запроса и фрагмента.",
        storage: "Не удалось прочитать или сохранить настройки на этом устройстве.",
        noSearchUrl: "Сервер поиска не настроен.",
        noTorrUrl: "Адрес торрент-плеера TorrentGo не настроен.",
        torrGoError: "Ошибка TorrentGo (статус {{status}})",
        noMediaFiles: "В раздаче не найдено поддерживаемых медиафайлов.",
        noJacredUrl: "JacRed API URL не настроен.",
        jacredError: "Ошибка JacRed (статус {{status}})",
        jacredParseError: "Не удалось распарсить ответ JacRed."
      },
      cache: {
        cached: "В кеше",
        uncached: "Нет в кеше",
        unknown: "Статус кеша неизвестен",
        accountReady: "Готово в вашем аккаунте Real-Debrid",
        accountNotReady: "Ещё не готово в вашем аккаунте Real-Debrid",
        accountUnknown: "Доступность в вашем аккаунте Real-Debrid неизвестна"
      },
      sources: {
        jacred: "JacRed"
      },
      settings: {
        title: "Торренты",
        torrentBackend: "Сервис",
        access: "Доступ к",
        playback: "Воспроизведение",
        search: "Поиск торрентов",
        localStorage: "Хранится на устройстве без дополнительного шифрования.",
        basicAuthHttp: "По HTTP логин и пароль Basic Auth передаются открыто. Используйте HTTPS.",
        serverChange: "При сохранении нового адреса прежние логин и пароль удалятся. При необходимости введите новые.",
        none: "Не выбрано",
        sourceChange: "При сохранении прежний ключ удалится.",
        feedUrl: "Полный адрес API Torznab без параметров запроса.",
        save: "Сохранить изменения",
        saving: "Сохраняем…",
        cancel: "Отменить",
        undo: "Вернуть",
        connection: "Подключение",
        authorization: "Авторизация",
        addAuth: "Настроить",
        hideAuth: "Свернуть",
        removed: "Удалится при сохранении",
        replacement: "Введено новое значение",
        clear: "Удалить",
        saved: "Сохранено · введите для замены",
        checkConnection: "Проверить подключение",
        checking: "Проверяем…",
        connected: "Соединение установлено",
        searchSource: "Источник"
      },
      status: {
        mediaSearch: "Поиск медиа",
        torrentPlayer: "Торрент-плеер",
        off: "выкл",
        offline: "оффлайн"
      },
      ui: {
        seasonNotDetected: "Сезон не определен",
        subtitles: "Субтитры",
        file: "Файл",
        episode: "Серия",
        serial: "Сериал",
        video: "Видео"
      }
    }
  }
});
