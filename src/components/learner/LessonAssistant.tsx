'use client';

import { Fragment, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import Link from 'next/link';
import { toast } from 'sonner';
import {
  Bot,
  ChartColumn,
  Copy,
  Info,
  Clock,
  FileText,
  History,
  LoaderCircle,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  Square,
  Trash2,
  ThumbsDown,
  ThumbsUp,
  X,
} from 'lucide-react';
import {
  GENERAL_REFUSAL,
  ADMIN_REFUSAL,
  NAMES_REFUSAL,
  TOTALS_FAILED,
  NOT_FOUND,
  QUIZ_REDIRECT,
  formatReset,
  splitSource,
  splitTrailer,
} from '@/lib/ai/protocol';
import {
  deleteMyAiConversation,
  getMyAiConversation,
  listMyAiConversations,
} from '@/lib/actions/aiConversations';
import { OUT_OF_SCOPE_REPLY } from '@/lib/ai/prefilter';
import { cn } from '@/lib/cn';

/** AI10 lesson-player assistant (docs/plans/ai-lesson-assistant-build-plan.md). Chats are saved
 * server-side (docs/plans/ai-chat-history-design.md): the widget lists only its lesson's chats, the
 * header panel only its own. "+ New" starts a fresh one; History resumes or deletes. */

type Kind = 'answer' | 'refusal' | 'notfound' | 'progress';
type Msg = {
  id: number;
  role: 'user' | 'assistant';
  text: string;
  status: 'streaming' | 'done' | 'stopped';
  kind?: Kind;
  cite?: string;
  href?: string;
  /** Admin only: lessons the material cap cut. */
  dropped?: number;
  rating?: 'up' | 'down';
};
type Notice = { kind: 'unavailable' } | { kind: 'limited'; retryAfterSec: number };

const REFUSALS = [
  QUIZ_REDIRECT,
  GENERAL_REFUSAL,
  ADMIN_REFUSAL,
  NAMES_REFUSAL,
  TOTALS_FAILED,
  OUT_OF_SCOPE_REPLY,
];

function classify(text: string, progress: boolean, header: string | null): Kind {
  const t = text.trim();
  if (t.startsWith(NOT_FOUND)) return 'notfound';
  if (header === 'refusal' || REFUSALS.some((r) => t.startsWith(r))) return 'refusal';
  return progress ? 'progress' : 'answer';
}

// Inline **bold** and in-app [text](/learner/...) links only — nothing else from the model is
// ever rendered as markup.
function inline(s: string): ReactNode[] {
  return s.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\(\/(?:learner|admin)\/[^)\s]+\))/).map((part, i) => {
    const bold = /^\*\*([^*]+)\*\*$/.exec(part);
    if (bold) return <b key={i}>{bold[1]}</b>;
    const link = /^\[([^\]]+)\]\((\/(?:learner|admin)\/[^)\s]+)\)$/.exec(part);
    if (link)
      return (
        <Link key={i} prefetch={false} href={link[2]} className="la-link">
          {link[1]}
        </Link>
      );
    return <Fragment key={i}>{part}</Fragment>;
  });
}

function Rich({ text }: { text: string }) {
  const out: ReactNode[] = [];
  let bullets: string[] = [];
  const flush = () => {
    if (bullets.length)
      out.push(
        <ul key={out.length}>
          {bullets.map((b, i) => (
            <li key={i}>{inline(b)}</li>
          ))}
        </ul>,
      );
    bullets = [];
  };
  for (const line of text.split('\n')) {
    const b = /^\s*[-*]\s+(.*)$/.exec(line);
    if (b) bullets.push(b[1]);
    else {
      flush();
      if (line.trim()) out.push(<p key={out.length}>{inline(line.trim())}</p>);
    }
  }
  flush();
  return <div className="la-tx">{out}</div>;
}

