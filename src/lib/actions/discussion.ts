'use server';

import { prisma } from '@/lib/prisma';
import { getRole } from '@/lib/supabase/server';
import { getUserDirectory } from '@/lib/data/learners';
import { emitNotification } from '@/lib/notifications/emit';
import { requireUser } from './guard';

/** Lesson discussion (docs/plans/lesson-discussion-plan.md). Expected failures return
 * `{ ok: false }` (CLAUDE.md error-handling convention). Access = same rule as getLessonFileUrl:
 * published, and a RESTRICTED course needs a CourseUnlock; ADMIN/WIOA_COORDINATOR always pass. */
type Result<T> = ({ ok: true } & T) | { ok: false; error: string };

export type DiscussionPostView = {
  id: string;
  title: string | null;
  body: string;
  authorName: string;
  isStaff: boolean;
  mine: boolean;
  hidden: boolean;
  createdAt: string;
  likeCount: number;
  liked: boolean;
  replyCount: number;
  lastReplyAt: string | null;
  /** Initials of up to 3 distinct people who replied, for the avatar stack. */
  repliers: string[];
};

const STAFF = ['ADMIN', 'WIOA_COORDINATOR'];
const TITLE_MAX = 140;
const BODY_MAX = 4000;
const REMOVED = 'Removed by a moderator.';

// shortcut: per-instance in-memory limit (20 posts/hour/user), same as the AI route; move to a
// shared store when running 2+ instances matters.
const posts = new Map<string, number[]>();
function overLimit(userId: string) {
  const now = Date.now();
  const recent = (posts.get(userId) ?? []).filter((t) => now - t < 3_600_000);
  recent.push(now);
  posts.set(userId, recent);
  return recent.length > 20;
}

async function actor() {
  const user = await requireUser();
  const role = getRole(user) ?? '';
  return { id: user.id, role, staff: STAFF.includes(role) };
}

async function canAccessLesson(a: { id: string; staff: boolean }, lessonId: string) {
  const lesson = await prisma.lesson.findUnique({
    where: { id: lessonId },
    select: {
      title: true,
      section: {
        select: { course: { select: { id: true, slug: true, isPublished: true, access: true } } },
      },
    },
  });
  if (!lesson) return null;
  const course = lesson.section.course;
  if (!a.staff) {
    if (!course.isPublished) return null;
    if (course.access === 'RESTRICTED') {
      const unlock = await prisma.courseUnlock.findUnique({
        where: { learnerId_courseId: { learnerId: a.id, courseId: course.id } },
      });
      if (!unlock) return null;
    }
  }
  return { title: lesson.title, course };
}

type Row = {
  id: string;
  title: string | null;
  body: string;
  authorId: string;
  hiddenAt: Date | null;
  createdAt: Date;
  likes: { userId: string }[];
  replies?: { createdAt: Date; authorId: string }[];
};

async function toView(
  rows: Row[],
  a: { id: string; staff: boolean },
): Promise<DiscussionPostView[]> {
  const dir = await getUserDirectory();
  return rows.map((r) => {
    const who = dir.get(r.authorId);
    const hidden = r.hiddenAt !== null;
    const last = r.replies?.reduce<Date | null>(
      (m, x) => (!m || x.createdAt > m ? x.createdAt : m),
      null,
    );
    return {
      id: r.id,
      title: r.title && hidden && !a.staff ? REMOVED : r.title,
      body: hidden && !a.staff ? REMOVED : r.body,
      authorName: who?.name ?? 'Former user',
      isStaff: STAFF.includes(who?.role ?? ''),
      mine: r.authorId === a.id,
      hidden,
      createdAt: r.createdAt.toISOString(),
      likeCount: r.likes.length,
      liked: r.likes.some((l) => l.userId === a.id),
      replyCount: r.replies?.length ?? 0,
      lastReplyAt: last ? last.toISOString() : null,
      repliers: [...new Set(r.replies?.map((x) => x.authorId))]
        .slice(0, 3)
        .map((id) => (dir.get(id)?.name ?? '?').trim().charAt(0).toUpperCase()),
    };
  });
}

export async function listThreads(
  lessonId: string,
): Promise<Result<{ threads: DiscussionPostView[] }>> {
  const a = await actor();
  if (!(await canAccessLesson(a, lessonId)))
    return { ok: false, error: 'Discussion is not available.' };
  const rows = await prisma.discussionPost.findMany({
    where: { lessonId, parentId: null },
    orderBy: { createdAt: 'desc' },
    include: {
      likes: { select: { userId: true } },
      replies: { where: { hiddenAt: null }, select: { createdAt: true, authorId: true } },
    },
  });
  return { ok: true, threads: await toView(rows, a) };
}

export async function getThread(
  threadId: string,
): Promise<Result<{ thread: DiscussionPostView; replies: DiscussionPostView[] }>> {
  const a = await actor();
  const row = await prisma.discussionPost.findFirst({
    where: { id: threadId, parentId: null },
    include: {
      likes: { select: { userId: true } },
      replies: {
        orderBy: { createdAt: 'asc' },
        include: { likes: { select: { userId: true } } },
      },
    },
  });
  if (!row || !(await canAccessLesson(a, row.lessonId)))
    return { ok: false, error: 'Thread not found.' };
  const { replies, ...thread } = row;
  const [t] = await toView([{ ...thread, replies }], a);
  return { ok: true, thread: t, replies: await toView(replies, a) };
}

