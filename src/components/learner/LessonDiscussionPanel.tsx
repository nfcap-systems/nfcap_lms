'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  createReply,
  createThread,
  deleteOwnPost,
  getThread,
  listThreads,
  setPostHidden,
  toggleLike,
  type DiscussionPostView,
} from '@/lib/actions/discussion';

const ago = (iso: string) => {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  if (m < 1440) return `${Math.round(m / 60)}h ago`;
  return `${Math.round(m / 1440)}d ago`;
};

function Thumb({ filled }: { filled: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="2"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M7 11v9H4a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1h3Zm0 0 4-8a2 2 0 0 1 2 2v4h5.5a2 2 0 0 1 2 2.3l-1.2 6A2 2 0 0 1 17.3 20H7" />
    </svg>
  );
}

function Like({ post, onDone }: { post: DiscussionPostView; onDone: () => void }) {
  return (
    <button
      type="button"
      className="ld-like"
      aria-pressed={post.liked}
      aria-label={post.liked ? 'Remove like' : 'Like'}
      onClick={async () => {
        await toggleLike(post.id);
        onDone();
      }}
    >
      <Thumb filled={post.liked} /> {post.likeCount}
    </button>
  );
}

/** Discussion tab of the lesson player's side panel (docs/plans/lesson-discussion-plan.md).
 * Two views swapped in place: thread list, and one thread with its replies. */
