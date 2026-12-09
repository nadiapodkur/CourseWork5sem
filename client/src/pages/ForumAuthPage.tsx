import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Field, FormError, useSubmit } from '../components/Form';
import { useMember } from '../auth/MemberProvider';
import { useI18n } from '../i18n/I18nProvider';

export function ForumLoginPage() {
  const { t } = useI18n();
  const { login } = useMember();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const navigate = useNavigate();
  const { busy, error, run } = useSubmit();

  return (
    <form className='card auth-card' onSubmit={run(async () => {
      await login(email, password);
      navigate('/', { replace: true });
    })}>
      <h1>{t('auth.loginTitle')}</h1>
      <Field id="email" label={t('auth.email')} type="email" autoComplete="email" required
        value={email} onChange={(e) => setEmail(e.target.value)} />
      <Field id="password" label={t('auth.password')} type="password" autoComplete="current-password" required
        value={password} onChange={(e) => setPassword(e.target.value)} />
      <FormError message={error} />
      <button className="primary" disabled={busy}>{busy ? t('auth.submitting') : t('auth.loginSubmit')}</button>
      <p className="muted small">{t('auth.noAccount')} <Link to="/register">{t('nav.register')}</Link></p>
    </form>
  );
}

export function ForumRegisterPage() {
  const { t } = useI18n();
  const { register } = useMember();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const navigate = useNavigate();
  const { busy, error, run } = useSubmit();

  return (
    <form className='card auth-card' onSubmit={run(async () => {
      await register(displayName, email, password);
      navigate('/', { replace: true });
    })}>
      <h1>{t('auth.registerTitle')}</h1>
      <Field id="name" label={t('auth.displayName')} autoComplete="nickname" required maxLength={60}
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
