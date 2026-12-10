import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, type AuditEntry, type AuditPage as AuditResult } from '../api';
import { canManageForum, useMember } from '../auth/MemberProvider';
import { FormError, useErrorMessage } from '../components/Form';
import { useI18n } from '../i18n/I18nProvider';
import type { MessageKey } from '../i18n/messages';

/** Audit log (demo.localhost/audit): every moderation action, newest first. Admins and the owner. */
export function AuditPage() {
  const { t, lang } = useI18n();
  const { member } = useMember();
  const toMessage = useErrorMessage();
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number(params.get('page')) || 1);
  const [log, setLog] = useState<AuditResult | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!canManageForum(member)) return;
    api<AuditResult>(`/api/audit?page=${page}`)
      .then(setLog)
      .catch((e: unknown) => setErr(toMessage(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [member?.id, member?.role, page]);

  if (member === undefined) return <p className="muted" role="status">{t('status.loading')}</p>;
  if (!canManageForum(member)) {
    return (
      <section className="stack">
        <FormError message={t('error.forbidden')} />
        <Link to="/">{t('topics.back')}</Link>
      </section>
    );
  }

  const pages = log ? Math.max(1, Math.ceil(log.total / log.pageSize)) : 1;
  const goTo = (p: number) => setParams(p === 1 ? {} : { page: String(p) });

  return (
    <section className="stack">
      <h1>{t('audit.title')}</h1>
      <FormError message={err} />
      {!log ? (
        !err && <p className="muted" role="status">{t('status.loading')}</p>
      ) : log.entries.length === 0 ? (
        <p className="muted">{t('audit.empty')}</p>
      ) : (
        <div className="table-scroll">
          <table className="audit-table">
            <thead>
              <tr>
                <th>{t('audit.when')}</th>
                <th>{t('audit.who')}</th>
                <th>{t('audit.what')}</th>
              </tr>
            </thead>
            <tbody>
              {log.entries.map((e) => (
                <tr key={e.id}>
                  <td className="small">{new Date(e.createdAt).toLocaleString(lang)}</td>
                  <td>{e.actor?.displayName ?? t('audit.system')}</td>
                  <td>{describe(e, t)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {pages > 1 && (
        <nav className="pager" aria-label={t('pager.label')}>
          <button type="button" disabled={page <= 1} onClick={() => goTo(page - 1)}>{t('pager.prev')}</button>
          <span className="muted small">
            {t('pager.page').replace('{page}', String(page)).replace('{pages}', String(pages))}
          </span>
          <button type="button" disabled={page >= pages} onClick={() => goTo(page + 1)}>{t('pager.next')}</button>
        </nav>
      )}
    </section>
  );
}

/** Turns an entry into one readable line, e.g. "Блокування: Stranger на 7 дн. (спам)". */
function describe(e: AuditEntry, t: (key: MessageKey) => string): string {
  const who = e.target.displayName ?? '—';
  const d = e.details;
  switch (e.action) {
    case 'member.ban': {
      const days = Number(d.days);
      const term = days >= 36500 ? t('members.banForever') : t('members.banDays').replace('{days}', String(days));
      return `${t('audit.action.ban')}: ${who} ${term}${d.reason ? ` (${String(d.reason)})` : ''}`;
    }
    case 'member.unban':
      return `${t('audit.action.unban')}: ${who}`;
    case 'member.role':
      return `${t('audit.action.role')}: ${who}, ${roleName(String(d.from), t)} → ${roleName(String(d.to), t)}`;
    case 'report.dismiss':
      return t('audit.action.dismiss');
    case 'post.delete':
      return t('audit.action.deletePost');
    default:
      return e.action;
  }
}

function roleName(role: string, t: (key: MessageKey) => string): string {
  const key = `members.role.${role}` as MessageKey;
  const name = t(key);
  return name === key ? role : name;
}
