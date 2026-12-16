# Деплой a-palantir

## Созданные ресурсы

- GitHub: https://github.com/danilkladnitsky/a-palantir
- Vercel: проект `a-palantir`, ID `prj_4AWaA9vHWY442ReI22HMkO052XBD`, команда `team_eWOiV8gYSB0As32JCdpoc80U`, Node 24, регион `dub1`.
- Supabase: `a-palantir`, ref `yhvvrogifydnpwmxgqya`, регион `eu-west-1`, Free. https://supabase.com/dashboard/project/yhvvrogifydnpwmxgqya

## Облачная архитектура

Один Vercel-проект раздаёт два React HTML-входа и Node Function `/api/*`. Supabase Postgres хранит визиты, события, контрольные точки и серверные админские сессии. PostgreSQL находится в приватной схеме `replay`, все четыре таблицы с RLS; `anon` и `authenticated` не имеют доступа. Выделенная роль `replay_app` наследует `replay_backend`, имеет INSERT/SELECT событий и контрольных точек без UPDATE/DELETE. Миграции выполняются отдельными CI credentials.

Используется Supavisor transaction pooler, `prepare:false`, максимум 3 подключения на экземпляр и TLS с проверкой публичного Supabase CA. Runtime-пароль не даёт доступа к остальным схемам. Для записи пачек API блокирует строку визита `FOR UPDATE` и записывает события/точки/агрегаты в одной транзакции. Reader auth хранится в БД и работает между независимыми экземплярами функций. Cookie в облаке — Secure + HttpOnly + SameSite=Strict.

SSE в облаке читает committed seq из Postgres каждые 750 мс, поэтому новые записи видны при попадании POST и SSE на разные экземпляры. Соединение закрывается через 240 секунд до лимита функции 300 секунд; EventSource переподключается с Last-Event-ID. Состояние не зависит от памяти экземпляра. SDK продолжает запись при обновлении frontend и после временного обрыва связи.

Локальный SQLite-режим остаётся доступен через `npm run dev`. SQLite не используется в Vercel Functions.

## Серверные переменные Vercel

В Production должны быть заданы **DATABASE_URL** и **ADMIN_SECRET**. `APP_ORIGIN` опционален. Никаких `VITE_DATABASE_URL`, `VITE_ADMIN_SECRET`, service-role ключей или токенов в frontend.

Для текущего проекта сгенерированы отдельные runtime credentials. Они хранятся локально в игнорируемом `.env.deploy.local` с правами 0600 и не коммитятся. Пароль Supabase роли уже установлен. Владелец отдельно разрешил передачу этих значений; DATABASE_URL и ADMIN_SECRET настроены как encrypted Production env проекта a-palantir. Production Vercel прошёл реальную браузерную проверку на постоянном адресе https://a-palantir.vercel.app. Временные ссылки для обычного использования не нужны.

## GitHub Actions

`ci.yml` на каждом PR и push main:

1. `npm ci`, типы и Vite build.
2. SQLite/HTTP integration tests.
3. Семь Chromium E2E-сценариев.
4. Проверка dist, SSE proxy и воспроизведение после реального рестарта API.
5. Отдельный PostgreSQL 17 job: миграция, rollback/idempotency, cloud API и межпроцессная авторизация.

`deploy.yml` запускается после успешного CI для push main либо вручную. Release job использует защищённое environment **production**, pinned CLI и actions по SHA. Порядок: dry-run миграций → Supabase db push → security advisors → Vercel pull production → build → staged production без доменов → проверка team/project/commit/READY → browser smoke → promote. Неудачная проверка не публикует приложение. Автодеплой Git Vercel отключён в `vercel.json`, чтобы не обойти этот порядок.

### Однократная настройка аккаунтов

1. При необходимости включите GitHub integration для `danilkladnitsky/a-palantir` в Vercel. Для подготовленного CLI release из Actions это не требуется: workflow использует точные project/team IDs и загружает собранный artifact.
2. В GitHub создайте environment **production**, ограничьте deploy веткой `main`, назначьте required reviewers. Защитите main проверками CI.
3. Добавьте secrets прямо в environment GitHub, не в чат и не в исходники:

| Secret                            | Назначение                                                 |
| --------------------------------- | ---------------------------------------------------------- |
| `VERCEL_TOKEN`                    | Токен с правом deploy в указанную команду/проект           |
| `SUPABASE_ACCESS_TOKEN`           | Миграции и advisors в выбранном Supabase-проекте           |
| `SUPABASE_DB_PASSWORD`            | Пароль миграционного подключения (не runtime `replay_app`) |
| `VERCEL_AUTOMATION_BYPASS_SECRET` | Automation bypass для проверки staged deployment           |

Идентификаторы команды, проекта и Supabase ref уже закреплены в workflow. Секреты не выводятся в лог; `check-deploy-env.mjs` перечисляет только отсутствующие имена. Secret-bearing browser traces и `.vercel` env не публикуются как artifacts.

4. Настройте DATABASE_URL / ADMIN_SECRET в production Vercel и проверьте, что **Node 24** и root directory репозитория выбраны верно.
5. Запустите `Deploy Supabase and Vercel` через Actions → Run workflow. Утвердите production environment после проверки commit.

## Повторная проверка и rollback

```sh
npm run build
npm test
npm run test:e2e
npm run test:dist
# С отдельной серверной строкой PostgreSQL:
npm run test:postgres
# Для подтверждённого deployed origin; protected URL требует scoped bypass:
BASE_URL=https://VERIFIED_DEPLOYMENT_URL npm run test:deploy
```

`test:deploy` проверяет HTML-маршруты/reload, 404 ассетов, недоступность reader API без входа и синтетическую запись Start → Supabase → Stop. Защищённый preview получает scoped cookie отдельным запросом без redirects; bypass не отправляется глобально на все ресурсы.

Rollback: Vercel → Deployments → предыдущий проверенный production → Rollback. Новые миграции должны быть обратносуместимыми: автоматического destructive rollback БД нет. Перед изменением существующих таблиц используйте expand/contract и отдельную резервную копию.

## Текущие ограничения

- Ручной production deploy и полный browser smoke прошли. Автоматический release из Actions остановлен проверкой отсутствующих CI secrets.
- Проверены и Supabase adapter, и реальный Vercel runtime: Start, POST sessions/events, late Live, курсор, сеть, Stop, архив и privacy.
- Облако расходует квоты Free/Hobby на БД, функции и SSE. Нагрузочное тестирование — P2.

Документация: [Vercel Node runtime](https://vercel.com/docs/functions/runtimes/node-js), [Supabase pooler](https://supabase.com/docs/guides/database/connecting-to-postgres), [Supabase SSL](https://supabase.com/docs/guides/platform/ssl-enforcement).

## Постоянные адреса

Frontend: https://a-palantir.vercel.app/demo/

Admin: https://a-palantir.vercel.app/admin/

Backend: https://a-palantir.vercel.app/api/ (health: `/api/health`)

Основной production alias доступен без временной share-ссылки; reader API защищён серверным входом. Preview/deployment protection не отключалась.
