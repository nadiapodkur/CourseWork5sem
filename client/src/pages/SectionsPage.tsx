import { useEffect, useState } from 'react';
import { api, type Section } from '../api';
import { useI18n } from '../i18n/I18nProvider';

export function SectionsPage() {
  const { t } = useI18n();
  const [sections, setSections] = useState<Section[] | null>(null);

  useEffect(() => {
    void api<{ sections: Section[] }>('/api/sections').then((r) => setSections(r.sections));
  }, []);

  return (
    <section className="stack">
      <h1>{t('sections.title')}</h1>

      {sections == null ? (
        <p className= "muted" role = "status">{t('status.loading')}</p>
      ) : sections.length === 0 ? (
          <p className="muted" >{t('sections.empty')}</p>
        ) : (
            <ul className="forum-list">
              {sections.map((s) => (
                <li key={s.id} className="card">
                  <strong>{s.title}</strong>
                  {s.description && <div className="muted">{s.description}</div>}
                </li>
              ))}
          </ul>
      )}
    </section>
  );
}