export async function createThread(
  lessonId: string,
  title: string,
  body: string,
): Promise<Result<{ id: string }>> {
  const a = await actor();
  title = title.trim();
  body = body.trim();
  if (!title || !body) return { ok: false, error: 'Add a title and a description.' };
  if (title.length > TITLE_MAX || body.length > BODY_MAX)
    return { ok: false, error: 'That post is too long.' };
  if (!(await canAccessLesson(a, lessonId)))
    return { ok: false, error: 'Discussion is not available.' };
  if (overLimit(a.id)) return { ok: false, error: 'You are posting too fast. Try again later.' };
  const row = await prisma.discussionPost.create({
    data: { lessonId, authorId: a.id, title, body },
    select: { id: true },
  });
  return { ok: true, id: row.id };
}

export async function createReply(threadId: string, body: string): Promise<Result<{ id: string }>> {
  const a = await actor();
  body = body.trim();
  if (!body) return { ok: false, error: 'Write a reply first.' };
  if (body.length > BODY_MAX) return { ok: false, error: 'That reply is too long.' };
  const thread = await prisma.discussionPost.findFirst({
    where: { id: threadId, parentId: null },
    select: { id: true, lessonId: true, authorId: true, title: true, hiddenAt: true },
  });
  const access = thread && (await canAccessLesson(a, thread.lessonId));
  if (!thread || !access) return { ok: false, error: 'Thread not found.' };
  if (thread.hiddenAt) return { ok: false, error: 'This thread was removed.' };
  if (overLimit(a.id)) return { ok: false, error: 'You are posting too fast. Try again later.' };
  const row = await prisma.discussionPost.create({
    data: { lessonId: thread.lessonId, authorId: a.id, parentId: thread.id, body },
    select: { id: true },
  });
  if (thread.authorId !== a.id) {
    const dir = await getUserDirectory();
    // A failed notification must not fail the reply that was already saved.
    await emitNotification({
      userId: thread.authorId,
      type: 'DISCUSSION_REPLY',
      title: `${dir.get(a.id)?.name ?? 'Someone'} replied to your post`,
      body: thread.title ?? 'Lesson discussion',
      link: `/learner/courses/${access.course.slug}/learn/${thread.lessonId}`,
    }).catch(() => {});
  }
  return { ok: true, id: row.id };
}

export async function toggleLike(postId: string): Promise<Result<{ liked: boolean }>> {
  const a = await actor();
  const post = await prisma.discussionPost.findUnique({
    where: { id: postId },
    select: { lessonId: true },
  });
  if (!post || !(await canAccessLesson(a, post.lessonId)))
    return { ok: false, error: 'Post not found.' };
  const key = { postId_userId: { postId, userId: a.id } };
  const had = await prisma.discussionLike.findUnique({ where: key });
  if (had) await prisma.discussionLike.delete({ where: key });
  else await prisma.discussionLike.create({ data: { postId, userId: a.id } });
  return { ok: true, liked: !had };
}

/** Authors delete their own posts (a thread takes its replies with it). */
export async function deleteOwnPost(postId: string): Promise<Result<object>> {
  const a = await actor();
  const { count } = await prisma.discussionPost.deleteMany({
    where: { id: postId, authorId: a.id },
  });
  return count ? { ok: true } : { ok: false, error: 'Post not found.' };
}

/** Staff only: hide/unhide any post. Reversible, so the audit trail survives. */
export async function setPostHidden(postId: string, hidden: boolean): Promise<Result<object>> {
  const a = await actor();
  if (!a.staff) return { ok: false, error: 'Not allowed.' };
  const { count } = await prisma.discussionPost.updateMany({
    where: { id: postId },
    data: hidden ? { hiddenAt: new Date(), hiddenBy: a.id } : { hiddenAt: null, hiddenBy: null },
  });
  return count ? { ok: true } : { ok: false, error: 'Post not found.' };
}

export type AdminThreadRow = DiscussionPostView & {
  lessonId: string;
  lessonTitle: string;
  sectionTitle: string;
};

/** Admin/coordinator course-wide view: every thread, with where it lives. */
export async function listCourseThreads(
  courseSlug: string,
): Promise<Result<{ threads: AdminThreadRow[] }>> {
  const a = await actor();
  if (!a.staff) return { ok: false, error: 'Not allowed.' };
  const rows = await prisma.discussionPost.findMany({
    where: { parentId: null, lesson: { section: { course: { slug: courseSlug } } } },
    orderBy: { createdAt: 'desc' },
    include: {
      likes: { select: { userId: true } },
      replies: { select: { createdAt: true, authorId: true } },
      lesson: { select: { title: true, section: { select: { title: true } } } },
    },
  });
  const views = await toView(rows, a);
  return {
    ok: true,
    threads: views.map((v, i) => ({
      ...v,
      lessonId: rows[i].lessonId,
      lessonTitle: rows[i].lesson.title,
      sectionTitle: rows[i].lesson.section.title,
    })),
  };
}
