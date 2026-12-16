import { Link } from 'react-router-dom';
import { useI18n } from '../i18n/I18nProvider';
import type { MessageKey } from '../i18n/messages';

type Page = 'about' | 'terms' | 'plans' | 'author';

/** Short static pages linked from the footer: about, terms, plans, author. */
export function InfoPage({ page }: { page: Page }) {
  const { t } = useI18n();
  const k = (rest: string) => `info.${page}.${rest}` as MessageKey;

  return (
    <article className="stack info-page">
      <h1>{t(k('title'))}</h1>
      {page === 'plans' ? (
        <>
          <p>{t('info.plans.lead')}</p>
          <ul className="plan-grid">
            {(['free', 'pro', 'business'] as const).map((plan) => (
              <li key={plan} className="card plan-card" data-current={plan === 'free'}>
                <strong>{plan[0]!.toUpperCase() + plan.slice(1)}</strong>
                <span>{t(`plan.${plan}`)}</span>
                <span className="muted small">
                  {plan === 'free' ? t('info.plans.available') : t('info.plans.soon')}
                </span>
              </li>
            ))}
          </ul>
          <Link to="/register" className="button-link primary">{t('landing.cta')}</Link>
        </>
      ) : (
        <>
          <p>{t(k('p1'))}</p>
          <p>{t(k('p2'))}</p>
        </>
      )}
    </article>
  );
}
