import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api, type Section } from '../api';
import { useI18n } from '../i18n/I18nProvider';
import { Field, FormError, useErrorMessage } from '../components/Form';
import { canManageForum, useMember } from '../auth/MemberProvider';
import { IconButton } from '../components/HeaderControls';
import { PencilIcon, TrashIcon } from '../components/Icons';

export function SectionsPage() {
  const { t } = useI18n();
  const { member } = useMember();
  const canManage = canManageForum(member);
  const [sections, setSections] = useState<Section[] | null>(null);
  const toMessare = useErrorMessage();
  const [err, setErr] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  async function load() {
    const r = await api<{ sections: Section[] }>('/api/sections');
    setSections(r.sections);
  }

  async function remove(s: Section) {
    if (!window.confirm(t('sections.confirmDelete').replace('{title}', s.title))) return;
    setErr(null);
    try {
      await api(`/api/sections/${s.id}`, { method: 'DELETE' });
      await load();
    } catch (err) {
      setErr(toMessare(err));
    }
  }

  useEffect(() => {
    void load();
  }, []);

  return (
    <section className="stack">
      <div className="title-row">
        <h1>{t('sections.title')}</h1>
        {canManage && (
          <button type="button" className="icon-button" aria-expanded={creating}
            onClick={() => setCreating((c) => !c)}
            aria-label={t('sections.createTitle')} title={t('sections.createTitle')}>
            <PencilIcon />
          </button>
        )}
      </div>
      <FormError message={err} />

      {sections == null ? (
        <p className="muted" role="status">{t('status.loading')}</p>
      ) : sections.length === 0 ? (
        <p className="muted">{t('sections.empty')}</p>
      ) : (
        <ul className="forum-list">
          {sections.map((s) => (
            <li key={s.id} className="card forum-item">
              {editingId === s.id ? (
                <EditSectionForm
                  section={s}
                  onCancel={() => setEditingId(null)}
                  onSaved={async () => {
                    setEditingId(null);
                    await load();
                  }}
                />
              ) : (
                <>
                  <div>
                    <Link to={`/sections/${s.id}`}><strong>{s.title}</strong></Link>
                    {s.description && <div className="muted small">{s.description}</div>}
                  </div>
                  {canManage && (
                    <div className="header-actions">
                      <IconButton label={t('sections.edit')} onClick={() => setEditingId(s.id)}><PencilIcon /></IconButton>
                      <IconButton label={t('sections.delete')} danger onClick={() => void remove(s)}><TrashIcon /></IconButton>
                    </div>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {canManage && creating && (
        <CreateSectionForm onCreated={async () => {
          setCreating(false);
          await load();
        }} />
      )}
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

function EditSectionForm({ section, onCancel, onSaved }: {
  section: Section;
  onCancel: () => void;
  onSaved: () => Promise<void>;
}) {
  const { t } = useI18n();
  const toMessage = useErrorMessage();
  const [title, setTitle] = useState(section.title);
  const [description, setDescription] = useState(section.description ?? '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await api(`/api/sections/${section.id}`, {
        method: 'PATCH',
        body:{ title, description: description || null },
      })
      await onSaved();
    } catch (err) {
      setErr(toMessage(err));
      setBusy(false);
    }
  }

  return (
    <form className="stack" style={{ flex: 1 }} onSubmit={submit}>
      <Field id={`edit-title-${section.id}`} label={t('sections.name')} required minLength={2} maxLength={80}
        value={title} onChange={(e) => setTitle(e.target.value)}
      />
      <Field id={`edit-description-${section.id}`} label={t('sections.description')} maxLength={500}
        value={description} onChange={(e) => setDescription(e.target.value)}
      />
      <FormError message={err} />
      <div className="header-actions">
        <button className="primary" disabled={busy}>{t('sections.save')}</button>
        <button type="button" onClick={onCancel}>{t('sections.cancel')}</button>
      </div>
    </form>
  );
}
