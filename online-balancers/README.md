# Potok Online Balancers

Самодостаточный плагин Potok и лёгкий ASP.NET Core Minimal API для онлайн-источников фильмов, сериалов и аниме (в скобках — ID для `cfg.yaml`):

- AniDUB (`anidub`);
- AniLiberty (`aniliberty`);
- AniMedia (`animedia`);
- Animevost (`animevost`);
- Kodik (`kodik`);
- LordFilm (`lordfilm`);
- AnimeGo (`animego`);
- AnimeON (`animeon`, украинский сервис, geo-hide RU/BY);
- Eneyida (`eneyida`, украинский сервис, geo-hide RU/BY);
- VideoHUB (`videohub`);
- Collaps (`collaps`);
- Lift (`lift`);
- Gencit (`gencit`, сериалы);
- HDVB (`hdvb`);
- NinePeso (`ninepeso`);
- RuDub (`rudub`, сериалы);
- RedHeadSound (`redheadsound`, плеер ladoni, для работы вне РФ нужен RU-прокси);
- RUTUBE (`rutubemovie`, полнометражные фильмы);
- VK Video (`vkmovie`, полнометражные фильмы);
- VeoVeo (`veoveo`);
- Alloha (`alloha`, аккаунт пользователя);
- Filmix (`filmix`, аккаунт пользователя, device-code flow);
- KinoWatch (`kinopub`, KinoPub, аккаунт пользователя);
- Rezka (`rezka`, аккаунт пользователя);
- AnimeLib (`animelib`, **18+**, adult-контент).

Сервис ищет релизы, собирает серии и возвращает готовые ссылки для каждой озвучки и качества. AniLibria и Kodik (включая Kodik внутри AnimeGo) отдают HTTPS-ссылки напрямую. У RUTUBE основной плейлист проходит через сервис, а вложенные плейлисты на поддоменах `rtbcdn.ru` и `rutube.ru` клиент загружает сам. Остальные потоки, включая AniBoom и CVH, идут через `/stream/`. При закреплённом SOCKS5 или дополнительных заголовках помимо `Referer` сервис сохраняет полное проксирование.

## Аккаунты платных источников

Используются исключительно собственные аккаунты пользователя. Данные аккаунтов постоянно хранятся только в изолированном `PotokSDK.storage.local` самого плагина и прикладываются только к запросу выбранного провайдера.

- backend не имеет хранилища аккаунтов, cookie jar или кэша учётных данных;
- пароль Rezka передаётся один раз для входа, не записывается в browser storage и не возвращается клиенту;
- после входа локально сохраняется только выданная сессия Rezka;
- KinoWatch (KinoPub) подключается штатным device-code flow;
- токены Alloha вводятся пользователем и остаются в локальном хранилище плагина;
- stream URL и необходимые upstream-заголовки хранятся в короткоживущем серверном ticket, поэтому cookie и токены не попадают в URL открытым текстом.

## Быстрый запуск

Из клонированного репозитория:

```bash
./online-balancers/install.sh
```

На чистой Linux/macOS-машине одной командой:

```bash
curl -fsSL https://raw.githubusercontent.com/potok-media/web-plugins/main/online-balancers/install.sh | bash
```

По умолчанию устанавливается `main`. Для установки и обновления из другой
ветки укажите её один раз в `branch`. Bash получает через канал только текст
скрипта, поэтому имя ветки передаётся ему через `--branch`:

```bash
branch=potok-core
curl -fsSL "https://raw.githubusercontent.com/potok-media/web-plugins/${branch}/online-balancers/install.sh" | bash -s -- --branch "$branch"
```

Из клонированного репозитория: `./online-balancers/install.sh --branch potok-core`.
В конце установки скрипт выводит выбранную ветку и короткий хеш коммита.

Скрипт создаёт папку `$HOME/online-balancers`, скачивает только
файлы этого плагина, собирает образ и выполняет `docker compose up -d`.
Полный репозиторий и постоянный Git checkout не создаются.

Пользовательский `cfg.yaml` находится по пути
`$HOME/online-balancers/cfg.yaml`, рядом с файлами плагина. При
повторном запуске той же команды файлы плагина обновляются, а существующий
`cfg.yaml` сохраняется без изменений. Путь можно явно переопределить переменной
`POTOK_ONLINE_BALANCERS_DIR`.

