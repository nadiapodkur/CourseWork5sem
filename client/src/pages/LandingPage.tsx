import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { useI18n } from '../i18n/I18nProvider';

type ApiState = 'loading' | 'ok' | 'down';

/** Platform landing page (prototype: fig. 4.1). */
export function LandingPage() {
  const { t } = useI18n();
  const { user } = useAuth();
  const [api, setApi] = useState<ApiState>('loading');

  useEffect(() => {
    const ctrl = new AbortController();
    fetch('/health/live', { signal: ctrl.signal })
      .then((r) => setApi(r.ok ? 'ok' : 'down'))
      .catch((e: unknown) => {
        if (!(e instanceof DOMException && e.name === 'AbortError')) setApi('down');
      });
    return () => ctrl.abort();
  }, []);

  return (
    <section className="hero">
      <h1>{t('landing.title')}</h1>
      <p className="muted">{t('landing.subtitle')}</p>
      <Link to={user ? '/dashboard' : '/register'} className="button-link primary">{t('landing.cta')}</Link>
      <p className="status" role="status">
        {t('landing.apiStatus')}: <span data-state={api}>{t(`status.${api}`)}</span>
      </p>
    </section>
  );
}
