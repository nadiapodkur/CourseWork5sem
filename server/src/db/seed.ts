/**
 * Demo content for a forum, so every screen has something to show: sections, pinned and
 * locked topics, a long topic with several pages, quotes, reactions, an edited and a deleted
 * post, open reports, a banned member, moderators and audit log entries.
 *
 * Usage:  npm run seed -w server            (forum `demo`)
 *         npm run seed -w server — <subdomain>
 * Every demo member signs in with the password `secret123`. Running it twice does nothing.
 */
import type pg from 'pg';
import { hashPassword } from '../auth/password.js';
import { pool } from './pool.js';
import { withTenant } from './tenant.js';

const PASSWORD = 'secret123';

type Role = 'member' | 'moderator' | 'admin';
const MEMBERS: { key: string; name: string; role: Role; banned?: boolean }[] = [
  { key: 'olena', name: 'Олена Коваль', role: 'admin' },
  { key: 'taras', name: 'Тарас Мельник', role: 'moderator' },
  { key: 'iryna', name: 'Ірина Бондар', role: 'member' },
  { key: 'andrii', name: 'Андрій Шевчук', role: 'member' },
  { key: 'marko', name: 'Марко Ткаченко', role: 'member' },
  { key: 'sofiia', name: 'Софія Литвин', role: 'member' },
  { key: 'bohdan', name: 'Богдан Спамер', role: 'member', banned: true },
];

const SECTIONS = [
  { key: 'news', title: 'Оголошення', description: 'Новини та правила спільноти' },
  { key: 'web', title: 'Веб-розробка', description: 'React, Node.js, HTML і CSS' },
  { key: 'db', title: 'Бази даних', description: 'SQL, PostgreSQL, проєктування схем' },
  { key: 'career', title: "Кар'єра та навчання", description: 'Резюме, співбесіди, курси' },
  { key: 'offtop', title: 'Офтоп', description: 'Усе, що не стосується програмування' },
];

/** A post: author key (`owner` = forum owner), text, optional quote of an earlier post's index. */
interface PostSpec {
  by: string;
  text: string;
  quote?: number;
  edited?: boolean;
  deleted?: boolean;
}
interface TopicSpec {
  section: string;
  title: string;
  pinned?: boolean;
  locked?: boolean;
  daysAgo: number;
  posts: PostSpec[];
}

const REACT_REPLIES: [string, string][] = [
  ['iryna', 'Почни з офіційної документації react.dev — там є інтерактивний підручник, він дуже добрий.'],
  ['andrii', 'Головне — спершу добре вивчити сучасний JavaScript: деструктуризацію, проміси, модулі.'],
  ['marko', 'Я починав з маленького todo-застосунку, а потім робив його складнішим.'],
  ['sofiia', 'Раджу одразу писати на TypeScript, потім переучуватися важче.'],
  ['olena', 'Не намагайтеся вивчити все одразу: компоненти, стан, ефекти — і вже потім роутинг.'],
  ['taras', 'Хороша вправа — переписати якусь сторінку з улюбленого сайту.'],
  ['iryna', 'Ще допомагає читати чужий код на GitHub, особливо невеликих проєктів.'],
  ['andrii', 'А Next.js варто брати одразу чи після чистого React?'],
  ['olena', 'Спершу чистий React з Vite, щоб розуміти, що відбувається. Next — потім.'],
  ['marko', 'Погоджуюсь, інакше незрозуміло, де закінчується React і починається фреймворк.'],
  ['sofiia', 'Які стани ви тримаєте в контексті, а які — у компоненті?'],
  ['taras', 'У контексті — те, що потрібно багатьом: користувач, мова, тема. Решта — локально.'],
  ['iryna', 'І не забувайте про ключі в списках, це класична помилка початківців.'],
  ['andrii', 'Дякую всім! Я склав собі план на місяць.'],
  ['marko', 'Поділишся планом? Теж хочу спробувати.'],
  ['andrii', 'Тиждень 1 — JSX і компоненти, 2 — стан і події, 3 — ефекти й запити, 4 — маленький проєкт.'],
  ['sofiia', 'Звучить реалістично. На четвертому тижні можна взяти публічне API, наприклад погоду.'],
  ['olena', 'Додам: обов\'язково заливайте проєкт на GitHub, це піде в портфоліо.'],
  ['iryna', 'І пишіть README з картинками, роботодавці це дивляться.'],
  ['taras', 'Хто хоче — можемо влаштувати спільний розбір проєктів у цьому розділі.'],
  ['marko', 'Я за! Можна раз на тиждень.'],
  ['andrii', 'Тоді я перший покажу свій todo, коли дороблю.'],
  ['sofiia', 'Чекаємо!'],
  ['iryna', 'Оновлення: вийшов новий розділ документації про форми, раджу.'],
];