Для VideoHUB нужен серверный токен Alloha: сервис сначала преобразует TMDB ID
(с fallback на IMDb ID) в Kinopoisk ID через Alloha, затем запрашивает VideoHUB.
Перед запуском задайте токен в окружении:

```bash
export ALLOHA_TOKEN='ваш-токен'
```

Токен не возвращается клиенту и не записывается в browser storage.

После запуска добавьте в Potok URL каталога плагина:

```text
http://SERVER:8090/plugin
```

## Прокси для балансеров

Прокси настраиваются в `cfg.yaml` через именованные пулы `proxies`, общий `defaultProxy`
и точечные переопределения в `balancers` (поддерживается и старый формат с `enabled`/`urls`):

```yaml
proxies:
  eu:
    - "socks5://USER:PASSWORD@EU-HOST:PORT"
  ru:
    - "socks5://USER:PASSWORD@RU-HOST:PORT"

defaultProxy: eu

balancers:
  redheadsound:
    proxy: ru          # отдельный пул из proxies
  aniliberty:
    proxy: false       # напрямую, игнорируя defaultProxy
  filmix:
    host: "http://filmixapp.cyou"
```

При каждом открытии страницы плагин создаёт новый случайный идентификатор и
передаёт его в `X-Potok-Online-Session`. Backend равномерно распределяет новые
сессии между прокси одного балансера и сохраняет выбранную прокси для поиска,
серий, получения ссылки и всех HLS/MP4-запросов этой страницы. Все URL в пуле
имеют одинаковый вес. Если прокси включена, массив `urls` не может быть пустым.

`cfg.yaml` создаётся из `cfg.example.yaml` при первой установке и содержит
учётные данные прокси: не публикуйте заполненный файл и
ограничьте права на чтение. В Docker Compose он подключается в контейнер только
для чтения; после изменения конфигурации перезапустите сервис.

Манифест доступен по `http://SERVER:8090/plugin/manifest.json`, healthcheck — по `http://SERVER:8090/healthz`. Для VideoHUB требуется `ALLOHA_TOKEN`; без включённых прокси остальные параметры балансеров настраивать не нужно.

## Деплой (git clone → compose up)

Требуется только Docker с плагином compose. Клонируем репозиторий, собираем образ и поднимаем сервис:

```bash
git clone https://github.com/potok-media/web-plugins.git
cd web-plugins/online-balancers
cp cfg.example.yaml cfg.yaml
docker compose up -d --build
```

Готово — сервис слушает порт **8090**. В Potok добавьте каталог плагина:

```text
http://SERVER:8090/plugin
```

Проверка, что живо: `http://SERVER:8090/healthz`.

Обновление на новую версию выполняется той же установочной командой из любой папки:

```bash
curl -fsSL https://raw.githubusercontent.com/potok-media/web-plugins/main/online-balancers/install.sh | bash
```

Остановить / посмотреть состояние:

```bash
docker compose down
docker compose ps
docker compose logs -f online-balancers
```

## Разработка и проверка

Нужны .NET SDK 10 и Node.js:

```bash
dotnet run --project tests/OnlineBalancers.Tests/OnlineBalancers.Tests.csproj
npm test
```

Браузерная часть разбита по зонам ответственности: `search`, `episodes`, `playback`, `routing`, `ui`, `api` и `sources`. Источники декларируются отдельно в `plugin/sources`, но поиск, разбор страниц и получение реальных stream URL остаются только на backend.

Чтобы добавить новый online-источник, создайте реализацию `IOnlineProvider` в `src/OnlineBalancers/Providers` и соответствующий декларативный файл в `plugin/sources`. Backend подхватит реализацию провайдера автоматически; browser registry определяет порядок и доступность источника в интерфейсе. Пользовательские строки находятся в `plugin/i18n.js`.

Сервис локально без Docker:

```bash
dotnet run --project src/OnlineBalancers/OnlineBalancers.csproj --urls http://127.0.0.1:8090
```

Основной API построен вокруг `/api/v1/search`, `/api/v1/episodes`, `/api/v1/playback` и `/api/v1/refresh`. Для request-local подключения аккаунтов доступны отдельные ручки KinoWatch (KinoPub) device-code и Rezka login; они ничего не сохраняют на сервере. Адреса внешних HLS не отдаются плееру напрямую: сервис выдаёт зашифрованный `/stream/...`, переписывает вложенные manifest/segment/key URL и передаёт upstream-заголовки.
