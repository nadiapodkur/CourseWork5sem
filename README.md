# Конструктор інтернет-форумів

Курсова робота (5 семестр): вебзастосунок для створення, налаштування й адміністрування
незалежних інтернет-форумів за моделлю SaaS. Технічне завдання: [ТЗ_КР_2026_Подкур_ІП-41.pdf](ТЗ_КР_2026_Подкур_ІП-41.pdf).

## Що зроблено (етап 1 — `submit1`)

- [x] Структура репозиторію: npm workspaces `server` + `client`, спільний `tsconfig.base.json`, `.editorconfig`, `.env.example`.
- [x] **Сервер** (Express 5 + TypeScript): перевірка змінних середовища (Zod), helmet, CORS, rate limiting,
      централізована обробка помилок, ендпоінти `/health/live` і `/health/ready`.
- [x] **Мультиорендність**: визначення форуму за піддоменом / власним доменом, `withTenant()` з
      `SET LOCAL search_path`, валідація імен схем.
- [x] **Міграції**: раннер для схеми `public` і всіх схем форумів (збій однієї схеми не зупиняє інші).
  - `platform/001_init.sql` — тарифи Free / Pro / Business (табл. 4.2), власники, орендарі.
  - `tenant/001_init.sql` — учасники, розділи, теми, пости з повнотекстовим пошуком (tsvector + GIN),
    реакції, скарги, журнал дій.
- [x] **Клієнт** (React 19 + Vite): SPA з маршрутизацією, локалізація uk / en, світла й темна теми на
      CSS Variables, лендинг із перевіркою стану API.
- [x] **Docker**: `docker-compose.yml` (PostgreSQL, сервер, клієнт на nginx), Dockerfile для обох частин.

## Що зроблено (етап 2 — автентифікація та Provisioning)

- [x] **Облік власників форумів** (ТЗ п. 4.1.2): реєстрація, вхід, вихід, підтвердження email,
      повторне надсилання листа, відновлення пароля.
  - паролі — bcrypt (12 раундів), однаковий час відповіді для неіснуючих email;
  - JWT access-токен (15 хв, у памʼяті клієнта) + refresh-токен в httpOnly cookie (30 днів)
    з ротацією; повторне використання старого refresh-токена відкликає всі сесії;
  - у БД зберігаються лише SHA-256 хеші refresh- і email-токенів (`platform/002_auth.sql`);
  - окремий жорсткіший rate limit для ендпоінтів входу та реєстрації.
- [x] **Provisioning форуму** (ТЗ F1): перевірка піддомену (формат, зарезервовані імена, унікальність)
      з живою перевіркою у формі, створення схеми `tenant_<id>`, міграції, власник як учасник з
      роллю `owner`, стартовий розділ. Збій — схема видаляється, форум отримує статус `failed`.
      Час розгортання — близько 70–90 мс (вимога ТЗ: ≤ 60 с).
- [x] **Адміністратор платформи**: список усіх форумів, блокування / розблокування.
- [x] **Клієнт**: сторінки входу, реєстрації, відновлення пароля, підтвердження email,
      дашборд власника (список форумів, створення форуму, транслітерація назви в адресу).
- [x] **Тести** (Vitest + Supertest): 23 модульні та 11 інтеграційних тестів на реальній PostgreSQL.

Обмеження етапу: доступний лише тариф Free (Pro / Business — після інтеграції Stripe);
листи виводяться в консоль сервера (`ConsoleMailer`); вхід через Google / GitHub ще не реалізовано.

**Далі за планом ТЗ:** облік учасників форуму та RBAC, REST API для розділів, тем і постів,
сторінки форуму.

### Ендпоінти платформи