type Props = {
  /** Set together for the lesson-player widget; omit both for the header panel. */
  courseId?: string;
  lessonId?: string;
  /** 'header' = side panel opened from the header button (controlled via open/onOpenChange). */
  mode?: 'floating' | 'header';
  /** Admin portal panel: all courses + portal how-to (the server decides from the session role). */
  admin?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
};

const HEADER_CHIPS = [
  { title: 'Where am I in my course?', sub: 'See your progress and what’s left' },
  { title: 'What’s next?', sub: 'Find your next step in the course' },
];
const ADMIN_CHIPS = [
  { title: 'Which lessons mention OSHA?', sub: 'Search across every course' },
  { title: 'Where do I manage cohorts?', sub: 'Find a page in the admin portal' },
];

/** Lesson-player widget (floating button + panel). */
export function LessonAssistant(props: Pick<Props, 'courseId' | 'lessonId'>) {
  return <Assistant {...props} mode="floating" />;
}

/** Header panel — chat from any learner page, answering from all enrolled, unlocked courses. */
export function HeaderAssistant(props: Pick<Props, 'open' | 'onOpenChange' | 'admin'>) {
  return <Assistant {...props} mode="header" />;
}

function Assistant({
  courseId,
  lessonId,
  mode = 'floating',
  admin = false,
  open: openProp,
  onOpenChange,
}: Props) {
  const header = mode === 'header';
  const [innerOpen, setInnerOpen] = useState(false);
  const open = openProp ?? innerOpen;
  const setOpen = onOpenChange ?? setInnerOpen;
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [convId, setConvId] = useState<string | null>(null);
  const [view, setView] = useState<'chat' | 'history'>('chat');
  const [hist, setHist] = useState<{ id: string; title: string; updatedAt: string }[] | null>(null);
  const scope = courseId && lessonId ? { courseId, lessonId } : null;
  const abortRef = useRef<AbortController | null>(null);
  const idRef = useRef(0);
  const threadRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const fabRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    threadRef.current?.scrollTo({ top: threadRef.current.scrollHeight });
  }, [msgs, notice]);

  // Move focus into the panel on open and back to the button on close (the button remounts, so
  // this has to run after the render, not inside the click handler).
  const wasOpen = useRef(false);
  useEffect(() => {
    if (open) inputRef.current?.focus();
    else if (wasOpen.current) fabRef.current?.focus();
    wasOpen.current = open;
  }, [open]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const patch = (id: number, p: Partial<Msg>) =>
    setMsgs((m) => m.map((x) => (x.id === id ? { ...x, ...p } : x)));

  async function send(question: string, base: Msg[]) {
    const user: Msg = { id: ++idRef.current, role: 'user', text: question, status: 'done' };
    const bot: Msg = { id: ++idRef.current, role: 'assistant', text: '', status: 'streaming' };
    setMsgs([...base, user, bot]);
    setNotice(null);
    setBusy(true);
    const ctl = new AbortController();
    abortRef.current = ctl;
    try {
      const res = await fetch('/api/ai/lesson-assistant', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          ...(scope ?? {}),
          conversationId: convId ?? undefined,
          message: question,
        }),
        signal: ctl.signal,
      });
      if (!res.ok || !res.body) {
        setMsgs((m) => m.filter((x) => x.id !== bot.id));
        if (res.status === 429) {
          const { retryAfterSec } = await res.json().catch(() => ({ retryAfterSec: 3600 }));
          setNotice({ kind: 'limited', retryAfterSec });
        } else setNotice({ kind: 'unavailable' });
        return;
      }
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      let raw = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        raw += dec.decode(value, { stream: true });
        patch(bot.id, { text: splitSource(splitTrailer(raw).text).text });
      }
      // The server saves before it closes the stream, so from here the chat is resumable.
      setConvId(res.headers.get('x-ai-conversation'));
      const { text: rawText, trailer } = splitTrailer(raw);
      const text = splitSource(rawText).text;
      patch(bot.id, {
        text,
        status: 'done',
        kind: classify(text, !!trailer?.progress, res.headers.get('x-ai-kind')),
        cite: trailer?.cite,
        href: trailer?.href,
        dropped: trailer?.dropped,
      });
    } catch (e) {
      if (ctl.signal.aborted) patch(bot.id, { status: 'stopped' });
      else {
        setMsgs((m) => m.filter((x) => x.id !== bot.id));
        setNotice({ kind: 'unavailable' });
      }
      void e;
    } finally {
      setBusy(false);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    const q = input.trim();
    if (!q || busy || notice?.kind === 'limited') return;
    setInput('');
    void send(q, msgs);
  }

  // shortcut: regenerate sends the question again as a new turn, so the saved chat keeps both
  // answers; replace-in-place needs a server-side "drop last turn" — add if it becomes confusing.
  function regenerate(i: number) {
    if (busy || !msgs[i - 1]) return;
    void send(msgs[i - 1].text, msgs.slice(0, i - 1));
  }

  async function openHistory() {
    setView('history');
    setHist(null);
    const r = await listMyAiConversations(scope);
    if (r.ok) setHist(r.items);
    else {
      setHist([]);
      toast.error(r.error);
    }
  }

  async function resume(id: string) {
    const r = await getMyAiConversation(id);
    if (!r.ok) return void toast.error(r.error);
    setMsgs(
      r.messages.map((m) => ({
        id: ++idRef.current,
        role: m.role,
        text: m.text,
        status: 'done',
        ...(m.role === 'assistant' && {
          kind: classify(m.text, !!m.meta?.progress, m.meta?.kind ?? null),
          cite: m.meta?.cite,
          href: m.meta?.href,
          dropped: m.meta?.dropped,
        }),
      })),
    );
    setConvId(id);
    setNotice(null);
    setView('chat');
  }

  async function remove(id: string) {
    const r = await deleteMyAiConversation(id);
    if (!r.ok) return void toast.error(r.error);
    setHist((h) => h?.filter((x) => x.id !== id) ?? null);
    if (id === convId) reset(false);
  }

  function reset(announce = true) {
    abortRef.current?.abort();
    setConvId(null);
    setView('chat');
    setMsgs([]);
    setNotice(null);
    setInput('');
    if (header && announce) toast('New conversation started');
  }

  const limited = notice?.kind === 'limited';
  const close = () => setOpen(false);
  const chips = admin ? ADMIN_CHIPS : HEADER_CHIPS;
  const droppedNote = (n?: number) =>
    n ? (
      <div className="la-src">
        <Info aria-hidden /> {n} {n === 1 ? 'lesson was' : 'lessons were'} too long to include, so this
        answer may be incomplete.
      </div>
    ) : null;

  return (
    <div className="la-root">
      {!open && !header && (
        <>
          <button
            ref={fabRef}
            type="button"
            className={cn('la-fab', notice?.kind === 'unavailable' && 'la-dis')}
            aria-label="Ask the assistant"
            aria-expanded={false}
            onClick={() => setOpen(true)}
          >
            <Bot aria-hidden />
          </button>
          <span className="la-fab-lbl" aria-hidden>
            {notice?.kind === 'unavailable' ? 'AI is temporarily unavailable' : 'Ask the assistant'}
          </span>
        </>
      )}
      {open && (
        <section
          className={cn('la-w', header && 'la-panel')}
          role="dialog"
          aria-label={admin ? 'Admin assistant' : header ? 'Course assistant' : 'Lesson assistant'}
          onKeyDown={(e) => e.key === 'Escape' && close()}
          // A link inside an answer navigates away, so the header panel gets out of the way.
          onClick={(e) => header && (e.target as HTMLElement).closest('a') && close()}
        >
          <span className="la-grab" aria-hidden />
          <div className="la-wh">
            <span className="la-t">Chat with NFCAP AI</span>
            <button
              type="button"
              className="la-sq"
              aria-label={view === 'history' ? 'Back to chat' : 'Chat history'}
              aria-pressed={view === 'history'}
              disabled={busy}
              onClick={() => (view === 'history' ? setView('chat') : void openHistory())}
            >
              <History aria-hidden />
            </button>
            <button type="button" className="la-new" onClick={() => reset()}>
              <Plus aria-hidden /> New
            </button>
            <button type="button" className="la-sq" aria-label="Close assistant" onClick={close}>
              <X aria-hidden />
            </button>
          </div>
          <div className={cn('la-prog', !busy && 'la-idle')} aria-hidden>
            <i />
          </div>
          <div className="la-body">
            {view === 'history' && (
              <div className="la-hist">
                {hist === null ? (
                  <div className="la-status">
                    <LoaderCircle aria-hidden /> Loading…
                  </div>
                ) : hist.length === 0 ? (
                  <p className="la-histempty">No saved chats yet.</p>
                ) : (
                  hist.map((h) => (
                    <div key={h.id} className="la-histrow">
                      <button
                        type="button"
                        className="la-histopen"
                        onClick={() => void resume(h.id)}
                      >
                        <b>{h.title}</b>
                        <span>{new Date(h.updatedAt).toLocaleDateString()}</span>
                      </button>
                      <button
                        type="button"
                        className="la-ib"
                        aria-label={`Delete chat: ${h.title}`}
                        onClick={() => void remove(h.id)}
                      >
                        <Trash2 aria-hidden />
                      </button>
                    </div>
                  ))
                )}
              </div>
            )}
            {view === 'chat' && (
              <>
                <div ref={threadRef} className="la-thread" role="log" aria-live="polite">
                  {msgs.length === 0 && !notice && (
                    <div className="la-hello">
                      <div className="la-botbox">
                        <Bot aria-hidden />
                      </div>
                      <h4>Hi! I’m your NFCAP {admin ? 'admin' : 'learning'} assistant.</h4>
                      <p>
                        {admin
                          ? 'Ask about any course, or where to find something in the portal.'
                          : 'Ask me about your course material.'}
                      </p>
                      {header && (
                        <div className="la-chips">
                          <div className="la-chip la-info">
                            <b>{admin ? 'Ask about any course' : 'Ask about your courses'}</b>
                            <span>
                              {admin
                                ? 'Searches every course, drafts included'
                                : 'Ask anything about the material in your enrolled courses'}
                            </span>
                          </div>
                          {chips.map((c) => (
                            <button
                              key={c.title}
                              type="button"
                              className="la-chip"
                              disabled={busy || limited}
                              onClick={() => void send(c.title, msgs)}
                            >
                              <b>{c.title}</b>
                              <span>{c.sub}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                  {msgs.map((m, i) =>
                    m.role === 'user' ? (
                      <div key={m.id} className="la-user">
                        {m.text}
                      </div>
                    ) : (
                      <div key={m.id} className="la-msg">
                        <span className="la-av">
                          <Bot aria-hidden />
                        </span>
                        {m.kind === 'refusal' || m.kind === 'notfound' ? (
                          <div className="la-notice la-neutral">
                            <Info aria-hidden />
                            <div>
                              <Rich text={m.text.trim()} />
                              {m.kind === 'notfound' && (
                                <>
                                  <br />
                                  {admin
                                    ? 'If it should exist, check the Curriculum Builder.'
                                    : 'Try rephrasing, or contact your trainer.'}
                                </>
                              )}
                              {droppedNote(m.dropped)}
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="la-ans">
                              {m.status === 'streaming' && !m.text ? (
                                <>
                                  <div className="la-status">
                                    <LoaderCircle aria-hidden /> Thinking…
                                  </div>
                                  <div className="la-sk" style={{ width: '94%' }} />
                                  <div className="la-sk" style={{ width: '82%' }} />
                                  <div className="la-sk" style={{ width: '60%' }} />
                                </>
                              ) : (
                                <Rich text={m.text} />
                              )}
                              {m.cite && (
                                <div className="la-src">
                                  <Info aria-hidden /> Based on source
                                  <span className="la-srcchip">
                                    <span className="la-ic">
                                      <FileText aria-hidden />
                                    </span>
                                    {m.href ? (
                                      <Link prefetch={false} href={m.href} className="la-link">
                                        {m.cite}
                                      </Link>
                                    ) : (
                                      m.cite
                                    )}
                                  </span>
                                </div>
                              )}
                              {droppedNote(m.dropped)}
                              {m.kind === 'progress' && (
                                <div className="la-src">
                                  <ChartColumn aria-hidden /> From your progress
                                </div>
                              )}
                              {m.status === 'stopped' && (
                                <div className="la-stopped">
                                  <Square aria-hidden /> Answer stopped
                                  <button
                                    type="button"
                                    className="la-btn-ai"
                                    onClick={() => regenerate(i)}
                                  >
                                    <RefreshCw aria-hidden /> Regenerate
                                  </button>
                                </div>
                              )}
                            </div>
                            {m.status === 'done' && (
                              <div className="la-rail">
                                <button
                                  type="button"
                                  className={cn('la-ib', m.rating === 'up' && 'la-on')}
                                  aria-label="Good answer"
                                  aria-pressed={m.rating === 'up'}
                                  onClick={() =>
                                    patch(m.id, { rating: m.rating === 'up' ? undefined : 'up' })
                                  }
                                >
                                  <ThumbsUp aria-hidden />
                                </button>
                                <button
                                  type="button"
                                  className={cn('la-ib', m.rating === 'down' && 'la-on')}
                                  aria-label="Bad answer"
                                  aria-pressed={m.rating === 'down'}
                                  onClick={() =>
                                    patch(m.id, {
                                      rating: m.rating === 'down' ? undefined : 'down',
                                    })
                                  }
                                >
                                  <ThumbsDown aria-hidden />
                                </button>
                                <button
                                  type="button"
                                  className="la-ib"
                                  aria-label="Copy answer"
                                  onClick={() =>
                                    navigator.clipboard
                                      .writeText(m.text)
                                      .then(() => toast('Copied'))
                                      .catch(() => toast.error('Could not copy'))
                                  }
                                >
                                  <Copy aria-hidden />
                                </button>
                                <button
                                  type="button"
                                  className="la-ib"
                                  aria-label="Regenerate answer"
                                  disabled={busy}
                                  onClick={() => regenerate(i)}
                                >
                                  <RefreshCw aria-hidden />
                                </button>
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    ),
                  )}
                  {notice && (
                    <div className="la-msg">
                      <span className="la-av">
                        <Bot aria-hidden />
                      </span>
                      <div className="la-notice la-warn" role="alert">
                        <Clock aria-hidden />
                        {notice.kind === 'limited' ? (
                          <div>
                            <b>You’ve reached your question limit.</b>
                            <br />
                            Resets in {formatReset(notice.retryAfterSec)}.
                          </div>
                        ) : (
                          <div>
                            <b>AI is temporarily unavailable.</b>
                            <br />
                            Please try again in a moment.
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
                <form className="la-in" onSubmit={submit}>
                  <input
                    ref={inputRef}
                    className="la-f"
                    aria-label="Message"
                    maxLength={1000}
                    autoComplete="off"
                    placeholder={
                      limited ? 'Question limit reached' : busy ? 'Generating…' : 'Messages'
                    }
                    disabled={busy || limited}
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                  />
                  {busy ? (
                    <button
                      type="button"
                      className="la-go la-stop"
                      aria-label="Stop"
                      onClick={() => abortRef.current?.abort()}
                    >
                      <Square aria-hidden />
                    </button>
                  ) : (
                    <button
                      type="submit"
                      className="la-go"
                      aria-label="Send"
                      disabled={limited || !input.trim()}
                    >
                      <Send aria-hidden />
                    </button>
                  )}
                </form>
                <div className="la-pw">
                  <Sparkles aria-hidden /> Powered by <b>NFCAP</b>
                </div>
              </>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
