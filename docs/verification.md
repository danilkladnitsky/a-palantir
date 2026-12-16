# Проверки

Дата: 16 декабря 2026.

## Выполнены

- `npm ci`: воспроизводимая установка из единого lock-файла.
- `npm run build`: SDK + TypeScript + оба Vite-входа.
- `npm test`: 3 интеграционных теста SQLite/HTTP, включая rollback, дубли ACK, конфликт seq, права и чтение после рестарта.
- `npm run test:e2e`: 7 Chromium E2E, 0 skipped, основной Live/Replay и P1.
- `npm run test:dist`: production static server, маршруты, asset 404, SSE proxy, late Live, Stop, **реальный рестарт API**, воспроизведение того же UUID, приватное значение отсутствует в SQLite.
- Реальный Supabase: миграция `20261216200022_session_replay`, таблицы приватной схемы, RLS, отдельная runtime роль, TLS verify-full.
- `node --env-file=.env.deploy.local --import tsx tests/postgres.integration.ts`: rollback транзакций, параллельные идемпотентные записи, sideState, чтение после нового подключения, cloud SSE, админский вход между независимыми HTTP-процессами, logout.
- Supabase Security Advisors: `lints: []`.
- Версии Vercel CLI 69.2.0, Supabase CLI 2.121.0 и commit SHA используемых checkout/setup-node подтверждены.
- В проверке кэша: 73 → 81 → 64 секунд — 0 дополнительных запросов; переход к 90 — 1 запрос, 45 925 байт до сжатия в текущем сценарии.

## Исправлено по результатам прогонов

Гонка повторного Start до первого ACK, периодический снимок при отсутствии DOM-активности, сохранение SVG градиентов и aria-expanded, дублирующий курсор rrweb, запись новой вкладки, облачная авторизация через память процесса. Промежуточные падения fake-clock тестов исправлены ожиданием Start и ACK после 250 мс flush.

## Требуют внешней настройки

- Первоначальное отклонение записи runtime secrets устранено отдельным согласием владельца; encrypted Production env настроены, deployment Vercel READY.
- GitHub integration необязательна для CLI release; при Git-native deploy нужно дать Vercel доступ к репозиторию.
- Secrets и защищённое environment production в GitHub настраивает владелец напрямую.
- Проверка READY и полный browser smoke по постоянному HTTPS URL пройдены. Автоматический release из GitHub Actions **не пройден**: guard явно перечисляет недостающие VERCEL_TOKEN, SUPABASE_ACCESS_TOKEN, SUPABASE_DB_PASSWORD и VERCEL_AUTOMATION_BYPASS_SECRET.
- Первый GitHub CI упал на несовместимости Playwright 1.57 / нового ubuntu-latest 26.04; workflow закреплён на Ubuntu 24.04; повторный CI для 22a7a33 полностью прошёл (оба jobs).
- PostgreSQL job GitHub Actions уже прошёл; чистая локальная PostgreSQL-проверка тоже прошла.

Расширенные Firefox/WebKit, нагрузочные тесты, промышленный retention/экспорт и AI-анализ относятся к P2.

В первом Vercel runtime-прогоне выявлен ERR_MODULE_NOT_FOUND для ESM import без расширения. Добавлены .js import specifiers и обязательная проверка emitted Node ESM API (`tsconfig.api.json`, `verify-node-build.mjs`) в build. Локальные API/6 E2E после исправления прошли.

Production smoke на https://a-palantir.vercel.app прошёл: auth, late Live, DOM, cursor, network, Stop, archived replay после reload, nested routes, asset 404 и privacy. Проверенный визит: e37f0f79-dce9-4913-b67b-4f0135a0298b.

Дополнительно: обработка технической записи без HTML-снимка (без падения rrweb); test:postgres требует изолированный TEST_DATABASE_URL и больше не использует production DATABASE_URL по умолчанию. Служебный визит сохранён: автоматическая проверка не разрешила удаление облачных данных.

Во втором CI выявлен внешний сбой авторизации Docker Hub при pull postgres:17. Image переключён на публичное ECR-зеркало; manifest зеркала проверен.
