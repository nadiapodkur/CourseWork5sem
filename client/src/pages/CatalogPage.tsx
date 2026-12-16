import { useEffect, useState } from 'react';
import { api, type CatalogForum } from '../api';
import { FormError, useErrorMessage } from '../components/Form';
import { forumUrl } from '../forum';
import { useI18n } from '../i18n/I18nProvider';

/**
 * Public catalog of the platform (localhost/forums): every active forum with a link to its
 * own address. Shows the top level of the structure -- platform > forum > section > topic.
 */
export function CatalogPage() {
  const { t, lang } = useI18n();
  const toMessage = useErrorMessage();
  const [forums, setForums] = useState<CatalogForum[] | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    api<{ forums: CatalogForum[] }>('/api/catalog')
      .then((r) => setForums(r.forums))
      .catch((e: unknown) => setErr(toMessage(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <section className="stack">
      <div>
        <h1>{t('catalog.title')}</h1>
        <p className="muted">{t('catalog.lead')}</p>
      </div>
      <FormError message={err} />
      {!forums ? (
        !err && <p className="muted" role="status">{t('status.loading')}</p>
      ) : forums.length === 0 ? (
        <p className="muted">{t('catalog.empty')}</p>
      ) : (
        <ul className="catalog-grid">
          {forums.map((f) => (
            <li key={f.subdomain} className="card catalog-card">
              <strong>{f.name}</strong>
              <span className="muted small">{forumUrl(f.subdomain)}</span>
              <span className="muted small">
                {t('catalog.since').replace('{date}', new Date(f.createdAt).toLocaleDateString(lang))}
              </span>
              <a className="button-link primary" href={forumUrl(f.subdomain)}>{t('catalog.open')}</a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
