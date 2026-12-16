import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, type Post, type PostPage, type Topic } from '../api';
import { canModerate, outranks, useMember } from '../auth/MemberProvider';
import { IconButton } from '../components/HeaderControls';
import { FlagIcon, PencilIcon, QuoteIcon, TrashIcon } from '../components/Icons';
import { FormError, TextAreaField, useErrorMessage, useSubmit } from '../components/Form';
import { useI18n } from '../i18n/I18nProvider';

/**
 * One topic (demo.localhost/topics/:id?page=2): its posts page by page,
 * moderator tools and a reply form. The page number lives in the URL, so
 * a page can be bookmarked and the Back button works.
 */
export function TopicPage() {
  const { id = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number(params.get('page')) || 1);
  const { t, lang } = useI18n();
  const { member } = useMember();
  const navigate = useNavigate();
  const toMessage = useErrorMessage();
  const [topic, setTopic] = useState<Topic | null>(null);
  const [data, setData] = useState<PostPage | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [quote, setQuote] = useState<Post | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function load() {
    try {
      const [tp, pp] = await Promise.all([
        api<{ topic: Topic }>(`/api/topics/${id}`),
        api<PostPage>(`/api/posts?topicId=${id}&page=${page}`),
      ]);
      setTopic(tp.topic);
      setData(pp);
      setErr(null);
    } catch (e) {
      setErr(toMessage(e));
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, page]);

  /** Runs a moderator/author action and shows its error, if any. */
  async function act(fn: () => Promise<void>) {
    setErr(null);
    try {
      await fn();
    } catch (e) {
      setErr(toMessage(e));
    }
  }

  if (!topic || !data) {
    return err ? <FormError message={err} /> : <p className="muted" role="status">{t('status.loading')}</p>;
  }

  const pages = Math.max(1, Math.ceil(data.total / data.pageSize));
  const isModerator = canModerate(member);
  const isTopicAuthor = member?.id === topic.author.id;
  const open = !topic.locked || isModerator;
  const goTo = (p: number) => setParams(p === 1 ? {} : { page: String(p) });

  const setFlags = (flags: { pinned?: boolean; locked?: boolean }) =>
    act(async () => {
      const r = await api<{ topic: Topic }>(`/api/topics/${topic.id}`, { method: 'PATCH', body: flags });
      setTopic(r.topic);
    });

  const deleteTopic = () =>
    act(async () => {
      if (!window.confirm(t('topics.confirmDelete').replace('{title}', topic.title))) return;
      await api(`/api/topics/${topic.id}`, { method: 'DELETE' });
      navigate(`/sections/${topic.sectionId}`, { replace: true });
    });

  const reportPost = (post: Post) =>
    act(async () => {
      setNotice(null);
      const reason = window.prompt(t('reports.prompt'))?.trim();
      if (!reason) return;
      await api('/api/reports', { method: 'POST', body: { postId: post.id, reason } });
      setNotice(t('reports.sent'));
    });

  /** Clicking your current reaction again removes it; the other one replaces it. */
  const react = (post: Post, value: 1 | -1) =>
    act(async () => {
      const remove = post.myReaction === value;
      const r = await api<Pick<Post, 'likes' | 'dislikes' | 'myReaction'>>(`/api/posts/${post.id}/reaction`, {
        method: remove ? 'DELETE' : 'PUT',
        body: remove ? undefined : { value },
      });
      setData((d) => d && { ...d, posts: d.posts.map((p) => (p.id === post.id ? { ...p, ...r } : p)) });
    });

  const deletePost = (post: Post) =>
    act(async () => {
      if (!window.confirm(t('posts.confirmDelete'))) return;
      await api(`/api/posts/${post.id}`, { method: 'DELETE' });
      await load();
    });

  return (
    <section className="stack">
      <Link to={`/sections/${topic.sectionId}`} className="small">{t('topics.backToSection')}</Link>
      <div>
        <h1>{topic.title}</h1>
        <div className="topic-meta muted small">
          {topic.pinned && <span className="badge">{t('topics.pinned')}</span>}
          {topic.locked && <span className="badge">{t('topics.locked')}</span>}
          <span>{topic.author.displayName}</span>
        </div>
      </div>

      {(isModerator || (isTopicAuthor && topic.postCount === 1)) && (
        <div className="header-actions">
          {isModerator && (
            <>
              <button type="button" onClick={() => void setFlags({ pinned: !topic.pinned })}>
                {topic.pinned ? t('topics.unpin') : t('topics.pin')}
              </button>
              <button type="button" onClick={() => void setFlags({ locked: !topic.locked })}>
                {topic.locked ? t('topics.unlock') : t('topics.lock')}
              </button>
            </>
          )}
          <IconButton label={t('topics.delete')} danger onClick={() => void deleteTopic()}><TrashIcon /></IconButton>
        </div>
      )}

      <FormError message={err} />
      {notice && <p className="ok" role="status">{notice}</p>}

      <ol className="forum-list">
        {data.posts.map((post, index) => {
          const isFirst = page === 1 && index === 0;
          // Own posts while the topic is open; someone else's only if the moderator outranks the author.
          const canChange = open && !!member &&
            (member.id === post.author.id || (isModerator && outranks(member.role, post.author.role)));
          const quoted = post.quoteOf ? data.posts.find((p) => p.id === post.quoteOf) : undefined;
          return (
            <li key={post.id} className="card post">
              <div className="post-header">
                <Link to={`/search?author=${encodeURIComponent(post.author.displayName)}`}
                  title={t('search.byAuthor')}><strong>{post.author.displayName}</strong></Link>
                <span className="muted small">
                  {new Date(post.createdAt).toLocaleString(lang)}
                  {post.updatedAt !== post.createdAt && ` · ${t('posts.edited')}`}
                </span>
              </div>
              {post.quoteOf && (
                <p className="post-quote muted small">
                  {quoted ? `${quoted.author.displayName}: ${quoted.body.slice(0, 140)}` : t('posts.quoteOf')}
                </p>
              )}
              {editingId === post.id ? (
                <EditPostForm
                  post={post}
                  onCancel={() => setEditingId(null)}
                  onSaved={async () => {
                    setEditingId(null);
                    await load();
                  }}
                />
              ) : (
                <>
                  <p className="post-body">{post.body}</p>
                  <ReactionBar
                    post={post}
                    canReact={!!member && member.id !== post.author.id}
                    onReact={(value) => void react(post, value)}
                  />
                  {member && (
                    <div className="header-actions">
                      {open && (
                        <IconButton label={t('posts.quote')} onClick={() => setQuote(post)}><QuoteIcon /></IconButton>
                      )}
                      {canChange && (
                        <IconButton label={t('posts.edit')} onClick={() => setEditingId(post.id)}><PencilIcon /></IconButton>
                      )}
                      {canChange && !isFirst && (
                        <IconButton label={t('posts.delete')} danger onClick={() => void deletePost(post)}><TrashIcon /></IconButton>
                      )}
                      {member.id !== post.author.id && (
                        <IconButton label={t('reports.report')} onClick={() => void reportPost(post)}><FlagIcon /></IconButton>
                      )}
                    </div>
                  )}
                </>
              )}
            </li>
          );
        })}
      </ol>

      {pages > 1 && (
        <nav className="pager" aria-label={t('pager.label')}>
          <button type="button" disabled={page <= 1} onClick={() => goTo(page - 1)}>{t('pager.prev')}</button>
          <span className="muted small">
            {t('pager.page').replace('{page}', String(page)).replace('{pages}', String(pages))}
          </span>
          <button type="button" disabled={page >= pages} onClick={() => goTo(page + 1)}>{t('pager.next')}</button>
        </nav>
      )}

      {!member ? (
        member === null && (
          <p className="muted"><Link to="/login">{t('nav.login')}</Link> — {t('topics.signInToPost')}</p>
        )
      ) : open ? (
        <ReplyForm
          topicId={topic.id}
          quote={quote}
          onClearQuote={() => setQuote(null)}
          onPosted={async (total) => {
            setQuote(null);
            // Jump to the last page, where the new reply is.
            const last = Math.max(1, Math.ceil(total / data.pageSize));
            if (last === page) await load();
            else goTo(last);
          }}
        />
      ) : (
        <p className="muted">{t('posts.lockedNotice')}</p>
      )}
    </section>
  );
}

