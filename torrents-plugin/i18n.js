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
        torboxApiKey: "TorBox API key",
        realDebridToken: "Real-Debrid token",
        torrentGoUrl: "TorrentGo Address",
        sourceUrl: "Source URL",
        sourceApiKey: "API key",
        requiredKey: "API key (required)",
        jacredUrl: "JacRed API URL",
        jacredApiKey: "JacRed API Key (optional)"
      },
      errors: {
        missingType: "Select a type for each search source.",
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
        noJacredApiKey: "JacRed API key is not configured.",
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
        title: "Torrent playback and search",
        torrentBackend: "Torrent player",
        playback: "Playback",
        search: "Search",
        localStorage: "Credentials stay on this device without extra encryption.",
        basicAuthHttp: "HTTP does not encrypt your Basic Auth username or password. Use HTTPS.",
        serverChange: "Saving this address removes the previous login. Enter new credentials if needed.",
        none: "Not selected",
        sourceType: "Source type",
        sourceChange: "Changing the type or address removes the previous key on save.",
        feedUrl: "Enter the full Torznab API URL without query parameters. Enter the key separately.",
        baseUrl: "Enter the server address without the API endpoint.",
        addSource: "Add source",
        removeSource: "Remove source",
        enable: "Enable",
        disable: "Disable",
        enabled: "Enabled",
        disabled: "Disabled",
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
        searchSource: "Search source"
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
        torboxApiKey: "Ключ API TorBox",
        realDebridToken: "Токен Real-Debrid",
        torrentGoUrl: "Адрес TorrentGo",
        sourceUrl: "Адрес источника",
        sourceApiKey: "Ключ API",
        requiredKey: "Ключ API (обязательно)",
        jacredUrl: "JacRed API URL",
        jacredApiKey: "JacRed API Key (необязательно)"
      },
      errors: {
        missingType: "Выберите тип для каждого источника поиска.",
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
        noJacredApiKey: "JacRed API ключ не настроен.",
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
        title: "Воспроизведение и поиск торрентов",
        torrentBackend: "Торрент-плеер",
        playback: "Воспроизведение",
        search: "Поиск",
        localStorage: "Данные для входа хранятся на устройстве без дополнительного шифрования.",
        basicAuthHttp: "По HTTP логин и пароль Basic Auth передаются открыто. Используйте HTTPS.",
        serverChange: "При сохранении нового адреса прежние логин и пароль удалятся. При необходимости введите новые.",
        none: "Не выбрано",
        sourceType: "Тип источника",
        sourceChange: "При сохранении нового типа или адреса прежний ключ удалится.",
        feedUrl: "Укажите полный адрес API Torznab без параметров запроса. Введите ключ отдельно.",
        baseUrl: "Укажите адрес сервера без пути к API.",
        addSource: "Добавить источник",
        removeSource: "Удалить источник",
        enable: "Включить",
        disable: "Выключить",
        enabled: "Включён",
        disabled: "Выключен",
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
        searchSource: "Источник поиска"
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
