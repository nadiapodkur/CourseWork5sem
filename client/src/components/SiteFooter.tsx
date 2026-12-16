import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useI18n } from '../i18n/I18nProvider';

type ApiState = 'loading' | 'ok' | 'down';

/** Platform footer: information pages, the author, and a small API health indicator. */
export function SiteFooter() {
  const { t } = useI18n();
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
    <footer className="site-footer">
      <nav className="footer-links" aria-label={t('footer.label')}>
        <div>
          <Link to="/terms">{t('info.terms.title')}</Link>
          <Link to="/plans">{t('info.plans.title')}</Link>
        </div>
        <div>
          <Link to="/about">{t('info.about.title')}</Link>
          <Link to="/author">{t('info.author.title')}</Link>
        </div>
      </nav>
      <p className="muted small">
        © 2026 {t('app.name')} · {t('landing.apiStatus')}:{' '}
        <span className="status-dot" data-state={api}>{t(`status.${api}`)}</span>
      </p>
    </footer>
  );
}
