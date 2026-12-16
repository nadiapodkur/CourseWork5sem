import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, type ForumRole, type Member } from '../api';
import { canModerate, outranks, useMember } from '../auth/MemberProvider';
import { FormError, useErrorMessage } from '../components/Form';
import { useI18n } from '../i18n/I18nProvider';
import type { MessageKey } from '../i18n/messages';

const BAN_OPTIONS = [1, 7, 30, 36500] as const;
const ASSIGNABLE: ForumRole[] = ['member', 'moderator', 'admin'];

/**
 * Moderation panel (demo.localhost/members): every member with their role and ban.
 * Controls appear only next to members the viewer outranks — the same rule the
 * server enforces, so the page never offers an action that would be refused.
 */
export function MembersPage() {
  const { t, lang } = useI18n();
  const { member: me } = useMember();
  const toMessage = useErrorMessage();
  const [members, setMembers] = useState<Member[] | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function load() {
    try {
      const r = await api<{ members: Member[] }>('/api/members');
      setMembers(r.members);
    } catch (e) {
      setErr(toMessage(e));
    }
  }

  useEffect(() => {
    if (canModerate(me)) void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me?.id, me?.role]);

  /** Runs an action, then replaces that member in the list with the server's answer. */
  async function act(path: string, method: string, body?: unknown) {
    setErr(null);
    try {
      const r = await api<{ member: Member }>(path, { method, body });
      setMembers((list) => list?.map((m) => (m.id === r.member.id ? r.member : m)) ?? null);
    } catch (e) {
      setErr(toMessage(e));
    }
  }

  if (me === undefined) return <p className="muted" role="status">{t('status.loading')}</p>;
  // `!me` also tells TypeScript that `me` is a Member below this line.
  if (!me || !canModerate(me)) {
    return (
      <section className="stack">
        <FormError message={t('error.forbidden')} />
        <Link to="/">{t('topics.back')}</Link>
      </section>
    );
  }

  return (
    <section className="stack">
      <h1>{t('members.title')}</h1>
      <FormError message={err} />
      {members == null ? (
        <p className="muted" role="status">{t('status.loading')}</p>
      ) : (
        <ul className="forum-list">
          {members.map((m) => {
            const bannedNow = m.bannedUntil !== null && new Date(m.bannedUntil) > new Date();
            const canAct = outranks(me.role, m.role);
            const canChangeRole = canAct && outranks(me.role, 'moderator');
            return (
              <li key={m.id} className="card forum-item">
                <div>
                  <strong>{m.displayName}</strong>
                  <div className="topic-meta muted small">
                    <span>{m.email}</span>
                    <span className="badge">{t(`members.role.${m.role}` as MessageKey)}</span>
                    {bannedNow && (
                      <span className="badge" data-status="blocked">
                        {t('members.bannedUntil').replace('{date}', new Date(m.bannedUntil!).toLocaleDateString(lang))}
                      </span>
                    )}
                  </div>
                </div>
                {canAct && (
                  <div className="header-actions">
                    {canChangeRole && (
                      <select
                        className="inline-select"
                        aria-label={t('members.changeRole')}
                        value={m.role}
                        onChange={(e) => void act(`/api/members/${m.id}/role`, 'PATCH', { role: e.target.value })}
                      >
                        {ASSIGNABLE.filter((r) => outranks(me.role, r)).map((r) => (
                          <option key={r} value={r}>{t(`members.role.${r}` as MessageKey)}</option>
                        ))}
                      </select>
                    )}
                    {bannedNow ? (
                      <button type="button" onClick={() => void act(`/api/members/${m.id}/ban`, 'DELETE')}>
                        {t('members.unban')}
                      </button>
                    ) : (
                      <select
                        className="inline-select"
                        aria-label={t('members.ban')}
                        value=""
                        onChange={(e) => {
                          const days = Number(e.target.value);
                          if (!days) return;
                          if (!window.confirm(t('members.confirmBan').replace('{name}', m.displayName))) return;
                          void act(`/api/members/${m.id}/ban`, 'POST', { days });
                        }}
                      >
                        <option value="">{t('members.ban')}…</option>
                        {BAN_OPTIONS.map((d) => (
                          <option key={d} value={d}>
                            {d === 36500 ? t('members.banForever') : t('members.banDays').replace('{days}', String(d))}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
