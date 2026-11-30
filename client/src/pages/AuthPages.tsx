import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth/AuthProvider';
import { Field, FormError, useErrorMessage } from '../components/Form';
import { useI18n } from '../i18n/I18nProvider';

/** Shared submit handling: busy flag + translated error. */
function useSubmit() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toMessage = useErrorMessage();
  const run = (fn: () => Promise<void>) => async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(toMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run };
}

export function LoginPage() {
  const { t } = useI18n();
  const { login } = useAuth();
  const navigate = useNavigate();
  const from = (useLocation().state as { from?: string } | null)?.from ?? '/dashboard';
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const { busy, error, run } = useSubmit();

  return (
    <form className="card auth-card" onSubmit={run(async () => {
      await login(email, password);
      navigate(from, { replace: true });
    })}>
      <h1>{t('auth.loginTitle')}</h1>
      <Field id="email" label={t('auth.email')} type="email" autoComplete="email" required
        value={email} onChange={(e) => setEmail(e.target.value)} />
      <Field id="password" label={t('auth.password')} type="password" autoComplete="current-password" required
        value={password} onChange={(e) => setPassword(e.target.value)} />
      <FormError message={error} />
      <button className="primary" disabled={busy}>{busy ? t('auth.submitting') : t('auth.loginSubmit')}</button>
      <p className="muted small"><Link to="/forgot-password">{t('auth.forgot')}</Link></p>
      <p className="muted small">{t('auth.noAccount')} <Link to="/register">{t('nav.register')}</Link></p>
    </form>
  );
}

export function RegisterPage() {
  const { t } = useI18n();
  const { register } = useAuth();
  const navigate = useNavigate();
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const { busy, error, run } = useSubmit();

  return (
    <form className="card auth-card" onSubmit={run(async () => {
      await register(displayName, email, password);
      navigate('/dashboard', { replace: true });
    })}>
      <h1>{t('auth.registerTitle')}</h1>
      <Field id="name" label={t('auth.displayName')} autoComplete="name" required maxLength={60}
        value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
      <Field id="email" label={t('auth.email')} type="email" autoComplete="email" required
        value={email} onChange={(e) => setEmail(e.target.value)} />
      <Field id="password" label={t('auth.password')} type="password" autoComplete="new-password" required
        minLength={8} maxLength={128} hint={t('auth.passwordHint')}
        value={password} onChange={(e) => setPassword(e.target.value)} />
      <FormError message={error} />
      <button className="primary" disabled={busy}>{busy ? t('auth.submitting') : t('auth.registerSubmit')}</button>
      <p className="muted small">{t('auth.haveAccount')} <Link to="/login">{t('nav.login')}</Link></p>
    </form>
  );
}

export function ForgotPasswordPage() {
  const { t } = useI18n();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const { busy, error, run } = useSubmit();

  return (
    <form className="card auth-card" onSubmit={run(async () => {
      await api('/api/auth/forgot-password', { method: 'POST', body: { email } });
      setSent(true);
    })}>
      <h1>{t('auth.forgotTitle')}</h1>
      {sent ? (
        <p role="status">{t('auth.forgotSent')}</p>
      ) : (
        <>
          <Field id="email" label={t('auth.email')} type="email" autoComplete="email" required
            value={email} onChange={(e) => setEmail(e.target.value)} />
          <FormError message={error} />
          <button className="primary" disabled={busy}>{t('auth.forgotSubmit')}</button>
        </>
      )}
      <p className="muted small"><Link to="/login">{t('nav.login')}</Link></p>
    </form>
  );
}

export function ResetPasswordPage() {
  const { t } = useI18n();
  const token = useSearchParams()[0].get('token') ?? '';
  const [password, setPassword] = useState('');
  const [done, setDone] = useState(false);
  const { busy, error, run } = useSubmit();

  return (
    <form className="card auth-card" onSubmit={run(async () => {
      await api('/api/auth/reset-password', { method: 'POST', body: { token, password } });
      setDone(true);
    })}>
      <h1>{t('auth.resetTitle')}</h1>
      {done ? (
        <p role="status">{t('auth.resetDone')} <Link to="/login">{t('nav.login')}</Link></p>
      ) : (
        <>
          <Field id="password" label={t('auth.newPassword')} type="password" autoComplete="new-password"
            required minLength={8} maxLength={128} hint={t('auth.passwordHint')}
            value={password} onChange={(e) => setPassword(e.target.value)} />
          <FormError message={error} />
          <button className="primary" disabled={busy || !token}>{t('auth.resetSubmit')}</button>
        </>
      )}
    </form>
  );
}

export function VerifyEmailPage() {
  const { t } = useI18n();
  const { user, reloadUser } = useAuth();
  const toMessage = useErrorMessage();
  const token = useSearchParams()[0].get('token') ?? '';
  const [state, setState] = useState<'loading' | 'ok' | string>('loading');
  const started = useRef(false);

  useEffect(() => {
    // Token is single-use: guard against React StrictMode running the effect twice.
    if (started.current) return;
    started.current = true;
    api('/api/auth/verify-email', { method: 'POST', body: { token } })
      .then(async () => {
        setState('ok');
        if (user) await reloadUser();
      })
      .catch((err: unknown) => setState(toMessage(err)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  return (
    <section className="card auth-card">
      <h1>{t('auth.verifyTitle')}</h1>
      {state === 'loading' && <p role="status">{t('status.loading')}</p>}
      {state === 'ok' && (
        <p role="status">{t('auth.verifyOk')} <Link to="/dashboard">{t('nav.dashboard')}</Link></p>
      )}
      {state !== 'loading' && state !== 'ok' && <FormError message={state} />}
    </section>
  );
}