const TOPICS: TopicSpec[] = [
  {
    section: 'news', title: 'Правила форуму', pinned: true, locked: true, daysAgo: 30,
    posts: [
      { by: 'owner', text: 'Вітаємо на форумі!\n\n1. Поважайте інших учасників.\n2. Пишіть по темі розділу.\n3. Реклама та спам заборонені.\n4. Перед створенням теми скористайтеся пошуком.\n\nПорушників модератори блокують.' },
    ],
  },
  {
    section: 'news', title: 'На форумі з\'явився пошук', pinned: true, daysAgo: 3,
    posts: [
      { by: 'olena', text: 'Тепер на форумі працює повнотекстовий пошук. Підтримуються фрази в лапках і виключення через мінус, наприклад: "react hooks" -class.' },
      { by: 'marko', text: 'Нарешті! Перевірив — знаходить навіть старі повідомлення.' },
      { by: 'sofiia', text: 'А чи можна шукати по автору?' },
      { by: 'olena', text: 'Поки що ні, але це в планах.', quote: 2 },
    ],
  },
  {
    section: 'web', title: 'Як почати вивчати React у 2026 році?', daysAgo: 20,
    posts: [
      { by: 'andrii', text: 'Привіт! Знаю HTML, CSS і трохи JavaScript. З чого почати React, щоб не загубитися?' },
      ...REACT_REPLIES.map(([by, text], i): PostSpec => ({ by, text, ...(i === 8 ? { quote: 8 } : {}), ...(i === 11 ? { quote: 11 } : {}) })),
    ],
  },
  {
    section: 'web', title: 'Чому useEffect виконується двічі?', daysAgo: 6,
    posts: [
      { by: 'sofiia', text: 'У режимі розробки мій useEffect із запитом до API виконується двічі. Це баг?' },
      { by: 'taras', text: 'Ні, це StrictMode: у розробці React навмисно монтує компонент двічі, щоб ви помітили ефекти без прибирання.' },
      { by: 'sofiia', text: 'А як тоді робити запит один раз?', quote: 1 },
      { by: 'iryna', text: 'Повертайте функцію прибирання й ігноруйте відповідь, якщо компонент уже розмонтовано. У продакшн-збірці подвійного виклику немає.', edited: true },
      { by: 'bohdan', text: 'КУПУЙТЕ КУРС "REACT ЗА 1 ДЕНЬ" ЛИШЕ СЬОГОДНІ!!! посилання в профілі' },
      { by: 'sofiia', text: 'Дякую, тепер зрозуміло!' },
    ],
  },
  {
    section: 'web', title: 'Express чи NestJS для курсової?', daysAgo: 9,
    posts: [
      { by: 'marko', text: 'Роблю курсову з REST API. Що краще взяти: Express чи NestJS?' },
      { by: 'olena', text: 'Для навчання Express кращий: видно кожен крок обробки запиту. NestJS зручний у великих командах, але багато магії.' },
      { by: 'andrii', text: 'Я брав NestJS і пів часу розбирався з декораторами.' },
      { by: 'taras', text: 'Express 5 уже сам ловить помилки в async-обробниках, тож основний мінус зник.', quote: 1 },
      { by: 'marko', text: 'Вирішив — Express. Дякую!' },
    ],
  },
  {
    section: 'db', title: 'Схема на кожного клієнта чи колонка tenant_id?', daysAgo: 12,
    posts: [
      { by: 'iryna', text: 'Проєктую SaaS. Що краще для ізоляції даних клієнтів у PostgreSQL: окрема схема чи колонка tenant_id у кожній таблиці?' },
      { by: 'olena', text: 'Окрема схема надійніша: якщо забути WHERE tenant_id, дані не витечуть. Ціна — міграції для кожної схеми.' },
      { by: 'marko', text: 'А як тоді писати запити, не підставляючи ім\'я схеми всюди?' },
      { by: 'olena', text: 'SET LOCAL search_path у транзакції. Тоді таблиці пишуться без схеми.', quote: 2 },
      { by: 'andrii', text: 'Видалене повідомлення', deleted: true },
      { by: 'iryna', text: 'Чудово, саме те, що треба.' },
    ],
  },
  {
    section: 'db', title: 'Індекси в PostgreSQL простими словами', daysAgo: 4,
    posts: [
      { by: 'sofiia', text: 'Поясніть, будь ласка, навіщо потрібні індекси і коли їх створювати.' },
      { by: 'taras', text: 'Індекс — як предметний покажчик у книжці: не треба гортати всі сторінки. Створюйте їх для полів у WHERE і ORDER BY, які використовуються найчастіше.' },
      { by: 'iryna', text: 'І пам\'ятайте: кожен індекс сповільнює вставку, тож не варто індексувати все підряд.' },
    ],
  },
  {
    section: 'career', title: 'Резюме джуна без комерційного досвіду', daysAgo: 7,
    posts: [
      { by: 'andrii', text: 'Що писати в резюме, якщо досвіду роботи ще немає?' },
      { by: 'olena', text: 'Навчальні й власні проєкти з посиланнями на GitHub і короткий опис: що зробили, які технології.' },
      { by: 'sofiia', text: 'Курсова теж рахується, якщо вона працює і має README.' },
    ],
  },
  {
    section: 'offtop', title: 'Покажіть свій робочий стіл', daysAgo: 2,
    posts: [
      { by: 'marko', text: 'Давайте похвалимося робочими місцями! У мене ноутбук, другий монітор і багато чаю.' },
      { by: 'iryna', text: 'Механічна клавіатура — найкраща покупка цього року.' },
      { by: 'bohdan', text: 'Дешеві монітори тут: spam.example.com' },
    ],
  },
];