/**
 * 👍 N and 👎 M as two separate counters, so a click changes only the number next to the
 * button. Guests and the post's author see the counts, but the buttons are disabled.
 */
function ReactionBar({ post, canReact, onReact }: {
  post: Post;
  canReact: boolean;
  onReact: (value: 1 | -1) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="reactions">
      <button type="button" disabled={!canReact} aria-pressed={post.myReaction === 1}
        aria-label={`${t('posts.like')}: ${post.likes}`} onClick={() => onReact(1)}>
        👍 <span className="small">{post.likes}</span>
      </button>
      <button type="button" disabled={!canReact} aria-pressed={post.myReaction === -1}
        aria-label={`${t('posts.dislike')}: ${post.dislikes}`} onClick={() => onReact(-1)}>
        👎 <span className="small">{post.dislikes}</span>
      </button>
    </div>
  );
}

function ReplyForm({ topicId, quote, onClearQuote, onPosted }: {
  topicId: string;
  quote: Post | null;
  onClearQuote: () => void;
  onPosted: (total: number) => Promise<void>;
}) {
  const { t } = useI18n();
  const [body, setBody] = useState('');
  const { busy, error, run } = useSubmit();

  return (
    <form className="card stack" onSubmit={run(async () => {
      await api('/api/posts', {
        method: 'POST',
        body: { topicId, body, quoteOf: quote?.id },
      });
      setBody('');
      const { topic } = await api<{ topic: Topic }>(`/api/topics/${topicId}`);
      await onPosted(topic.postCount);
    })}>
      <h2>{t('posts.replyTitle')}</h2>
      {quote && (
        <div className="post-quote small">
          <span className="muted">{quote.author.displayName}: {quote.body.slice(0, 140)}</span>{' '}
          <button type="button" onClick={onClearQuote}>{t('posts.cancel')}</button>
        </div>
      )}
      <TextAreaField id="reply-body" label={t('topics.body')} required maxLength={20000}
        value={body} onChange={(e) => setBody(e.target.value)} />
      <FormError message={error} />
      <button className="primary" disabled={busy}>{t('posts.reply')}</button>
    </form>
  );
}

function EditPostForm({ post, onCancel, onSaved }: {
  post: Post;
  onCancel: () => void;
  onSaved: () => Promise<void>;
}) {
  const { t } = useI18n();
  const [body, setBody] = useState(post.body);
  const { busy, error, run } = useSubmit();

  return (
    <form className="stack" onSubmit={run(async () => {
      await api(`/api/posts/${post.id}`, { method: 'PATCH', body: { body } });
      await onSaved();
    })}>
      <TextAreaField id={`edit-post-${post.id}`} label={t('topics.body')} required maxLength={20000}
        value={body} onChange={(e) => setBody(e.target.value)} />
      <FormError message={error} />
      <div className="header-actions">
        <button className="primary" disabled={busy}>{t('posts.save')}</button>
        <button type="button" onClick={onCancel}>{t('posts.cancel')}</button>
      </div>
    </form>
  );
}
