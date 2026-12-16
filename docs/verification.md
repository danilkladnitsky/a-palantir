# Проверки

Дата: 16 декабря 2026.

## Выполнены

- `npm ci`: воспроизводимая установка из единого lock-файла.
- `npm run build`: SDK + TypeScript + оба Vite-входа.
- `npm test`: 3 интеграционных теста SQLite/HTTP, включая rollback, дубли ACK, конфликт seq, права и чтение после рестарта.
- `npm run test:e2e`: 6 Chromium E2E, 0 skipped, основной Live/Replay и P1.
- `npm run test:dist`: production static server, маршруты, asset 404, SSE proxy, late Live, Stop, **реальный рестарт API**, воспроизведение того же UUID, приватное значение отсутствует в SQLite.
- Реальный Supabase: миграция `20261216200022_session_replay`, таблицы приватной схемы, RLS, отдельная runtime роль, TLS verify-full.
- `node --env-file=.env.deploy.local --import tsx tests/postgres.integration.ts`: rollback транзакций, параллельные идемпотентные записи, sideState, чтение после нового подключения, cloud SSE, админский вход между независимыми HTTP-процессами, logout.
- Supabase Security Advisors: `lints: []`.
- Версии Vercel CLI 50.0.1, Supabase CLI 2.121.0 и commit SHA используемых checkout/setup-node подтверждены.
- В проверке кэша: 73 → 81 → 64 секунд — 0 дополнительных запросов; переход к 90 — 1 запрос, 45 925 байт до сжатия в текущем сценарии.

## Исправлено по результатам прогонов

Гонка повторного Start до первого ACK, периодический снимок при отсутствии DOM-активности, сохранение SVG градиентов и aria-expanded, дублирующий курсор rrweb, запись новой вкладки, облачная авторизация через память процесса. Промежуточные падения fake-clock тестов исправлены ожиданием Start и ACK после 250 мс flush.

## Требуют внешней настройки

- Запись runtime secrets в production Vercel отклонена автоматической проверкой до отдельного согласия.
- GitHub integration Vercel для указанного репозитория отсутствует.
- Secrets и защищённое environment production в GitHub настраивает владелец напрямую.
- После этих шагов обязательны фактический GitHub Actions release, проверка READY и smoke по развернутому HTTPS URL. Они пока **не считаются пройденными**.

Расширенные Firefox/WebKit, нагрузочные тесты, промышленный retention/экспорт и AI-анализ относятся к P2.