/** Deterministic "random" so every seed run produces the same reactions. */
function* lcg(seed: number) {
  let x = seed;
  while (true) {
    x = (x * 1103515245 + 12345) % 2 ** 31;
    yield x / 2 ** 31;
  }
}

async function seedForum(client: pg.PoolClient): Promise<void> {
  const passwordHash = await hashPassword(PASSWORD);
  const owner = await client.query<{ id: string }>(`SELECT id FROM members WHERE role = 'owner' LIMIT 1`);
  if (!owner.rows[0]) throw new Error('forum has no owner');
  const ids: Record<string, string> = { owner: owner.rows[0].id };
  const day = 24 * 60 * 60 * 1000;
  const now = Date.now();

  for (const m of MEMBERS) {
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO members (email, password_hash, display_name, role, email_verified, banned_until, created_at)
       VALUES ($1, $2, $3, $4, TRUE, $5, $6) RETURNING id`,
      [`${m.key}@example.com`, passwordHash, m.name, m.role,
       m.banned ? new Date(now + 7 * day) : null, new Date(now - 40 * day)],
    );
    ids[m.key] = rows[0]!.id;
  }

  const sectionIds: Record<string, string> = {};
  const { rows: last } = await client.query<{ max: number | null }>(
    'SELECT max(position) AS max FROM sections WHERE parent_id IS NULL',
  );
  let position = (last[0]?.max ?? -1) + 1;
  for (const s of SECTIONS) {
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO sections (title, description, position) VALUES ($1, $2, $3) RETURNING id`,
      [s.title, s.description, position++],
    );
    sectionIds[s.key] = rows[0]!.id;
  }

  const rand = lcg(42);
  const voters = ['owner', ...MEMBERS.filter((m) => !m.banned).map((m) => m.key)];
  const spamPosts: string[] = [];
  for (const t of TOPICS) {
    const started = now - t.daysAgo * day;
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO topics (section_id, author_id, title, pinned, locked, created_at)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [sectionIds[t.section], ids[t.posts[0]!.by], t.title, t.pinned ?? false, t.locked ?? false, new Date(started)],
    );
    const topicId = rows[0]!.id;
    const postIds: string[] = [];
    for (const [i, p] of t.posts.entries()) {
      // Replies spread over the days after the topic was opened.
      const created = new Date(started + i * Math.min(day, (t.daysAgo * day) / (t.posts.length + 1)));
      const updated = p.edited ? new Date(created.getTime() + 2 * 60 * 60 * 1000) : created;
      const { rows: pr } = await client.query<{ id: string }>(
        `INSERT INTO posts (topic_id, author_id, quote_of, body, status, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
        [topicId, ids[p.by], p.quote !== undefined ? postIds[p.quote] : null, p.text,
         p.deleted ? 'deleted' : 'published', created, updated],
      );
      const postId = pr[0]!.id;
      postIds.push(postId);
      if (p.by === 'bohdan') spamPosts.push(postId);
      if (p.deleted) continue;
      for (const v of voters) {
        if (v === p.by) continue;
        const r = rand.next().value as number;
        const value = p.by === 'bohdan' ? (r < 0.6 ? -1 : 0) : r < 0.35 ? 1 : r < 0.4 ? -1 : 0;
        if (value !== 0) {
          await client.query('INSERT INTO reactions (post_id, member_id, value) VALUES ($1, $2, $3)', [postId, ids[v], value]);
        }
      }
    }
  }

  // Open reports on the spam, so the moderation queue is not empty.
  for (const [i, postId] of spamPosts.entries()) {
    await client.query(`INSERT INTO reports (post_id, reporter_id, reason) VALUES ($1, $2, $3)`,
      [postId, ids[i === 0 ? 'sofiia' : 'iryna'], i === 0 ? 'Реклама в технічній темі' : 'Спам-посилання']);
  }
  await client.query(`INSERT INTO reports (post_id, reporter_id, reason) VALUES ($1, $2, 'Реклама')`,
    [spamPosts[0], ids.marko]);

  // What the moderators did to get here, as the audit log page would show it.
  const log = async (actor: string, action: string, target: string, details: object, daysAgo: number) =>
    client.query(
      `INSERT INTO audit_log (actor_id, action, target_type, target_id, details, created_at)
       VALUES ($1, $2, 'member', $3, $4, $5)`,
      [ids[actor], action, ids[target], JSON.stringify(details), new Date(now - daysAgo * day)],
    );
  await log('owner', 'member.role', 'olena', { from: 'member', to: 'admin' }, 35);
  await log('olena', 'member.role', 'taras', { from: 'member', to: 'moderator' }, 34);
  await log('taras', 'member.ban', 'bohdan', { days: 7, reason: 'спам у кількох темах' }, 1);
}

async function main() {
  const subdomain = process.argv[2] ?? 'demo';
  const { rows } = await pool.query<{ schema_name: string }>(
    `SELECT schema_name FROM public.tenants WHERE subdomain = $1 AND status = 'active'`,
    [subdomain],
  );
  const schema = rows[0]?.schema_name;
  if (!schema) throw new Error(`active forum "${subdomain}" not found`);

  const done = await withTenant(schema, async (client) => {
    const seeded = await client.query(`SELECT 1 FROM members WHERE email = 'olena@example.com'`);
    if (seeded.rowCount) return false;
    await seedForum(client);
    return true;
  });
  console.log(done
    ? `Seeded "${subdomain}". Demo members: ${MEMBERS.map((m) => `${m.key}@example.com (${m.role})`).join(', ')}; password: ${PASSWORD}`
    : `"${subdomain}" already has demo content, nothing to do.`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
