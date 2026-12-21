'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { AdminThreadRow } from '@/lib/actions/discussion';
import { ThreadDetail } from '@/components/learner/LessonDiscussionPanel';

const ago = (iso: string) => {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  if (m < 1440) return `${Math.round(m / 60)}h ago`;
  return `${Math.round(m / 1440)}d ago`;
};

/** Admin/coordinator Discussion tab (docs/plans/lesson-discussion-plan.md). Threads can be shown
 * newest-first or grouped by lesson; a thread opens in place so staff can reply and hide posts
 * without going through the learner player. */
export function CourseDiscussion({
  courseId,
  threads,
  view,
  unanswered,
}: {
  courseId: string;
  threads: AdminThreadRow[];
  view: 'recent' | 'lesson';
  unanswered: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState<string | null>(null);
  const base = `/admin/courses/${courseId}?tab=discussion`;
  const href = (v: string, u: boolean) =>
    `${base}${v === 'lesson' ? '&view=lesson' : ''}${u ? '&unanswered=1' : ''}`;

  if (open)
    return (
      <div className="ld max-w-2xl">
        <ThreadDetail
          threadId={open}
          isStaff
          backLabel="← All discussion"
          onBack={() => {
            setOpen(null);
            router.refresh();
          }}
        />
      </div>
    );

  const shown = unanswered ? threads.filter((t) => t.replyCount === 0 && !t.hidden) : threads;
  const groups = new Map<string, AdminThreadRow[]>();
  for (const t of shown) groups.set(t.lessonId, [...(groups.get(t.lessonId) ?? []), t]);

  const row = (t: AdminThreadRow, label: boolean) => (
    <li key={t.id}>
      <button
        type="button"
        onClick={() => setOpen(t.id)}
        className="flex w-full flex-col gap-1 px-1 py-4 text-left hover:bg-muted/40"
      >
        {label && (
          <span className="text-xs text-muted-foreground">
            {t.sectionTitle} · {t.lessonTitle}
          </span>
        )}
        <span className="font-medium">
          {t.title}
          {t.hidden && <span className="ml-2 text-xs text-muted-foreground">(hidden)</span>}
        </span>
        <span className="flex items-center gap-3 text-xs text-muted-foreground">
          {t.repliers.length > 0 && (
            <span className="ld-avatars">
              {t.repliers.map((c, i) => (
                <i key={i}>{c}</i>
              ))}
            </span>
          )}
          <span>
            {t.authorName} · {t.replyCount} {t.replyCount === 1 ? 'reply' : 'replies'} ·{' '}
            {t.likeCount} {t.likeCount === 1 ? 'like' : 'likes'} ·{' '}
            {t.lastReplyAt ? `Last reply ${ago(t.lastReplyAt)}` : `Posted ${ago(t.createdAt)}`}
          </span>
        </span>
      </button>
    </li>
  );

  const chip = (on: boolean) =>
    `rounded-full border px-3 py-1 text-xs font-medium ${on ? 'bg-foreground text-background' : 'text-muted-foreground hover:text-foreground'}`;

  return (
    <section className="flex max-w-2xl flex-col gap-4" aria-label="Discussion">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">
          Discussion{' '}
          <span className="ml-1 rounded bg-muted px-1.5 py-0.5 text-xs">{threads.length}</span>
        </h2>
        <div className="flex flex-wrap gap-2">
          <Link href={href('recent', unanswered)} className={chip(view === 'recent')}>
            Recent
          </Link>
          <Link href={href('lesson', unanswered)} className={chip(view === 'lesson')}>
            By lesson
          </Link>
          <Link href={href(view, !unanswered)} className={chip(unanswered)}>
            No replies yet
          </Link>
        </div>
      </div>

      {shown.length === 0 && (
        <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
          {unanswered ? 'Every thread has a reply.' : 'No discussion yet.'}
        </p>
      )}

      {view === 'recent' ? (
        <ul className="divide-y">{shown.map((t) => row(t, true))}</ul>
      ) : (
        [...groups.values()].map((g) => (
          <div key={g[0].lessonId}>
            <h3 className="border-b pb-2 text-sm font-semibold">
              {g[0].sectionTitle} · {g[0].lessonTitle}{' '}
              <span className="font-normal text-muted-foreground">({g.length})</span>
            </h3>
            <ul className="divide-y">{g.map((t) => row(t, false))}</ul>
          </div>
        ))
      )}
    </section>
  );
}
