import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, type Section, type Topic } from '../api';
import { useMember } from '../auth/MemberProvider';
import { Field, FormError, TextAreaField, useErrorMessage, useSubmit } from '../components/Form';
import { useI18n } from '../i18n/I18nProvider';

/** One section (demo.localhost/sections/:id): its topics and a "new topic" form. */
export function SectionPage() {
  const { id = '' } = useParams();
  const { t, lang } = useI18n();
  const { member } = useMember();
  const toMessage = useErrorMessage();
  const [section, setSection] = useState<Section | null>(null);
  const [topics, setTopics] = useState<Topic[] | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    setSection(null);
    setTopics(null);
    setErr(null);
    // Both requests run in parallel; the page waits for both.
    Promise.all([
      api<{ section: Section }>(`/api/sections/${id}`),
      api<{ topics: Topic[] }>(`/api/topics?sectionId=${id}`),
    ])
      .then(([s, list]) => {
        setSection(s.section);
        setTopics(list.topics);
      })
      .catch((e: unknown) => setErr(toMessage(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  if (err) {
    return (
      <section className="stack">
        <FormError message={err} />
        <Link to="/">{t('topics.back')}</Link>
      </section>
    );
  }
  if (!section || !topics) return <p className="muted" role="status">{t('status.loading')}</p>;

  return (
    <section className="stack">
      <Link to="/" className="small">{t('topics.back')}</Link>
      <div>
        <h1>{section.title}</h1>
        {section.description && <p className="muted">{section.description}</p>}
      </div>

      {topics.length === 0 ? (
        <p className="muted">{t('topics.empty')}</p>
      ) : (
        <ul className="forum-list">
          {topics.map((topic) => (
            <li key={topic.id} className="card forum-item">
              <div>
                <Link to={`/topics/${topic.id}`}><strong>{topic.title}</strong></Link>
                <div className="topic-meta muted small">
                  {topic.pinned && <span className="badge">{t('topics.pinned')}</span>}
                  {topic.locked && <span className="badge">{t('topics.locked')}</span>}
                  <span>{topic.author.displayName}</span>
                  <span>·</span>
                  <span>{new Date(topic.createdAt).toLocaleDateString(lang)}</span>
                </div>
              </div>
              <span className="muted small">{t('topics.posts').replace('{count}', String(topic.postCount))}</span>
            </li>
          ))}
        </ul>
      )}

      {member ? (
        <NewTopicForm sectionId={section.id} />
      ) : member === null ? (
        <p className="muted"><Link to="/login">{t('nav.login')}</Link> — {t('topics.signInToPost')}</p>
      ) : null}
    </section>
  );
}

function NewTopicForm({ sectionId }: { sectionId: string }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const { busy, error, run } = useSubmit();

  return (
    <form className="card stack" onSubmit={run(async () => {
      const { topic } = await api<{ topic: Topic }>('/api/topics', {
        method: 'POST',
        body: { sectionId, title, body },
      });
      navigate(`/topics/${topic.id}`);
    })}>
      <h2>{t('topics.newTitle')}</h2>
      <Field id="topic-title" label={t('topics.name')} required minLength={3} maxLength={150}
        value={title} onChange={(e) => setTitle(e.target.value)} />
      <TextAreaField id="topic-body" label={t('topics.body')} required maxLength={20000}
        value={body} onChange={(e) => setBody(e.target.value)} />
      <FormError message={error} />
      <button className="primary" disabled={busy}>{t('topics.create')}</button>
    </form>
  );
}