export function LessonDiscussionPanel({
  lessonId,
  isStaff,
}: {
  lessonId: string;
  isStaff: boolean;
}) {
  const [threads, setThreads] = useState<DiscussionPostView[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const loadList = useCallback(async () => {
    const r = await listThreads(lessonId);
    if (r.ok) setThreads(r.threads);
    else setError(r.error);
  }, [lessonId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount / lesson change
    void loadList();
  }, [loadList]);

  async function run(fn: () => Promise<{ ok: boolean; error?: string }>, after: () => void) {
    setBusy(true);
    setError('');
    const r = await fn();
    setBusy(false);
    if (r.ok) after();
    else setError(r.error ?? 'Something went wrong.');
  }

  if (open) {
    return (
      <div className="lp-list ld">
        <ThreadDetail
          threadId={open}
          isStaff={isStaff}
          onBack={() => {
            setOpen(null);
            void loadList();
          }}
        />
      </div>
    );
  }

  const shown = (threads ?? []).filter((t) =>
    `${t.title} ${t.body}`.toLowerCase().includes(q.trim().toLowerCase()),
  );
  return (
    <div className="lp-list ld">
      <label className="ld-search">
        <svg
          viewBox="0 0 24 24"
          width="16"
          height="16"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          aria-hidden="true"
        >
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search..."
          aria-label="Search discussion"
        />
      </label>
      <form
        className="ld-box"
        onSubmit={(e) => {
          e.preventDefault();
          void run(
            () => createThread(lessonId, title, body),
            () => {
              setTitle('');
              setBody('');
              void loadList();
            },
          );
        }}
      >
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Write discussion..."
          aria-label="Title"
          maxLength={140}
        />
        <textarea
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="Description"
          aria-label="Description"
          maxLength={4000}
          rows={3}
        />
        <button type="submit" className="ld-send" disabled={busy || !title.trim() || !body.trim()}>
          Send
        </button>
      </form>
      {error && (
        <p role="alert" className="ld-err">
          {error}
        </p>
      )}
      {threads === null && <p className="lp-empty">Loading…</p>}
      {threads && shown.length === 0 && (
        <p className="lp-empty">
          {q ? 'No posts match your search.' : 'No discussion on this lesson yet.'}
        </p>
      )}
      {shown.map((t) => (
        <div key={t.id} className="ld-item">
          {t.mine && <span className="ld-tag">Your post</span>}
          <button
            type="button"
            className="ld-title"
            onClick={() => {
              setOpen(t.id);
            }}
          >
            {t.title}
          </button>
          {t.body !== t.title && (
            <p className={t.hidden ? 'ld-body ld-muted' : 'ld-body'}>{t.body}</p>
          )}
          <div className="ld-meta">
            <Like post={t} onDone={() => void loadList()} />
          </div>
          <button
            type="button"
            className="ld-replies"
            onClick={() => {
              setOpen(t.id);
            }}
          >
            {t.repliers.length > 0 && (
              <span className="ld-avatars">
                {t.repliers.map((c, i) => (
                  <i key={i}>{c}</i>
                ))}
              </span>
            )}
            <b>
              {t.replyCount} {t.replyCount === 1 ? 'Reply' : 'Replies'}
            </b>
            {t.lastReplyAt && <span>Last reply {ago(t.lastReplyAt)}</span>}
          </button>
        </div>
      ))}
    </div>
  );
}

function Post({
  post,
  isStaff,
  refresh,
  reply,
  onGone,
}: {
  post: DiscussionPostView;
  isStaff: boolean;
  refresh: () => void;
  reply?: boolean;
  onGone?: () => void;
}) {
  return (
    <div className={reply ? 'ld-item ld-reply' : 'ld-item'}>
      {!reply && <h3 className="ld-title-static">{post.title}</h3>}
      <div className="ld-who">
        <b>{post.authorName}</b>
        {post.isStaff && <span className="ld-tag">Staff</span>}
        <span> · {ago(post.createdAt)}</span>
      </div>
      {(reply || post.body !== post.title) && (
        <p className={post.hidden ? 'ld-body ld-muted' : 'ld-body'}>{post.body}</p>
      )}
      <div className="ld-meta">
        <Like post={post} onDone={refresh} />
        {post.mine && (
          <button
            type="button"
            className="ld-link"
            onClick={async () => {
              if (!confirm('Delete this post?')) return;
              const r = await deleteOwnPost(post.id);
              if (r.ok) (reply ? refresh : (onGone ?? refresh))();
            }}
          >
            Delete
          </button>
        )}
        {isStaff && (
          <button
            type="button"
            className="ld-link"
            onClick={async () => {
              await setPostHidden(post.id, !post.hidden);
              refresh();
            }}
          >
            {post.hidden ? 'Unhide' : 'Hide'}
          </button>
        )}
      </div>
    </div>
  );
}

/** One thread with its replies, a reply box and (for staff) hide controls. Shared by the learner
 * panel and the admin Discussion tab. */
export function ThreadDetail({
  threadId,
  isStaff,
  onBack,
  backLabel = '← All discussion',
}: {
  threadId: string;
  isStaff: boolean;
  onBack: () => void;
  backLabel?: string;
}) {
  const [detail, setDetail] = useState<{
    thread: DiscussionPostView;
    replies: DiscussionPostView[];
  } | null>(null);
  const [reply, setReply] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const r = await getThread(threadId);
    if (r.ok) setDetail(r);
    else setError(r.error);
  }, [threadId]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch when a thread is opened
    void load();
  }, [load]);

  async function send() {
    setBusy(true);
    setError('');
    const r = await createReply(threadId, reply);
    setBusy(false);
    if (r.ok) {
      setReply('');
      void load();
    } else setError(r.error);
  }

  return (
    <>
      <button type="button" className="ld-back" onClick={onBack}>
        {backLabel}
      </button>
      {!detail ? (
        <p className="lp-empty">{error || 'Loading…'}</p>
      ) : (
        <>
          <Post post={detail.thread} isStaff={isStaff} refresh={load} onGone={onBack} />
          <h3 className="ld-sub">
            {detail.replies.length} {detail.replies.length === 1 ? 'reply' : 'replies'}
          </h3>
          {detail.replies.map((r) => (
            <Post key={r.id} post={r} isStaff={isStaff} refresh={load} reply />
          ))}
          {!detail.thread.hidden && (
            <form
              className="ld-box"
              onSubmit={(e) => {
                e.preventDefault();
                void send();
              }}
            >
              <textarea
                value={reply}
                onChange={(e) => setReply(e.target.value)}
                placeholder="Write a reply…"
                aria-label="Reply"
                maxLength={4000}
                rows={3}
              />
              <button type="submit" className="ld-send" disabled={busy || !reply.trim()}>
                Send
              </button>
            </form>
          )}
          {error && (
            <p role="alert" className="ld-err">
              {error}
            </p>
          )}
        </>
      )}
    </>
  );
}