| Метод | Шлях                                     | Опис                                   |
| ----- | ---------------------------------------- | -------------------------------------- |
| POST  | `/api/auth/register`                     | реєстрація власника                    |
| POST  | `/api/auth/login`                        | вхід                                   |
| POST  | `/api/auth/refresh`                      | новий access-токен (cookie `rt`)       |
| POST  | `/api/auth/logout`                       | вихід                                  |
| GET   | `/api/auth/me`                           | поточний користувач                    |
| POST  | `/api/auth/verify-email`                 | підтвердження email                    |
| POST  | `/api/auth/resend-verification`          | надіслати лист ще раз                  |
| POST  | `/api/auth/forgot-password`              | лист для відновлення пароля            |
| POST  | `/api/auth/reset-password`               | новий пароль за токеном                |
| GET   | `/api/forums`                            | форуми власника                        |
| GET   | `/api/forums/subdomain-availability`     | перевірка адреси                       |
| POST  | `/api/forums`                            | створити й розгорнути форум            |
| GET   | `/api/admin/forums`                      | усі форуми (адміністратор)             |
| POST  | `/api/admin/forums/:id/block`, `/unblock`| блокування форуму (адміністратор)      |

Щоб зробити користувача адміністратором платформи:

```bash
docker compose exec db psql -U forum -d forum_builder -c "UPDATE platform_users SET role='platform_admin' WHERE email='you@example.com'"
```

## Стек

| Частина     | Технології                                          |
| ----------- | --------------------------------------------------- |
| Сервер      | Node.js 22, TypeScript, Express 5, `pg`, Zod        |
| Клієнт      | React 19, TypeScript, Vite, React Router (SPA)      |
| База даних  | PostgreSQL 16 (Shared Database, Separate Schema)    |
| Розгортання | Docker, docker-compose, nginx                       |

## Структура

```
.
├── server/                 REST API
│   ├── migrations/
│   │   ├── platform/       схема public: тарифи, власники, орендарі (tenants)
│   │   └── tenant/         схема кожного форуму: учасники, розділи, теми, пости…
│   ├── src/
│   │   ├── auth/           хешування паролів, JWT, токени
│   │   ├── db/             пул з'єднань, withTenant (search_path), міграції
│   │   ├── lib/            пошта, перевірка піддоменів, утиліти
│   │   ├── middleware/     орендар за піддоменом, автентифікація, помилки
│   │   ├── routes/         auth, forums, admin, health
│   │   └── services/       бізнес-логіка: облік користувачів, Provisioning
│   └── test/               Vitest + Supertest
├── client/                 SPA (React)
│   └── src/
│       ├── auth/           сесія користувача, захищені маршрути
│       ├── components/     поля форм, помилки
│       ├── i18n/           українська / англійська
│       └── pages/          лендинг, вхід / реєстрація, дашборд
└── docker-compose.yml
```

## Мультиорендність

Кожен форум має окрему схему PostgreSQL `tenant_<id>`. Сервер визначає форум за
заголовком `Host` (`demo.localhost` → `demo`), а всі запити до його даних виконуються
через `withTenant()`, яка в транзакції ставить `SET LOCAL search_path` лише на схему
цього форуму. Міграції `migrations/tenant` застосовуються до всіх схем; збій в одній
схемі не зупиняє інші.

## Запуск для розробки

Потрібні Node.js 22+ і Docker.

```bash
cp .env.example .env      # за потреби змініть паролі та секрети
npm install
npm run db:up             # PostgreSQL у Docker
npm run migrate           # застосувати міграції
npm run dev:server        # API: http://localhost:4000
npm run dev:client        # SPA: http://localhost:5173
```

Перевірка: `curl http://localhost:4000/health/ready`.

Листи (підтвердження email, відновлення пароля) у режимі розробки друкуються в консолі сервера.

## Тести

```bash
npm test -w server        # модульні тести (без БД)
```

Інтеграційні тести потребують окремої бази, яку вони очищають перед запуском:

```bash
docker compose exec db psql -U forum -d forum_builder -c "CREATE DATABASE forum_test"
TEST_DATABASE_URL=postgres://forum:change-me@localhost:5432/forum_test npm test -w server
```

## Запуск усього в Docker

```bash
cp .env.example .env
docker compose up --build
```

Клієнт: http://localhost:8080, API: http://localhost:4000.

## Скрипти

| Команда             | Дія                                 |
| ------------------- | ----------------------------------- |
| `npm run build`     | зібрати сервер і клієнт             |
| `npm run typecheck` | перевірка типів обох частин         |
| `npm test -w server`| тести сервера                       |
| `npm run migrate`   | застосувати міграції до всіх схем   |
| `npm run db:up`     | запустити PostgreSQL                |
| `npm run db:down`   | зупинити контейнери                 |
