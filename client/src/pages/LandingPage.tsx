import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, type CatalogForum } from '../api';
import { useAuth } from '../auth/AuthProvider';
import { forumUrl } from '../forum';
import { useI18n } from '../i18n/I18nProvider';

/**
 * Platform landing page: an "inspiration" column with live forums of the platform
 * (the catalog's first entries) and the main call to action.
 */
export function LandingPage() {
  const { t } = useI18n();
  const { user } = useAuth();
  const [forums, setForums] = useState<CatalogForum[] | null>(null);

  useEffect(() => {
    api<{ forums: CatalogForum[] }>('/api/catalog')
      .then((r) => setForums(r.forums.slice(0, 6)))
      .catch(() => setForums([]));
  }, []);

  return (
    <div className="landing">
      <aside className="card inspiration" aria-labelledby="inspiration-title">
        <h2 id="inspiration-title">{t('landing.inspiration')}</h2>
        {forums === null ? (
          <p className="muted small" role="status">{t('status.loading')}</p>
        ) : forums.length === 0 ? (
          <p className="muted small">{t('catalog.empty')}</p>
        ) : (
          <ul>
            {forums.map((f) => (
              <li key={f.subdomain}>
                <a href={forumUrl(f.subdomain)}>{f.name}</a>
              </li>
            ))}
          </ul>
        )}
        <Link to="/forums" className="small">{t('landing.allForums')}</Link>
      </aside>

      <section className="hero">
        <h1>{t('landing.title')}</h1>
        <p className="muted">{t('landing.subtitle')}</p>
        <Link to={user ? '/dashboard' : '/register'} className="button-link primary">{t('landing.cta')}</Link>
      </section>
    </div>
  );
}
