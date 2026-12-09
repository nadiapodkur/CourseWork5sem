import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, type Report } from '../api';
import { canModerate, useMember } from '../auth/MemberProvider';
import { FormError, useErrorMessage } from '../components/Form';
import { useI18n } from '../i18n/I18nProvider';

/** Moderation queue (demo.localhost/reports): open reports, oldest first. */
export function ReportsPage() {
  const { t, lang } = useI18n();
  const { member } = useMember();
  const toMessage = useErrorMessage();
  const [reports, setReports] = useState<Report[] | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function load() {
    try {
      setReports((await api<{ reports: Report[] }>('/api/reports')).reports);
    } catch (e) {
      setErr(toMessage(e));
    }
  }

  useEffect(() => {
    if (canModerate(member)) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [member?.id, member?.role]);

  async function resolve(report: Report, action: 'dismiss' | 'delete_post') {
    if (action === 'delete_post' &&
        !window.confirm(t('reports.confirmDelete').replace('{name}', report.post.author.displayName))) return;
    setErr(null);
    try {
      await api(`/api/reports/${report.id}/resolve`, { method: 'POST', body: { action } });
      await load(); // deleting a post may close several reports at once
    } catch (e) {
      setErr(toMessage(e));
    }
  }

  if (member === undefined) return <p className="muted" role="status">{t('status.loading')}</p>;
  if (!canModerate(member)) {
    return (
      <section className="stack">
        <FormError message={t('error.forbidden')} />
        <Link to="/">{t('topics.back')}</Link>
      </section>
    );
  }

  return (
    <section className="stack">
      <h1>{t('reports.title')}</h1>
      <FormError message={err} />
      {reports == null ? (
        <p className="muted" role="status">{t('status.loading')}</p>
      ) : reports.length === 0 ? (
        <p className="muted">{t('reports.empty')}</p>
      ) : (
        <ul className="forum-list">
          {reports.map((r) => (
            <li key={r.id} className="card post">
              <div className="post-header">
                <strong>{r.post.author.displayName}</strong>
                <span className="muted small">
                  {t('reports.inTopic')} <Link to={`/topics/${r.post.topic.id}`}>{r.post.topic.title}</Link>
                </span>
              </div>
              <p className="post-body">{r.post.body}</p>
              <p className="post-quote small">
                <strong>{r.reason}</strong>
                <span className="muted">
                  {' — '}
                  {t('reports.from').replace('{name}', r.reporter?.displayName ?? '—')},{' '}
                  {new Date(r.createdAt).toLocaleString(lang)}
                </span>
              </p>
              <div className="header-actions">
                <button type="button" onClick={() => void resolve(r, 'dismiss')}>{t('reports.dismiss')}</button>
                <button type="button" onClick={() => void resolve(r, 'delete_post')}>{t('reports.deletePost')}</button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
