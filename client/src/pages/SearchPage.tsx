import { useEffect, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, type SearchPage as SearchResult } from '../api';
import { Field, FormError, useErrorMessage } from '../components/Form';
import { useI18n } from '../i18n/I18nProvider';

/**
 * Full-text search (demo.localhost/search?q=...&page=2). The query and page live in the
 * URL, so a search can be bookmarked or shared and the Back button returns to it.
 */
export function SearchPage() {
  const { t, lang } = useI18n();
  const toMessage = useErrorMessage();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const [draft, setDraft] = useState(q);
  const [result, setResult] = useState<SearchResult | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    setDraft(q);
    setResult(null);
    setErr(null);
    if (q.trim().length < 2) return;
    const query = new URLSearchParams({ q, page: String(page) });
    api<SearchResult>(`/api/search?${query}`)
      .then(setResult)
      .catch((e: unknown) => setErr(toMessage(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, page]);

  const pages = result ? Math.max(1, Math.ceil(result.total / result.pageSize)) : 1;
  const goTo = (p: number) => setParams(p === 1 ? { q } : { q, page: String(p) });

  return (
    <section className="stack">
      <h1>{t('search.title')}</h1>
      <form className="search-form" role="search" onSubmit={(e) => {
        e.preventDefault();
        if (draft.trim().length >= 2) setParams({ q: draft.trim() });
      }}>
        <Field id="search-q" label={t('search.label')} type="search" minLength={2} maxLength={200} required
          hint={t('search.hint')} value={draft} onChange={(e) => setDraft(e.target.value)} />
        <button className="primary">{t('search.submit')}</button>
      </form>

      <FormError message={err} />
      {q && !err && !result && <p className="muted" role="status">{t('status.loading')}</p>}
      {result && (
        <>
          {result.total === 0 && result.sections.length === 0 && result.topics.length === 0 && (
            <p className="muted" role="status">{t('search.empty')}</p>
          )}

          {result.sections.length > 0 && (
            <>
              <h2>{t('search.sections')}</h2>
              <ul className="forum-list">
                {result.sections.map((s) => (
                  <li key={s.id} className="card forum-item">
                    <div>
                      <Link to={`/sections/${s.id}`}><strong>{highlight(s.title)}</strong></Link>
                      {s.description && <div className="muted small">{s.description}</div>}
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}

          {result.topics.length > 0 && (
            <>
              <h2>{t('search.topics')}</h2>
              <ul className="forum-list">
                {result.topics.map((topic) => (
                  <li key={topic.id} className="card forum-item">
                    <div>
                      <Link to={`/topics/${topic.id}`}><strong>{highlight(topic.title)}</strong></Link>
                      <div className="muted small">{topic.section.title}</div>
                    </div>
                    <span className="muted small">
                      {t('topics.posts').replace('{count}', String(topic.postCount))}
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}

          {result.total > 0 && (
            <h2>{t('search.found').replace('{count}', String(result.total))}</h2>
          )}
          <ul className="forum-list">
            {result.hits.map((hit) => (
              <li key={hit.postId} className="card post">
                <div className="post-header">
                  <Link to={`/topics/${hit.topic.id}`}><strong>{hit.topic.title}</strong></Link>
                  <span className="muted small">
                    {hit.author.displayName} · {new Date(hit.createdAt).toLocaleDateString(lang)}
                  </span>
                </div>
                <p className="post-body">{highlight(hit.snippet)}</p>
              </li>
            ))}
          </ul>
          {pages > 1 && (
            <nav className="pager" aria-label={t('pager.label')}>
              <button type="button" disabled={page <= 1} onClick={() => goTo(page - 1)}>{t('pager.prev')}</button>
              <span className="muted small">
                {t('pager.page').replace('{page}', String(page)).replace('{pages}', String(pages))}
              </span>
              <button type="button" disabled={page >= pages} onClick={() => goTo(page + 1)}>{t('pager.next')}</button>
            </nav>
          )}
        </>
      )}
    </section>
  );
}

/**
 * The server wraps matched words in ⟦ ⟧ (not HTML), so the snippet is still plain text:
 * splitting it and wrapping the odd parts in <mark> keeps React's escaping and stays XSS-safe.
 */
function highlight(snippet: string): ReactNode[] {
  return snippet.split(/⟦|⟧/).map((part, i) => (i % 2 === 1 ? <mark key={i}>{part}</mark> : part));
}
