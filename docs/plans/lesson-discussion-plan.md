# Lesson Discussion — plan (2026-12-18)

**Status: approved 2026-12-18 and built (uncommitted) on `fix/ui-polish-2026-12-18`.** Migration `20261218200000` applied live.
Deviations from the plan: no RLS (access checked in the server actions, like `LessonFile`; nothing here is PII); no `DiscussionView`, so no "views" column; admin tab is a read-only overview that links into the lesson player, where staff reply and hide/unhide.

Context: the lesson player's side panel already has a **Discussion** tab that is a stub ("No discussion
on this lesson yet."). The **File** tab is built (`LessonFilesPanel`). Admin has no discussion view yet.

## Decisions

| # | Question | Decision |
| --- | --- | --- |
| 1 | Who sees posts | Everyone enrolled in the course who has it unlocked (same rule as `getLessonFileUrl`). Not cohort-scoped in v1. |
| 2 | Attached to | A lesson. Admin gets a course-wide view that groups threads by section/lesson. |
| 3 | Attachments (image/video/mic) | Out of v1. Text only. |
| 4 | Dislike | No. Like only. |
| 5 | Notifications | Yes. A reply notifies the thread author, via the existing notifications write path. Admin replies notify too. |
| 6 | Realtime | No. Refresh-to-see-latest, as with admin authoring pages. |
| 7 | Moderation | Admin and coordinator can hide any post. Learners can delete their own. |

## Data (one migration)

- `DiscussionPost`: `id`, `lessonId` (FK, cascade), `authorId` (Supabase user id, app-enforced like
  `Enrollment.learnerId`), `parentId?` (null = thread, set = reply; replies are one level deep),
  `title?` (threads only), `body`, `hiddenAt?`, `hiddenBy?`, `createdAt`, `updatedAt`.
  Indexes: `(lessonId, createdAt)`, `(parentId)`.
- `DiscussionLike`: `postId`, `userId`, unique `(postId, userId)`.
- `DiscussionView` (`threadId`, `userId`, unique pair): only for the admin "views" column. Droppable
  from v1 if we'd rather not.
- Counts (likes, replies, last reply) are derived in one grouped query per lesson, not stored.
  Follow `CLAUDE.md` perf rule 4: no per-thread queries in a loop.

**RLS.** Posts are readable by enrolled/unlocked learners plus staff, so this is not owner-only like
`AiConversation`. Write goes through `withRlsContext`. Policy sketch: SELECT if the user can access the
lesson's course or is staff; INSERT only as yourself and only if you can access the course; UPDATE/DELETE
own rows, with hide restricted to admin/coordinator. Reuse the course-access check that
`getLessonFileUrl` uses rather than inventing a second copy of the rule (`CLAUDE.local.md` #9).

## Server (`src/lib/actions/discussion.ts`, `src/lib/data/discussion.ts`)

- `listThreads(lessonId, q?)`, `getThread(threadId)` (marks a view), `createThread`, `createReply`,
  `toggleLike`, `deleteOwnPost`, `hidePost` (staff).
- Expected failures (empty body, no access, rate limit) **return** `{ ok, error }`, not throw
  (`CLAUDE.md` error-handling convention). Access-control failures throw.
- Validation at the boundary: trim, title ≤ 140 chars, body ≤ 4000 chars, plain text only (render as
  text, never `dangerouslySetInnerHTML`).
- Light anti-spam: reuse the in-memory per-user rate limit pattern from the AI route (e.g. 20 posts/hour).
  Known limit: per-instance, same as the AI one.
- Reply emits a notification to the thread author (skip when replying to yourself).

## Learner UI (Discussion tab in `LessonPlayerView.tsx`, new `LessonDiscussionPanel.tsx`)

Matches the reference:
1. Search box (filters title/body client-side).
2. Composer: title + description + Send. Collapsed to one line until focused.
3. Thread list: title, 2-line body preview, like button + count, "N replies · last reply 32m ago",
   a "Your post" tag on own threads.
4. Click a thread opens a detail view inside the same panel (back arrow), listing replies and a reply box.
5. Own posts show Delete. Hidden posts render as "Removed by a moderator" so reply counts still make sense.

Styles go in `design-system.css` under `.ld-*`, following the `.lp-*` / `.la-*` convention.
The panel is narrow (about 300-380px), so the thread detail must be a view swap, not a side-by-side.

## Admin UI

- New **Discussion** tab on the admin course page: threads grouped by section and lesson, each row showing
  title, reply count, views, last reply, like count (matches the admin reference).
- Open a thread to read it, reply, hide/unhide a post.
- Filters: lesson, "no replies yet" (the useful one for staff). Sort: recent.
- Coordinator access: read + hide, same data layer.

## Build order

1. Migration + RLS, apply to the live DB, verify with SQL (`pg_policies`) and a script, as for
   `20261218100000`. Run `prisma migrate status` first.
2. Data/actions + unit tests (access rule, one-level replies, like toggle idempotence, hide).
3. Learner panel.
4. Admin tab.
5. Notification on reply.
6. Browser check as learner and admin (demo logins may be drifted, `CLAUDE.local.md` #13).

## Risks and open items

- Learner-to-learner text is user-generated content with no profanity or PII filter in v1. WIOA learners
  may post personal details. Moderation is manual hide only. Worth NFCAP confirming that is acceptable
  before real learners.
- No attachments, no edit-after-post, no @mentions in v1.
- Full test suite cannot run locally (no Docker); RLS and the data layer would be verified live by script.
- Deleting a lesson cascades its discussion. Intended, but admins should know.
