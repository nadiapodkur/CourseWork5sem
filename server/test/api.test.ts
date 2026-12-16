import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { pool } from '../src/db/pool.js';
import { migrateAll } from '../src/db/migrate.js';
import { MemoryMailer } from '../src/lib/mailer.js';

/**
 * Integration tests against a real PostgreSQL.
 * Run with:  TEST_DATABASE_URL=postgres://forum:change-me@localhost:5432/forum_test npm test -w server
 * The database is wiped before the run.
 */
const enabled = Boolean(process.env.TEST_DATABASE_URL);

describe.skipIf(!enabled)('API (integration)', () => {
  const mailer = new MemoryMailer();
  const app = createApp({ mailer });

  const lastLink = (kind: 'verify-email' | 'reset-password') => {
    const text = mailer.sent.at(-1)?.text ?? '';
    return new RegExp(`${kind}\\?token=([A-Za-z0-9_-]+)`).exec(text)?.[1] ?? '';
  };

  const refreshCookie = (res: request.Response) =>
    ([] as string[]).concat(res.headers['set-cookie'] ?? []).find((c) => c.startsWith('rt='))!.split(';')[0]!;

  beforeAll(async () => {
    const { rows } = await pool.query<{ nspname: string }>(
      "SELECT nspname FROM pg_namespace WHERE nspname LIKE 'tenant\\_%'",
    );
    for (const { nspname } of rows) await pool.query(`DROP SCHEMA "${nspname}" CASCADE`);
    await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public');
    await migrateAll();
  });

  afterAll(async () => {
    await pool.end();
  });

  let accessToken = '';
  let cookie = '';

  it('registers, sends a verification email and sets a refresh cookie', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ email: 'Owner@Example.com', password: 'secret123', displayName: 'Owner' })
      .expect(201);
    expect(res.body.user).toMatchObject({ email: 'owner@example.com', emailVerified: false });
    expect(res.body.user.password_hash).toBeUndefined();
    accessToken = res.body.accessToken;
    cookie = refreshCookie(res);
    expect(lastLink('verify-email')).not.toBe('');
  });

  it('rejects a duplicate email and a short password', async () => {
    await request(app)
      .post('/api/auth/register')
      .send({ email: 'owner@example.com', password: 'secret123', displayName: 'X' })
      .expect(409, { error: 'email_taken', message: 'email_taken' });
    await request(app)
      .post('/api/auth/register')
      .send({ email: 'x@example.com', password: '123', displayName: 'X' })
      .expect(400);
  });

  it('does not let an unverified owner create a forum', async () => {
    const res = await request(app)
      .post('/api/forums')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ name: 'Demo', subdomain: 'demo' })
      .expect(403);
    expect(res.body.error).toBe('email_not_verified');
  });

  it('verifies the email once', async () => {
    const token = lastLink('verify-email');
    await request(app).post('/api/auth/verify-email').send({ token }).expect(204);
    await request(app).post('/api/auth/verify-email').send({ token }).expect(400);
  });

  it('checks subdomain availability', async () => {
    const auth = { Authorization: `Bearer ${accessToken}` };
    const check = (s: string) =>
      request(app).get('/api/forums/subdomain-availability').query({ subdomain: s }).set(auth);
    expect((await check('demo')).body).toEqual({ available: true });
    expect((await check('admin')).body).toEqual({ available: false, reason: 'reserved' });
    expect((await check('a_b')).body).toEqual({ available: false, reason: 'invalid' });
  });

  it('provisions a forum with its own schema in under 60 s', async () => {
    const res = await request(app)
      .post('/api/forums')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ name: 'Demo forum', subdomain: 'demo' })
      .expect(201);
    expect(res.body.forum).toMatchObject({ subdomain: 'demo', status: 'active', planCode: 'free' });
    expect(res.body.durationMs).toBeLessThan(60_000);

    const { rows } = await pool.query<{ schema_name: string }>(
      "SELECT schema_name FROM public.tenants WHERE subdomain = 'demo'",
    );
    const schema = rows[0]!.schema_name;
    const members = await pool.query(`SELECT role FROM "${schema}".members`);
    expect(members.rows).toEqual([{ role: 'owner' }]);
  });

  it('refuses a taken subdomain and paid plans without payment', async () => {
    const auth = { Authorization: `Bearer ${accessToken}` };
    const taken = await request(app).post('/api/forums').set(auth).send({ name: 'Again', subdomain: 'demo' });
    expect(taken.status).toBe(409);
    expect(taken.body.error).toBe('subdomain_taken');
    const paid = await request(app)
      .post('/api/forums')
      .set(auth)
      .send({ name: 'Paid', subdomain: 'paid-one', planCode: 'pro' });
    expect(paid.status).toBe(402);
  });

  it('resolves the forum from the Host header and keeps platform routes off forum hosts', async () => {
    await request(app).get('/api/').set('Host', 'demo.localhost').expect(200, { name: 'forum-builder', tenant: 'demo' });
    await request(app).get('/api/').set('Host', 'missing.localhost').expect(404);
    await request(app).post('/api/auth/login').set('Host', 'demo.localhost').send({}).expect(404);
  });

  it('lists the starter section of a new forum, only on the forum host', async () => {
    const res = await request(app).get('/api/sections').set('Host', 'demo.localhost').expect(200);
    expect(res.body.sections).toHaveLength(1);
    expect(res.body.sections[0]).toMatchObject({
      title: 'Загальне обговорення',
      parentId: null,
      visibility: 'public',
    });
    // The platform domain has no forum, so there are no sections to list.
    await request(app).get('/api/sections').expect(400, { error: 'tenant_required' });
  });

  it('returns one section by id, 404 for an unknown id, 400 for a bad id', async () => {
    const host = { Host: 'demo.localhost' };
    const list = await request(app).get('/api/sections').set(host).expect(200);
    const id = list.body.sections[0].id;

    const one = await request(app).get(`/api/sections/${id}`).set(host).expect(200);
    expect(one.body.section.title).toBe('Загальне обговорення');

    await request(app).get('/api/sections/11111111-1111-4111-8111-111111111111').set(host).expect(404);
    await request(app).get('/api/sections/not-a-uuid').set(host).expect(400);
  });

  let ownerToken = '';

  it('signs forum members in and lets only admins create sections', async () => {
    const host = { Host: 'demo.localhost' };

    const owner = await request(app)
      .post('/api/members/login')
      .set(host)
      .send({ email: 'owner@example.com', password: 'secret123' })
      .expect(200);
    expect(owner.body.member.role).toBe('owner');
    ownerToken = owner.body.token;

    const member = await request(app)
      .post('/api/members/register')
      .set(host)
      .send({ email: 'member@example.com', password: 'secret123', displayName: 'Member' })
      .expect(201);
    expect(member.body.member.role).toBe('member');
    const memberAuth = { ...host, Authorization: `Bearer ${member.body.token}` };

    const me = await request(app)
      .get('/api/members/me')
      .set(memberAuth)
      .expect(200);
    expect(me.body.member.email).toBe('member@example.com');

    await request(app)
      .post('/api/sections')
      .set(host)
      .send({ title: 'By guest' })
      .expect(401);

    await request(app)
      .post('/api/sections')
      .set(memberAuth)
      .send({ title: 'By member' })
      .expect(403);

    const ownerAuth = { ...host, Authorization: `Bearer ${ownerToken}` };
    const created = await request(app)
      .post('/api/sections')
      .set(ownerAuth)
      .send({ title: 'By owner' })
      .expect(201);
    const id = created.body.section.id;
    await request(app).delete(`/api/sections/${id}`).set(memberAuth).expect(403);
    await request(app).delete(`/api/sections/${id}`).set(ownerAuth).expect(204);
  });

  it('creates sections at the end of their level and validates the body', async () => {
    const host = { Host: 'demo.localhost', Authorization: `Bearer ${ownerToken}` };

    const top = await request(app)
      .post('/api/sections')
      .set(host)
      .send({ title: '  Питання  ', description: 'Задавайте питання тут' })
      .expect(201);
    expect(top.body.section).toMatchObject({ title: 'Питання', position: 1, parentId: null, visibility: 'public' });

    const child = await request(app)
      .post('/api/sections')
      .set(host)
      .send({ title: 'Новачкам', parentId: top.body.section.id })
      .expect(201);
    expect(child.body.section).toMatchObject({ parentId: top.body.section.id, position: 0 });

    await request(app)
      .post('/api/sections')
      .set(host)
      .send({ title: 'x'})
      .expect(400);

    await request(app)
      .post('/api/sections')
      .set(host)
      .send({ title: 'Ok', visibility: 'secret' })
      .expect(400);

    const orphan = await request(app)
      .post('/api/sections')
      .set(host)
      .send({ title: 'Orphan', parentId: '11111111-1111-4111-8111-111111111111' })
      .expect(400);
    expect(orphan.body.error).toBe('parent_not_found');
  });

  it('updates only the fields that were sent', async () => {
    const host = { Host: 'demo.localhost', Authorization: `Bearer ${ownerToken}` };
    const created = await request(app)
      .post('/api/sections')
      .set(host)
      .send({ title: 'Old name', description: 'Description' })
      .expect(201);
    const id = created.body.section.id;

    const renamed = await request(app).patch(`/api/sections/${id}`).set(host).send({ title: 'New name' }).expect(200);
    expect(renamed.body.section).toMatchObject({ title: 'New name', description: 'Description', visibility: 'public' });

    const cleared = await request(app)
      .patch(`/api/sections/${id}`)
      .set(host)
      .send({ description: null, position: 5 })
      .expect(200);
    expect(cleared.body.section).toMatchObject({ title: 'New name', description: null, position: 5 });

    await request(app).patch(`/api/sections/${id}`).set(host).send({}).expect(400);
    await request(app).patch(`/api/sections/${id}`).set(host).send({ parentId: id }).expect(400);
    await request(app)
      .patch('/api/sections/11111111-1111-4111-8111-111111111111')
      .set(host)
      .send({ title: 'Ніхто' })
      .expect(404);
  });

  it('deletes only empty sections without subsections', async () => {
    const host = { Host: 'demo.localhost', Authorization: `Bearer ${ownerToken}` };
    const create = (body: object) =>
      request(app).post('/api/sections').set(host).send(body).expect(201);

    const parent = (await create({ title: 'Parent' })).body.section;
    const child = (await create({ title: 'Child', parentId: parent.id })).body.section;

    const hasChildren = (await request(app).delete(`/api/sections/${parent.id}`).set(host).expect(409));
    expect(hasChildren.body.error).toBe('section_has_children');

    const { rows } = await pool.query<{ schema_name: string }>(
    "SELECT schema_name FROM public.tenants WHERE subdomain = 'demo'",);
    const schema = rows[0]!.schema_name;
    await pool.query(
      `INSERT INTO "${schema}".topics (section_id, author_id, title)
      SELECT $1, id, 'Test theme' FROM "${schema}".members WHERE role = 'owner'`,
      [child.id],
    );
    const notEmpty = (await request(app).delete(`/api/sections/${child.id}`).set(host).expect(409));
    expect(notEmpty.body.error).toBe('section_not_empty');

    const empty = (await create({ title: 'Empty' })).body.section;
    await request(app).delete(`/api/sections/${empty.id}`).set(host).expect(204);
    await request(app).delete(`/api/sections/${empty.id}`).set(host).expect(404);
    await request(app).get(`/api/sections/${empty.id}`).set(host).expect(404);
  });

  it('lets members start topics with a first post and lists them pinned first', async () => {
    const host = { Host: 'demo.localhost' };
    const ownerAuth = { ...host, Authorization: `Bearer ${ownerToken}` };
    const member = await request(app)
      .post('/api/members/login')
      .set(host)
      .send({ email: 'member@example.com', password: 'secret123' })
      .expect(200);
    const memberAuth = { ...host, Authorization: `Bearer ${member.body.token}` };

    const section = (
      await request(app).post('/api/sections').set(ownerAuth).send({ title: 'Обговорення' }).expect(201)
    ).body.section;

    const first = await request(app)
      .post('/api/topics')
      .set(memberAuth)
      .send({ sectionId: section.id, title: '  Перша тема  ', body: 'Привіт усім!' })
      .expect(201);
    expect(first.body.topic).toMatchObject({
      sectionId: section.id,
      title: 'Перша тема',
      pinned: false,
      locked: false,
      author: { displayName: 'Member' },
      postCount: 1,
    });

    const second = (
      await request(app)
        .post('/api/topics')
        .set(ownerAuth)
        .send({ sectionId: section.id, title: 'Правила форуму', body: 'Будьте ввічливі.' })
        .expect(201)
    ).body.topic;

    // Pin the rules directly in the DB until the pin endpoint exists.
    const { rows } = await pool.query<{ schema_name: string }>(
      "SELECT schema_name FROM public.tenants WHERE subdomain = 'demo'",
    );
    await pool.query(`UPDATE "${rows[0]!.schema_name}".topics SET pinned = true WHERE id = $1`, [second.id]);

    const list = await request(app).get(`/api/topics?sectionId=${section.id}`).set(host).expect(200);
    expect(list.body.topics.map((t: { title: string }) => t.title)).toEqual(['Правила форуму', 'Перша тема']);

    const one = await request(app).get(`/api/topics/${first.body.topic.id}`).set(host).expect(200);
    expect(one.body.topic.title).toBe('Перша тема');

    await request(app)
      .post('/api/topics')
      .set(host)
      .send({ sectionId: section.id, title: 'Від гостя', body: 'Текст' })
      .expect(401);
    await request(app)
      .post('/api/topics')
      .set(memberAuth)
      .send({ sectionId: section.id, title: 'ab', body: '' })
      .expect(400);

    const unknown = '11111111-1111-4111-8111-111111111111';
    const noSection = await request(app)
      .post('/api/topics')
      .set(memberAuth)
      .send({ sectionId: unknown, title: 'Нікуди', body: 'Текст' })
      .expect(404);
    expect(noSection.body.error).toBe('section_not_found');
    await request(app).get(`/api/topics?sectionId=${unknown}`).set(host).expect(404);
    await request(app).get('/api/topics?sectionId=abc').set(host).expect(400);
    await request(app).get('/api/topics').set(host).expect(400);
    await request(app).get(`/api/topics/${unknown}`).set(host).expect(404);
  });

  it('lets the author rename and delete their topic, and moderators do the rest', async () => {
    const host = { Host: 'demo.localhost' };
    const ownerAuth = { ...host, Authorization: `Bearer ${ownerToken}` };
    const login = async (email: string) =>
      (await request(app).post('/api/members/login').set(host).send({ email, password: 'secret123' }).expect(200))
        .body.token as string;
    const authorAuth = { ...host, Authorization: `Bearer ${await login('member@example.com')}` };
    const stranger = await request(app)
      .post('/api/members/register')
      .set(host)
      .send({ email: 'stranger@example.com', password: 'secret123', displayName: 'Stranger' })
      .expect(201);
    const strangerAuth = { ...host, Authorization: `Bearer ${stranger.body.token}` };

    const section = (
      await request(app).post('/api/sections').set(ownerAuth).send({ title: 'Права на теми' }).expect(201)
    ).body.section;
    const newTopic = async (title: string) =>
      (
        await request(app)
          .post('/api/topics')
          .set(authorAuth)
          .send({ sectionId: section.id, title, body: 'Текст' })
          .expect(201)
      ).body.topic as { id: string };

    // Rename: author yes, stranger no, empty body is 400.
    const topic = await newTopic('Стара назва');
    const url = `/api/topics/${topic.id}`;
    const renamed = await request(app).patch(url).set(authorAuth).send({ title: 'Нова назва' }).expect(200);
    expect(renamed.body.topic).toMatchObject({ title: 'Нова назва', postCount: 1 });
    expect((await request(app).patch(url).set(strangerAuth).send({ title: 'Чужа' }).expect(403)).body.error).toBe(
      'forbidden',
    );
    await request(app).patch(url).set(authorAuth).send({}).expect(400);
    await request(app).patch(url).set(host).send({ title: 'Гість' }).expect(401);

    // Pin / lock: moderator-only, even unpinning with `false`.
    await request(app).patch(url).set(authorAuth).send({ pinned: true }).expect(403);
    await request(app).patch(url).set(authorAuth).send({ pinned: false }).expect(403);
    const locked = await request(app).patch(url).set(ownerAuth).send({ pinned: true, locked: true }).expect(200);
    expect(locked.body.topic).toMatchObject({ pinned: true, locked: true });

    // A locked topic: the author can no longer rename it, a moderator still can.
    const lockedErr = await request(app).patch(url).set(authorAuth).send({ title: 'Ще раз' }).expect(403);
    expect(lockedErr.body.error).toBe('topic_locked');
    await request(app).patch(url).set(ownerAuth).send({ title: 'Перейменував модератор' }).expect(200);

    // Delete: the author only while nobody replied; moderators always.
    const lonely = await newTopic('Без відповідей');
    await request(app).delete(`/api/topics/${lonely.id}`).set(strangerAuth).expect(403);
    await request(app).delete(`/api/topics/${lonely.id}`).set(authorAuth).expect(204);
    await request(app).get(`/api/topics/${lonely.id}`).set(host).expect(404);

    const busy = await newTopic('З відповіддю');
    const { rows } = await pool.query<{ schema_name: string }>(
      "SELECT schema_name FROM public.tenants WHERE subdomain = 'demo'",
    );
    const schema = rows[0]!.schema_name;
    // A reply from the stranger, inserted directly until the posts API exists.
    await pool.query(
      `INSERT INTO "${schema}".posts (topic_id, author_id, body)
       SELECT $1, id, 'Відповідь' FROM "${schema}".members WHERE email = 'stranger@example.com'`,
      [busy.id],
    );
    const hasReplies = await request(app).delete(`/api/topics/${busy.id}`).set(authorAuth).expect(409);
    expect(hasReplies.body.error).toBe('topic_has_replies');
    await request(app).delete(`/api/topics/${busy.id}`).set(ownerAuth).expect(204);
    const left = await pool.query(`SELECT 1 FROM "${schema}".posts WHERE topic_id = $1`, [busy.id]);
    expect(left.rowCount).toBe(0);

    await request(app).delete('/api/topics/11111111-1111-4111-8111-111111111111').set(ownerAuth).expect(404);
  });

  it('pages posts, respects locked topics and soft-deletes replies', async () => {
    const host = { Host: 'demo.localhost' };
    const ownerAuth = { ...host, Authorization: `Bearer ${ownerToken}` };
    const login = async (email: string) =>
      (await request(app).post('/api/members/login').set(host).send({ email, password: 'secret123' }).expect(200))
        .body.token as string;
    const memberAuth = { ...host, Authorization: `Bearer ${await login('member@example.com')}` };
    const strangerAuth = { ...host, Authorization: `Bearer ${await login('stranger@example.com')}` };

    const section = (
      await request(app).post('/api/sections').set(ownerAuth).send({ title: 'Пости' }).expect(201)
    ).body.section;
    const topic = (
      await request(app)
        .post('/api/topics')
        .set(memberAuth)
        .send({ sectionId: section.id, title: 'Довга тема', body: 'Перший пост' })
        .expect(201)
    ).body.topic;
    const reply = (body: string, auth = memberAuth, extra: object = {}) =>
      request(app).post('/api/posts').set(auth).send({ topicId: topic.id, body, ...extra });

    // 21 replies + the first post = 22 posts -> page 1 has 20, page 2 has 2.
    const firstReply = (await reply('Відповідь 1').expect(201)).body.post;
    expect(firstReply).toMatchObject({ topicId: topic.id, body: 'Відповідь 1', author: { displayName: 'Member' } });
    for (let i = 2; i <= 21; i++) await reply(`Відповідь ${i}`).expect(201);

    const page1 = await request(app).get(`/api/posts?topicId=${topic.id}`).set(host).expect(200);
    expect(page1.body).toMatchObject({ page: 1, pageSize: 20, total: 22 });
    expect(page1.body.posts).toHaveLength(20);
    expect(page1.body.posts[0].body).toBe('Перший пост');
    const page2 = await request(app).get(`/api/posts?topicId=${topic.id}&page=2`).set(host).expect(200);
    expect(page2.body.posts.map((p: { body: string }) => p.body)).toEqual(['Відповідь 20', 'Відповідь 21']);
    await request(app).get(`/api/posts?topicId=${topic.id}&page=0`).set(host).expect(400);
    await request(app).get('/api/posts?topicId=11111111-1111-4111-8111-111111111111').set(host).expect(404);

    // Quotes must point at a post of the same topic.
    const quoted = await reply('Цитую', memberAuth, { quoteOf: firstReply.id }).expect(201);
    expect(quoted.body.post.quoteOf).toBe(firstReply.id);
    const badQuote = await reply('Нема', memberAuth, { quoteOf: '11111111-1111-4111-8111-111111111111' }).expect(400);
    expect(badQuote.body.error).toBe('quote_not_found');
    await request(app).post('/api/posts').set(host).send({ topicId: topic.id, body: 'Гість' }).expect(401);

    // Edit: the author yes, a stranger no.
    const edited = await request(app)
      .patch(`/api/posts/${firstReply.id}`)
      .set(memberAuth)
      .send({ body: 'Виправлено' })
      .expect(200);
    expect(edited.body.post.body).toBe('Виправлено');
    expect(edited.body.post.updatedAt > firstReply.updatedAt).toBe(true);
    await request(app).patch(`/api/posts/${firstReply.id}`).set(strangerAuth).send({ body: 'Чуже' }).expect(403);

    // Delete: soft, never the first post, gone from the list and the counters.
    const first = page1.body.posts[0];
    const startErr = await request(app).delete(`/api/posts/${first.id}`).set(memberAuth).expect(409);
    expect(startErr.body.error).toBe('post_is_topic_start');
    await request(app).delete(`/api/posts/${firstReply.id}`).set(strangerAuth).expect(403);
    await request(app).delete(`/api/posts/${firstReply.id}`).set(memberAuth).expect(204);
    await request(app).delete(`/api/posts/${firstReply.id}`).set(memberAuth).expect(404);
    const afterDelete = await request(app).get(`/api/posts?topicId=${topic.id}`).set(host).expect(200);
    expect(afterDelete.body.total).toBe(22); // 23 posts minus the deleted one
    const topicAfter = await request(app).get(`/api/topics/${topic.id}`).set(host).expect(200);
    expect(topicAfter.body.topic.postCount).toBe(22);

    // Locked topic: members can neither reply nor edit, moderators can.
    await request(app).patch(`/api/topics/${topic.id}`).set(ownerAuth).send({ locked: true }).expect(200);
    expect((await reply('Запізно').expect(403)).body.error).toBe('topic_locked');
    await request(app).patch(`/api/posts/${quoted.body.post.id}`).set(memberAuth).send({ body: 'Ні' }).expect(403);
    await reply('Модератор може', ownerAuth).expect(201);
  });

  it('moderates members: roles and bans apply at once and only downwards', async () => {
    const host = { Host: 'demo.localhost' };
    const ownerAuth = { ...host, Authorization: `Bearer ${ownerToken}` };
    const login = (email: string) =>
      request(app).post('/api/members/login').set(host).send({ email, password: 'secret123' });
    const auth = async (email: string) => ({
      ...host,
      Authorization: `Bearer ${(await login(email).expect(200)).body.token}`,
    });
    const memberAuth = await auth('member@example.com');
    const strangerAuth = await auth('stranger@example.com');

    const list = await request(app).get('/api/members').set(ownerAuth).expect(200);
    const byEmail = (email: string) =>
      list.body.members.find((m: { email: string }) => m.email === email) as { id: string; role: string };
    const owner = byEmail('owner@example.com');
    const member = byEmail('member@example.com');
    const stranger = byEmail('stranger@example.com');
    expect(member.role).toBe('member');
    await request(app).get('/api/members').set(memberAuth).expect(403);

    // Promote: the member's *old* token immediately carries the new role (read from the DB).
    const promoted = await request(app)
      .patch(`/api/members/${member.id}/role`)
      .set(ownerAuth)
      .send({ role: 'moderator' })
      .expect(200);
    expect(promoted.body.member.role).toBe('moderator');
    await request(app).get('/api/members').set(memberAuth).expect(200);

    // Moderators may not change roles, nor ban someone of their own rank or above, nor themselves.
    await request(app).patch(`/api/members/${stranger.id}/role`).set(memberAuth).send({ role: 'moderator' }).expect(403);
    await request(app).post(`/api/members/${owner.id}/ban`).set(memberAuth).send({ days: 1 }).expect(403);
    await request(app).post(`/api/members/${member.id}/ban`).set(memberAuth).send({ days: 1 }).expect(403);
    await request(app).patch(`/api/members/${owner.id}/role`).set(ownerAuth).send({ role: 'member' }).expect(403);
    await request(app).patch(`/api/members/${member.id}/role`).set(ownerAuth).send({ role: 'owner' }).expect(400);
    await request(app).post(`/api/members/${stranger.id}/ban`).set(memberAuth).send({ days: 0 }).expect(400);
    await request(app)
      .post('/api/members/11111111-1111-4111-8111-111111111111/ban')
      .set(memberAuth)
      .send({ days: 1 })
      .expect(404);

    // Ban: the stranger's live token stops working for actions at once, and so does signing in.
    const banned = await request(app)
      .post(`/api/members/${stranger.id}/ban`)
      .set(memberAuth)
      .send({ days: 7, reason: 'спам' })
      .expect(200);
    expect(new Date(banned.body.member.bannedUntil).getTime()).toBeGreaterThan(Date.now());
    const blocked = await request(app).get('/api/members/me').set(strangerAuth).expect(403);
    expect(blocked.body.error).toBe('banned');
    await request(app).get('/api/sections').set(strangerAuth).expect(200); // reading still works
    expect((await login('stranger@example.com').expect(403)).body.error).toBe('banned');

    await request(app).delete(`/api/members/${stranger.id}/ban`).set(memberAuth).expect(200);
    await login('stranger@example.com').expect(200);

    // Every action above is in the audit log, oldest first.
    const { rows } = await pool.query<{ schema_name: string }>(
      "SELECT schema_name FROM public.tenants WHERE subdomain = 'demo'",
    );
    const log = await pool.query<{ action: string; details: Record<string, unknown> }>(
      `SELECT action, details FROM "${rows[0]!.schema_name}".audit_log ORDER BY id`,
    );
    expect(log.rows.map((r) => r.action)).toEqual(['member.role', 'member.ban', 'member.unban']);
    expect(log.rows[0]!.details).toEqual({ from: 'member', to: 'moderator' });
    expect(log.rows[1]!.details).toEqual({ days: 7, reason: 'спам' });

    // Put the member back so later tests see the original roles.
    await request(app).patch(`/api/members/${member.id}/role`).set(ownerAuth).send({ role: 'member' }).expect(200);
  });

  it('files reports once per member and lets moderators dismiss them or remove the post', async () => {
    const host = { Host: 'demo.localhost' };
    const ownerAuth = { ...host, Authorization: `Bearer ${ownerToken}` };
    const auth = async (email: string) => ({
      ...host,
      Authorization: `Bearer ${
        (await request(app).post('/api/members/login').set(host).send({ email, password: 'secret123' }).expect(200))
          .body.token
      }`,
    });
    const memberAuth = await auth('member@example.com');
    const strangerAuth = await auth('stranger@example.com');

    const section = (await request(app).post('/api/sections').set(ownerAuth).send({ title: 'Скарги' }).expect(201))
      .body.section;
    const topic = (
      await request(app)
        .post('/api/topics')
        .set(memberAuth)
        .send({ sectionId: section.id, title: 'Тема зі скаргами', body: 'Початок' })
        .expect(201)
    ).body.topic;
    const reply = async (body: string) =>
      (await request(app).post('/api/posts').set(strangerAuth).send({ topicId: topic.id, body }).expect(201)).body
        .post as { id: string };
    const spam = await reply('Купуйте!');
    const rude = await reply('Грубість');
    const report = (auth: object, postId: string, reason = 'Порушує правила') =>
      request(app).post('/api/reports').set(auth).send({ postId, reason });

    // One open report per member and post; anyone else may still report it.
    await report(memberAuth, spam.id).expect(201);
    expect((await report(memberAuth, spam.id).expect(409)).body.error).toBe('already_reported');
    await report(ownerAuth, spam.id).expect(201);
    await report(memberAuth, rude.id, 'Образи').expect(201);
    await report(memberAuth, rude.id, 'ok').expect(400);
    await report(host, rude.id).expect(401);

    // The queue: moderators only, oldest first, with the post and its topic.
    await request(app).get('/api/reports').set(memberAuth).expect(403);
    const queue = (await request(app).get('/api/reports').set(ownerAuth).expect(200)).body.reports;
    expect(queue).toHaveLength(3);
    expect(queue[0]).toMatchObject({
      reason: 'Порушує правила',
      status: 'open',
      reporter: { displayName: 'Member' },
      post: { id: spam.id, body: 'Купуйте!', author: { displayName: 'Stranger' }, topic: { title: 'Тема зі скаргами' } },
    });
    const resolve = (id: string, action: string) =>
      request(app).post(`/api/reports/${id}/resolve`).set(ownerAuth).send({ action });

    // Dismiss keeps the post; a closed report can't be resolved again.
    const rudeReport = queue.find((r: { post: { id: string } }) => r.post.id === rude.id);
    await resolve(rudeReport.id, 'dismiss').expect(204);
    expect((await resolve(rudeReport.id, 'dismiss').expect(409)).body.error).toBe('report_closed');
    await request(app).get(`/api/posts?topicId=${topic.id}`).set(host).expect(200);

    // Removing the post closes both of its reports and hides it from the topic.
    await resolve(queue[0].id, 'delete_post').expect(204);
    const posts = (await request(app).get(`/api/posts?topicId=${topic.id}`).set(host).expect(200)).body.posts;
    expect(posts.map((p: { id: string }) => p.id)).not.toContain(spam.id);
    expect((await request(app).get('/api/reports').set(ownerAuth).expect(200)).body.reports).toHaveLength(0);
    const resolved = (await request(app).get('/api/reports?status=resolved').set(ownerAuth).expect(200)).body.reports;
    expect(resolved).toHaveLength(2);
    expect((await report(memberAuth, spam.id).expect(404)).body.error).toBe('post_not_found');

    // The topic's first post can't be removed through a report.
    const firstId = posts[0].id;
    await report(strangerAuth, firstId).expect(201);
    const firstReport = (await request(app).get('/api/reports').set(ownerAuth).expect(200)).body.reports[0];
    expect((await resolve(firstReport.id, 'delete_post').expect(409)).body.error).toBe('post_is_topic_start');
    await resolve(firstReport.id, 'dismiss').expect(204);
  });

  it('keeps one reaction per member and post and shows each viewer their own', async () => {
    const host = { Host: 'demo.localhost' };
    const ownerAuth = { ...host, Authorization: `Bearer ${ownerToken}` };
    const auth = async (email: string) => ({
      ...host,
      Authorization: `Bearer ${
        (await request(app).post('/api/members/login').set(host).send({ email, password: 'secret123' }).expect(200))
          .body.token
      }`,
    });
    const memberAuth = await auth('member@example.com');
    const strangerAuth = await auth('stranger@example.com');

    const section = (await request(app).post('/api/sections').set(ownerAuth).send({ title: 'Реакції' }).expect(201))
      .body.section;
    const topic = (
      await request(app)
        .post('/api/topics')
        .set(memberAuth)
        .send({ sectionId: section.id, title: 'Оцініть', body: 'Що скажете?' })
        .expect(201)
    ).body.topic;
    const posts = async (as: object) =>
      (await request(app).get(`/api/posts?topicId=${topic.id}`).set(as).expect(200)).body.posts;
    const postId = (await posts(host))[0].id;
    const react = (as: object, value?: number) =>
      value === undefined
        ? request(app).delete(`/api/posts/${postId}/reaction`).set(as)
        : request(app).put(`/api/posts/${postId}/reaction`).set(as).send({ value });

    expect((await posts(host))[0]).toMatchObject({ likes: 0, dislikes: 0, myReaction: null });
    expect((await react(strangerAuth, 1).expect(200)).body).toEqual({ likes: 1, dislikes: 0, myReaction: 1 });
    expect((await react(ownerAuth, 1).expect(200)).body).toEqual({ likes: 2, dislikes: 0, myReaction: 1 });
    // A second click with another value changes the reaction instead of adding one.
    expect((await react(strangerAuth, -1).expect(200)).body).toEqual({ likes: 1, dislikes: 1, myReaction: -1 });

    expect((await posts(strangerAuth))[0]).toMatchObject({ likes: 1, dislikes: 1, myReaction: -1 });
    expect((await posts(ownerAuth))[0]).toMatchObject({ likes: 1, dislikes: 1, myReaction: 1 });
    expect((await posts(host))[0]).toMatchObject({ likes: 1, dislikes: 1, myReaction: null });

    expect((await react(strangerAuth).expect(200)).body).toEqual({ likes: 1, dislikes: 0, myReaction: null });
    expect((await react(memberAuth, 1).expect(403)).body.error).toBe('own_post');
    await react(strangerAuth, 2).expect(400);
    await react(host, 1).expect(401);
  });

  it('finds published posts by words and phrases, best matches first', async () => {
    const host = { Host: 'demo.localhost' };
    const ownerAuth = { ...host, Authorization: `Bearer ${ownerToken}` };
    const search = (q: string) => request(app).get('/api/search').query({ q }).set(host);

    const section = (await request(app).post('/api/sections').set(ownerAuth).send({ title: 'Пошук' }).expect(201))
      .body.section;
    const topic = (
      await request(app)
        .post('/api/topics')
        .set(ownerAuth)
        .send({ sectionId: section.id, title: 'Як налаштувати тему', body: 'Шукаю зебру: зебра зебра зебра.' })
        .expect(201)
    ).body.topic;
    const reply = async (body: string) =>
      (await request(app).post('/api/posts').set(ownerAuth).send({ topicId: topic.id, body }).expect(201)).body
        .post as { id: string };
    await reply('Одна зебра і жирафа в одному реченні.');
    const hidden = await reply('Ця зебра буде видалена.');
    await request(app).delete(`/api/posts/${hidden.id}`).set(ownerAuth).expect(204);

    // Ranking: the post that mentions the word four times comes first; deleted posts never show.
    const zebra = (await search('зебра').expect(200)).body;
    expect(zebra).toMatchObject({ page: 1, pageSize: 20, total: 2 });
    expect(zebra.hits).toHaveLength(2);
    expect(zebra.hits[0]).toMatchObject({ topic: { id: topic.id, title: 'Як налаштувати тему' } });
    expect(zebra.hits[0].snippet).toContain('⟦зебра⟧');
    expect(zebra.hits.map((h: { postId: string }) => h.postId)).not.toContain(hidden.id);

    // Web-search syntax: both words (AND), an exact phrase, and an excluded word.
    expect((await search('зебра жирафа').expect(200)).body.total).toBe(1);
    expect((await search('"одному реченні"').expect(200)).body.total).toBe(1);
    expect((await search('зебра -жирафа').expect(200)).body.total).toBe(1);
    expect((await search('бегемот').expect(200)).body.total).toBe(0);

    // Topic titles and sections are searched too, with the matched word marked.
    const byTitle = (await search('налаштувати').expect(200)).body;
    expect(byTitle.total).toBe(0);
    expect(byTitle.topics).toEqual([
      { id: topic.id, title: 'Як ⟦налаштувати⟧ тему', section: { id: section.id, title: 'Пошук' }, postCount: 2 },
    ]);
    const bySection = (await search('пошук').expect(200)).body;
    expect(bySection.sections).toEqual([{ id: section.id, title: '⟦Пошук⟧', description: null }]);
    expect(zebra.topics).toEqual([]);
    // By author: alone (newest first, plain snippets), together with text, and literally.
    const { rows: schemaRows } = await pool.query<{ schema_name: string }>(
      "SELECT schema_name FROM public.tenants WHERE subdomain = 'demo'",
    );
    const strangerPosts = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM "${schemaRows[0]!.schema_name}".posts p
         JOIN "${schemaRows[0]!.schema_name}".members m ON m.id = p.author_id
        WHERE m.display_name = 'Stranger' AND p.status = 'published'`,
    );
    const byAuthor = (await request(app).get('/api/search').query({ author: 'strang' }).set(host).expect(200)).body;
    expect(byAuthor.total).toBe(strangerPosts.rows[0]!.n);
    expect(byAuthor.sections).toEqual([]);
    expect(byAuthor.hits.every((h: { author: { displayName: string } }) => h.author.displayName === 'Stranger')).toBe(true);
    const dates = byAuthor.hits.map((h: { createdAt: string }) => h.createdAt);
    expect(dates).toEqual([...dates].sort().reverse());
    expect(byAuthor.hits[0].snippet).not.toContain('⟦');
    const memberTopics = (await request(app).get('/api/search').query({ author: 'Member' }).set(host).expect(200)).body;
    expect(memberTopics.topics.length).toBeGreaterThan(0);
    const both = (await request(app).get('/api/search').query({ q: 'зебра', author: 'Owner' }).set(host).expect(200)).body;
    expect(both.total).toBe(2);
    expect((await request(app).get('/api/search').query({ q: 'зебра', author: 'Member' }).set(host).expect(200)).body.total).toBe(0);
    expect((await request(app).get('/api/search').query({ author: '%%' }).set(host).expect(200)).body.total).toBe(0);
    await request(app).get('/api/search').query({ q: '', author: '' }).set(host).expect(400);

    // Sections and topics come only with the first page of posts.
    const page2 = (await request(app).get('/api/search').query({ q: 'пошук', page: 2 }).set(host).expect(200)).body;
    expect(page2).toMatchObject({ sections: [], topics: [], page: 2 });

    await search('я').expect(400);
    await request(app).get('/api/search').set(host).expect(400);
    // The platform host has no forum to search in.
    await request(app).get('/api/search').query({ q: 'зебра' }).expect(400, { error: 'tenant_required' });
  });

  it('shows the audit log to admins only, newest first, with names', async () => {
    const host = { Host: 'demo.localhost' };
    const ownerAuth = { ...host, Authorization: `Bearer ${ownerToken}` };
    const member = await request(app)
      .post('/api/members/login')
      .set(host)
      .send({ email: 'member@example.com', password: 'secret123' })
      .expect(200);

    await request(app).get('/api/audit').set(host).expect(401);
    await request(app).get('/api/audit').set({ ...host, Authorization: `Bearer ${member.body.token}` }).expect(403);

    const log = (await request(app).get('/api/audit').set(ownerAuth).expect(200)).body;
    expect(log).toMatchObject({ page: 1, pageSize: 50 });
    const actions = log.entries.map((e: { action: string }) => e.action);
    expect(log.total).toBe(actions.length);
    // Earlier tests: role up, ban, unban, role down; then three report decisions.
    expect([...actions].reverse()).toEqual([
      'member.role', 'member.ban', 'member.unban', 'member.role',
      'report.dismiss', 'post.delete', 'report.dismiss',
    ]);
    const ban = log.entries.find((e: { action: string }) => e.action === 'member.ban');
    expect(ban).toMatchObject({
      actor: { displayName: 'Member' },
      target: { type: 'member', displayName: 'Stranger' },
      details: { days: 7, reason: 'спам' },
    });
    await request(app).get('/api/audit?page=0').set(ownerAuth).expect(400);
  });

  it('shows forum stats to its owner only and lists forums in the public catalog', async () => {
    const owner = { Authorization: `Bearer ${accessToken}` };
    const forumId = (await request(app).get('/api/forums').set(owner).expect(200)).body.forums[0].id as string;

    const stats = (await request(app).get(`/api/forums/${forumId}/stats`).set(owner).expect(200)).body;
    expect(stats.forum).toMatchObject({ id: forumId, subdomain: 'demo' });
    expect(stats.days).toBe(30);
    expect(stats.activity).toHaveLength(30);
    const today = stats.activity.at(-1);
    expect(today.date).toBe(new Date().toISOString().slice(0, 10));
    // Everything in the test database was created today.
    expect(today.posts).toBe(stats.totals.posts);
    expect(today.members).toBe(stats.totals.members);
    expect(stats.totals).toMatchObject({ members: 3, openReports: 0, bannedMembers: 0 });
    expect(stats.topMembers[0].displayName).toBe('Member');
    expect(stats.topSections.length).toBeGreaterThan(0);

    const week = (await request(app).get(`/api/forums/${forumId}/stats?days=7`).set(owner).expect(200)).body;
    expect(week.activity).toHaveLength(7);
    await request(app).get(`/api/forums/${forumId}/stats?days=5`).set(owner).expect(400);
    await request(app).get(`/api/forums/${forumId}/stats`).expect(401);

    // Another owner gets 404, not 403: other owners' forum ids are not confirmed.
    const other = await request(app)
      .post('/api/auth/register')
      .send({ email: 'other-owner@example.com', password: 'secret123', displayName: 'Other' })
      .expect(201);
    await request(app)
      .get(`/api/forums/${forumId}/stats`)
      .set('Authorization', `Bearer ${other.body.accessToken}`)
      .expect(404);

    // The same numbers inside the forum, for its admins and owner only.
    const forumHost = { Host: 'demo.localhost' };
    const inside = (await request(app)
      .get('/api/stats')
      .set({ ...forumHost, Authorization: `Bearer ${ownerToken}` })
      .expect(200)).body;
    expect(inside.totals).toEqual(stats.totals);
    expect(inside.forum.subdomain).toBe('demo');
    const memberLogin = await request(app)
      .post('/api/members/login')
      .set(forumHost)
      .send({ email: 'member@example.com', password: 'secret123' })
      .expect(200);
    await request(app)
      .get('/api/stats')
      .set({ ...forumHost, Authorization: `Bearer ${memberLogin.body.token}` })
      .expect(403);
    await request(app).get('/api/stats').set(forumHost).expect(401);

    const catalog = (await request(app).get('/api/catalog').expect(200)).body.forums;
    expect(catalog).toEqual([expect.objectContaining({ name: 'Demo forum', subdomain: 'demo' })]);
    await request(app).get('/api/catalog').set('Host', 'demo.localhost').expect(404);
  });

  it('lets moderators change only posts of lower roles and logs every such change', async () => {
    const host = { Host: 'demo.localhost' };
    const ownerAuth = { ...host, Authorization: `Bearer ${ownerToken}` };
    const login = async (email: string) =>
      (await request(app).post('/api/members/login').set(host).send({ email, password: 'secret123' }).expect(200))
        .body.token as string;
    const memberAuth = { ...host, Authorization: `Bearer ${await login('member@example.com')}` };
    const mod = await request(app)
      .post('/api/members/register')
      .set(host)
      .send({ email: 'mod@example.com', password: 'secret123', displayName: 'Mod' })
      .expect(201);
    await request(app).patch(`/api/members/${mod.body.member.id}/role`).set(ownerAuth).send({ role: 'moderator' }).expect(200);
    const modAuth = { ...host, Authorization: `Bearer ${mod.body.token}` };

    const section = (await request(app).post('/api/sections').set(ownerAuth).send({ title: 'Ранги' }).expect(201))
      .body.section;
    const topic = (
      await request(app).post('/api/topics').set(memberAuth).send({ sectionId: section.id, title: 'Тема', body: 'Старт' })
        .expect(201)
    ).body.topic;
    const reply = async (auth: object, body: string) =>
      (await request(app).post('/api/posts').set(auth).send({ topicId: topic.id, body }).expect(201)).body.post;
    const memberPost = await reply(memberAuth, 'Від учасника');
    const ownerPost = await reply(ownerAuth, 'Від власника');
    const modPost = await reply(modAuth, 'Від модератора');
    expect(memberPost.author.role).toBe('member');
    expect(ownerPost.author.role).toBe('owner');

    const auditCount = async () => (await request(app).get('/api/audit').set(ownerAuth).expect(200)).body.total as number;
    const before = await auditCount();

    // Own posts: no log entry.
    await request(app).patch(`/api/posts/${memberPost.id}`).set(memberAuth).send({ body: 'Сам виправив' }).expect(200);
    await request(app).patch(`/api/posts/${modPost.id}`).set(modAuth).send({ body: 'Своє' }).expect(200);
    expect(await auditCount()).toBe(before);

    // Higher or equal roles are off limits, for edits and deletes alike.
    await request(app).patch(`/api/posts/${ownerPost.id}`).set(modAuth).send({ body: 'Чуже' }).expect(403);
    await request(app).delete(`/api/posts/${ownerPost.id}`).set(modAuth).expect(403);

    // A lower role: allowed, and each change is logged with the author's name.
    await request(app).patch(`/api/posts/${memberPost.id}`).set(modAuth).send({ body: 'Прибрав образу' }).expect(200);
    await request(app).delete(`/api/posts/${memberPost.id}`).set(modAuth).expect(204);
    // The owner outranks the moderator, so the owner may change the moderator's post.
    await request(app).patch(`/api/posts/${modPost.id}`).set(ownerAuth).send({ body: 'Власник' }).expect(200);

    const log = (await request(app).get('/api/audit').set(ownerAuth).expect(200)).body;
    expect(log.total).toBe(before + 3);
    expect(log.entries.slice(0, 3)).toMatchObject([
      { action: 'post.edit', actor: { displayName: 'Owner' }, target: { type: 'post', id: modPost.id },
        details: { authorName: 'Mod', topicId: topic.id } },
      { action: 'post.delete', actor: { displayName: 'Mod' }, target: { id: memberPost.id }, details: { authorName: 'Member' } },
      { action: 'post.edit', actor: { displayName: 'Mod' }, target: { id: memberPost.id }, details: { authorName: 'Member' } },
    ]);
  });

  it('rotates refresh tokens and revokes everything on reuse', async () => {
    const first = await request(app).post('/api/auth/refresh').set('Cookie', cookie).expect(200);
    const second = refreshCookie(first);
    await request(app).post('/api/auth/refresh').set('Cookie', cookie).expect(401);
    await request(app).post('/api/auth/refresh').set('Cookie', second).expect(401);
  });

  it('resets the password and signs out other sessions', async () => {
    const login = await request(app)
      .post('/api/auth/login')
      .send({ email: 'owner@example.com', password: 'secret123' })
      .expect(200);
    const session = refreshCookie(login);

    await request(app).post('/api/auth/forgot-password').send({ email: 'nobody@example.com' }).expect(204);
    await request(app).post('/api/auth/forgot-password').send({ email: 'owner@example.com' }).expect(204);
    await request(app)
      .post('/api/auth/reset-password')
      .send({ token: lastLink('reset-password'), password: 'newsecret1' })
      .expect(204);

    await request(app).post('/api/auth/refresh').set('Cookie', session).expect(401);
    await request(app).post('/api/auth/login').send({ email: 'owner@example.com', password: 'secret123' }).expect(401);
    await request(app).post('/api/auth/login').send({ email: 'owner@example.com', password: 'newsecret1' }).expect(200);
  });

  it('limits admin endpoints to platform admins', async () => {
    await request(app).get('/api/admin/forums').expect(401);
    await request(app).get('/api/admin/forums').set('Authorization', `Bearer ${accessToken}`).expect(403);

    await pool.query("UPDATE public.platform_users SET role = 'platform_admin' WHERE email = 'owner@example.com'");
    const login = await request(app)
      .post('/api/auth/login')
      .send({ email: 'owner@example.com', password: 'newsecret1' });
    const admin = { Authorization: `Bearer ${login.body.accessToken}` };

    const list = await request(app).get('/api/admin/forums').set(admin).expect(200);
    const id = list.body.forums[0].id;
    await request(app).post(`/api/admin/forums/${id}/block`).set(admin).expect(200);
    await request(app).get('/api/').set('Host', 'demo.localhost').expect(403);
    await request(app).post(`/api/admin/forums/${id}/unblock`).set(admin).expect(200);
    await request(app).get('/api/').set('Host', 'demo.localhost').expect(200);
  });
});
