import { useEffect, useState, type FormEvent } from 'react';
import { api, type Section } from '../api';
import { useI18n } from '../i18n/I18nProvider';
import { Field, FormError, useErrorMessage } from '../components/Form';

export function SectionsPage() {
  const { t } = useI18n();
  const [sections, setSections] = useState<Section[] | null>(null);

  async function load() {
    const r = await api<{ sections: Section[] }>('/api/sections');
    setSections(r.sections);
  }

  useEffect(() => {
    void load();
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
      <CreateSectionForm onCreated={load} />
    </section>
  );
}

function CreateSectionForm({ onCreated }: { onCreated: () => Promise<void> }) {
  const { t } = useI18n();
  const toMessage = useErrorMessage();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await api('/api/sections', {
        method: 'POST',
        body: ({ title, description: description || undefined }),
      })
      setTitle('');
      setDescription('');
      await onCreated();
    } catch (err) {
      setErr(toMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="card stack" onSubmit={submit}>
      <h2>{t('sections.createTitle')}</h2>
      <Field id="section-title" label={t('sections.name')} required minLength={2} maxLength={80}
        value={title} onChange={(e) => setTitle(e.target.value)}
      />
      <Field id="section-description" label={t('sections.description')} maxLength={500}
        value={description} onChange={(e) => setDescription(e.target.value)}
      />
      <FormError message={err} />
      <button className="primary" disabled={busy}>
        {t('sections.create')}
      </button>
    </form>
  );
}
