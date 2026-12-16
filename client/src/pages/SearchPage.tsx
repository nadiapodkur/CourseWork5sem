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
  const author = params.get('author') ?? '';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const [draft, setDraft] = useState(q);
  const [authorDraft, setAuthorDraft] = useState(author);
  const [result, setResult] = useState<SearchResult | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const ready = q.trim().length >= 2 || author.trim().length >= 2;

  useEffect(() => {
    setDraft(q);
    setAuthorDraft(author);
    setResult(null);
    setErr(null);
    if (!ready) return;
    const query = new URLSearchParams({ q, author, page: String(page) });
    api<SearchResult>(`/api/search?${query}`)
      .then(setResult)
      .catch((e: unknown) => setErr(toMessage(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, author, page]);

  /** Only non-empty values go into the address, so links stay short (?author=Ірина). */
  const search = (next: { q: string; author: string; page?: number }) => {
    const p: Record<string, string> = {};
    if (next.q) p.q = next.q;
    if (next.author) p.author = next.author;
    if (next.page && next.page > 1) p.page = String(next.page);
    setParams(p);
  };
  const pages = result ? Math.max(1, Math.ceil(result.total / result.pageSize)) : 1;
  const goTo = (p: number) => search({ q, author, page: p });

  return (
    <section className="stack">
      <h1>{t('search.title')}</h1>
      <form className="search-form" role="search" onSubmit={(e) => {
        e.preventDefault();
        const nextQ = draft.trim();
        const nextAuthor = authorDraft.trim();
        if (nextQ.length >= 2 || nextAuthor.length >= 2) search({ q: nextQ, author: nextAuthor });
      }}>
        <Field id="search-q" label={t('search.label')} type="search" maxLength={200}
          hint={t('search.hint')} value={draft} onChange={(e) => setDraft(e.target.value)} />
        <Field id="search-author" label={t('search.author')} type="search" maxLength={60}
          hint={t('search.authorHint')} value={authorDraft} onChange={(e) => setAuthorDraft(e.target.value)} />
        <button className="primary">{t('search.submit')}</button>
      </form>

      <FormError message={err} />
      {ready && !err && !result && <p className="muted" role="status">{t('status.loading')}</p>}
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
                    <Link to={`/search?author=${encodeURIComponent(hit.author.displayName)}`}>{hit.author.displayName}</Link>
                    {' · '}{new Date(hit.createdAt).toLocaleDateString(lang)}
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
