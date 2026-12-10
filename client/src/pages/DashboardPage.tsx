import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api, type Forum } from '../api';
import { forumUrl } from '../forum';
import { useAuth } from '../auth/AuthProvider';
import { Field, FormError, useErrorMessage } from '../components/Form';
import { useI18n } from '../i18n/I18nProvider';
import type { MessageKey } from '../i18n/messages';

type Availability = { available: true } | { available: false; reason: 'invalid' | 'reserved' | 'taken' };

/** Turns a forum name into a suggested subdomain: "Мій Форум!" -> "mii-forum". */
function slugify(name: string): string {
  const map: Record<string, string> = {
    а: 'a', б: 'b', в: 'v', г: 'h', ґ: 'g', д: 'd', е: 'e', є: 'ie', ж: 'zh', з: 'z', и: 'y', і: 'i',
    ї: 'i', й: 'i', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u',
    ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch', ь: '', ю: 'iu', я: 'ia', "'": '', 'ʼ': '',
  };
  return name
    .toLowerCase()
    .split('')
    .map((c) => map[c] ?? c)
    .join('')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
}

/** Forum owner dashboard (prototype: fig. 4.2): list of forums + create-forum form. */
export function DashboardPage() {
  const { t } = useI18n();
  const { user } = useAuth();
  const [forums, setForums] = useState<Forum[] | null>(null);

  const load = () => api<{ forums: Forum[] }>('/api/forums').then((r) => setForums(r.forums));
  useEffect(() => {
    void load();
  }, []);

  return (
    <div className="stack">
      {user && !user.emailVerified && <VerifyBanner email={user.email} />}

      <section>
        <h1>{t('dash.title')}</h1>
        {forums === null ? (
          <p className="muted" role="status">{t('status.loading')}</p>
        ) : forums.length === 0 ? (
          <p className="muted">{t('dash.empty')}</p>
        ) : (
          <ul className="forum-list">
            {forums.map((f) => (
              <li key={f.id} className="card forum-item">
                <div>
                  <strong>{f.name}</strong>
                  <div className="muted small">{forumUrl(f.subdomain)}</div>
                </div>
                <span className="badge" data-status={f.status}>
                  {t(`forum.status.${f.status}` as MessageKey)}
                </span>
                <span className="badge">{f.planCode}</span>
                {f.status === 'active' && (
                  <>
                    <Link to={`/forums/${f.id}/stats`}>{t('stats.link')}</Link>
                    <a href={forumUrl(f.subdomain)} target="_blank" rel="noreferrer">{t('dash.open')}</a>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <CreateForumForm disabled={!user?.emailVerified} onCreated={() => void load()} />
    </div>
  );
}

function VerifyBanner({ email }: { email: string }) {
  const { t } = useI18n();
  const [sent, setSent] = useState(false);
  return (
    <div className="banner" role="status">
      {t('auth.verifyBanner')} <strong>{email}</strong>.{' '}
      <button
        type="button"
        disabled={sent}
        onClick={() => void api('/api/auth/resend-verification', { method: 'POST' }).then(() => setSent(true))}
      >
        {sent ? t('auth.resent') : t('auth.resend')}
      </button>
    </div>
  );
}

function CreateForumForm({ disabled, onCreated }: { disabled: boolean; onCreated: () => void }) {
  const { t } = useI18n();
  const toMessage = useErrorMessage();
  const [name, setName] = useState('');
  const [subdomain, setSubdomain] = useState('');
  const [touchedSub, setTouchedSub] = useState(false);
  const [availability, setAvailability] = useState<Availability | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createdIn, setCreatedIn] = useState<number | null>(null);

  // Suggest a subdomain from the name until the user edits it themselves.
  useEffect(() => {
    if (!touchedSub) setSubdomain(slugify(name));
  }, [name, touchedSub]);

  // Live availability check, debounced.
  useEffect(() => {
    setAvailability(null);
    if (!subdomain || disabled) return;
    const timer = setTimeout(() => {
      api<Availability>(`/api/forums/subdomain-availability?subdomain=${encodeURIComponent(subdomain)}`)
        .then(setAvailability)
        .catch(() => setAvailability(null));
    }, 350);
    return () => clearTimeout(timer);
  }, [subdomain, disabled]);

  const subError =
    availability && !availability.available ? t(`error.subdomain_${availability.reason}` as MessageKey) : undefined;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setCreatedIn(null);
    try {
      const r = await api<{ forum: Forum; durationMs: number }>('/api/forums', {
        method: 'POST',
        body: { name, subdomain, planCode: 'free' },
      });
      setCreatedIn(r.durationMs);
      setName('');
      setTouchedSub(false);
      onCreated();
    } catch (err) {
      setError(toMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card stack" onSubmit={submit} aria-disabled={disabled}>
      <h2>{t('dash.createTitle')}</h2>
      <Field id="forum-name" label={t('dash.forumName')} required minLength={2} maxLength={80}
        disabled={disabled} value={name} onChange={(e) => setName(e.target.value)} />
      <Field id="forum-sub" label={t('dash.subdomain')} required maxLength={32} disabled={disabled}
        value={subdomain}
        onChange={(e) => {
          setTouchedSub(true);
          setSubdomain(e.target.value.toLowerCase());
        }}
        error={subError}
        hint={
          availability?.available ? (
            <span className="ok">✓ {t('dash.subdomainOk')}: {forumUrl(subdomain)}</span>
          ) : (
            t('dash.subdomainHint')
          )
        }
      />
      <fieldset className="field" disabled={disabled}>
        <legend>{t('dash.plan')}</legend>
        {(['free', 'pro', 'business'] as const).map((p) => (
          <label key={p} className="radio">
            <input type="radio" name="plan" value={p} defaultChecked={p === 'free'} disabled={p !== 'free'} />
            {t(`plan.${p}`)}
          </label>
        ))}
        <p className="field-hint">{t('dash.planFreeOnly')}</p>
      </fieldset>
      <FormError message={error} />
      {createdIn !== null && (
        <p className="ok" role="status">✓ {t('dash.created')} {createdIn} {t('dash.ms')}</p>
      )}
      <button className="primary" disabled={disabled || busy || availability?.available === false}>
        {busy ? t('auth.submitting') : t('dash.create')}
      </button>
    </form>
  );
}
