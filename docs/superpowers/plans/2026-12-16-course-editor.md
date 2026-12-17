# Course Overview + Editor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Split browsing a course (read-only overview) from editing it (document-style editor with autosave and an explicit Publish), and close draft courses to learners.

**Architecture:** `/admin/courses/[courseId]` becomes a server-rendered overview; `/admin/courses/[courseId]/edit` hosts the existing builder, which phases 3-5 reshape in place. Publish rules live in one server action. Draft access is enforced in one learner route layout plus `getOrCreateEnrollment`.

**Tech Stack:** Next.js 16 (cacheComponents), React 19, Prisma 7, Supabase, Tailwind 4, `@dnd-kit` (installed), Tiptap (phase 5 only), Vitest.

**Spec:** `docs/superpowers/specs/2026-12-16-course-editor-design.md` (main checkout). Visual reference: `temp_ss/mockups/course-editor-journey.html` (main checkout, visual only).

## Global Constraints

- One PR per phase. User checks the UI before the next phase starts. Never commit to `stage`.
- Work in a git worktree on a new branch. Do not commit, stash or check out over the main checkout's uncommitted work.
- Only schema change: nullable `Course.thumbnail` (phase 3). `prisma migrate status` against the live DB first, report it before applying. (2026-12-16: 52 migrations, up to date.)
- Block types: the existing 8 only. No Checklist, no Callout.
- Expected failures return `{ ok: true } | { ok: false; error: string }`; throw only for access control / not-found.
- Every new route segment gets a `loading.tsx`. No `force-dynamic`.
- No new dependencies except Tiptap (phase 5).
- UI is "done" only after being clicked through with `agent-browser`.
- Vitest needs Docker Postgres; where it isn't available, say so and let CI run it.

## Review Focus

1. Learner already enrolled when a course is unpublished: no dead "Continue" links anywhere; access returns on republish. (Task 3)
2. Publish called directly (course list toggle, not the dialog) on an empty course: refused server-side with reasons. (Task 2)
3. Typing in a lesson and navigating away inside the 800ms debounce: the edit is flushed, not lost. (Phase 4)
4. Video lesson with text blocks after the video: learner sees the text. (Phase 4)
5. Old plain-text block containing `<` or `<script>`: renders as literal text after Tiptap lands. (Phase 5)

---

## Branch setup (Task 0)

The builder being redesigned is **not committed anywhere**: `LessonEditorPage` and `lessons/*` exist only in the main checkout's working tree. `feature/weekly-hours-tracking` is also 33 commits ahead of `origin/stage` and unpushed.

- [ ] `git worktree add ../nfcap_lms-course-editor -b feature/course-editor-p2 0442074`
- [ ] Copy (read-only from the main checkout) the uncommitted course-builder files into the worktree: `src/app/admin/courses/**`, `src/components/admin/CurriculumBuilderView.tsx`, `src/lib/actions/courses.ts`, `src/components/admin-shell/quick-create/NewCourseDialog.tsx`, `src/components/admin-ui/breadcrumb.tsx`, `src/components/ui/{DataTable.tsx,DataTableCard.tsx,index.ts}`; add any further uncommitted file only if `tsc` or the screens need it, and list it in the commit body.
- [ ] `npm ci`, copy `.env*`, `npx prisma generate`; `npx tsc --noEmit` passes.
- [ ] Commit as `chore: baseline existing course-builder work` — no feature changes in this commit, so the PR diff stays readable.
- [ ] Open both screens in the browser; they match the main checkout.

PRs stack on `feature/weekly-hours-tracking` (needs pushing) until that branch reaches `stage`.

---

# Phase 2: overview, /edit, Publish, drafts closed

### Task 1: Route split

**Files:**
- Create: `src/app/admin/courses/[courseId]/edit/page.tsx` (today's `page.tsx`, moved), `edit/loading.tsx`
- Rewrite: `src/app/admin/courses/[courseId]/page.tsx` (overview)
- Create: `src/components/admin/CourseOverviewPanel.tsx` (server component; "Page content" uses native `<details>`)
- Modify: `CurriculumBuilderView.tsx` (`backHref` → `/admin/courses/${slug}/edit?section=${id}`), `NewCourseDialog.tsx` (push → `/edit`), `AdminCoursesView.tsx` ("Edit curriculum" → `/edit`; row click stays → overview), `src/lib/actions/curriculum.ts:13` and `src/lib/actions/courseSessions.ts:72,88` (revalidate `/edit` as well), `tests/e2e/admin-schedule-session.spec.ts:27,56` (goto `/edit`)

**Interfaces:**
- Produces: `/admin/courses/[courseId]/edit?section=<sectionId>` passes `section` as the existing `initialSectionId` prop.
- Produces: `CourseOverviewPanel({ course }: { course: AdminCourse })`.

- [ ] Move the builder page to `/edit`, read `searchParams.section`, `notFound()` on unknown slug.
- [ ] Build the overview per spec goal 1: Draft/Published badge, title, category + access tags, description with Read more, "N sections & M lessons", estimated duration (sum of `durationMinutes + handsOnMinutes`), certificate line, expandable sections, action card with Preview (`/learner/courses/${id}?preview=1`, new tab) and Edit.
- [ ] Update the links, revalidations and e2e paths listed above.
- [ ] Verify with `agent-browser`, by clicking: list row → overview → Edit → add lesson → save → lands back on `/edit?section=` with that section open. New course → `/edit`.
- [ ] Commit.

### Task 2: Publish with server-side checklist; new courses start Draft

**Files:**
- Modify: `src/lib/actions/courses.ts`, `src/app/admin/courses/AdminCoursesView.tsx` (check `result.ok`; label "Draft")
- Create: `src/lib/publish-check.ts`, `src/components/admin/PublishButton.tsx` (mounted in the `/edit` header)
- Test: `tests/unit/publish-check.test.ts` (pure, no DB)

**Interfaces:**
- `publishBlockers(c: { description: string; sections: { lessons: unknown[] }[] }): string[]`
- `setCoursePublished(slug: string, published: boolean): Promise<{ ok: true } | { ok: false; error: string }>`
- `PublishButton({ course }: { course: AdminCourse })`

- [ ] Write the failing test:

```ts
const lesson = {};
expect(publishBlockers({ description: '', sections: [] })).toEqual([
  'Add at least one section', 'Add at least one lesson', 'Add a description',
]);
expect(publishBlockers({ description: '   ', sections: [{ lessons: [lesson] }] })).toEqual(['Add a description']);
expect(publishBlockers({ description: 'x', sections: [{ lessons: [] }] })).toEqual(['Add at least one lesson']);
expect(publishBlockers({ description: 'x', sections: [{ lessons: [] }, { lessons: [lesson] }] })).toEqual([]);
```

- [ ] Run it, see it fail; implement; see it pass.
- [ ] `setCoursePublished`: after `requireAdmin()`, when `published` is true load description + lesson ids with a narrow `select` and return `{ ok: false, error: blockers.join('. ') }` if any. Unpublish is never blocked. Also revalidate the overview, `/edit` and `/learner/courses/${slug}`.
- [ ] `createCourse`: set `isPublished: false` (schema default is `true`; leave the schema alone).
- [ ] `PublishButton`: Publish opens a `Dialog` with the three checks ticked/unticked, confirm disabled while blockers exist. Published course shows Unpublish with a confirm that says enrolled learners lose access until republished.
- [ ] Verify with `agent-browser`: empty course is refused from both the dialog and the list menu; filled course publishes; unpublish works.
- [ ] Commit.

### Task 3: Close drafts to learners

**Files:**
- Create: `src/app/learner/courses/[courseId]/layout.tsx` (one gate for course page, player, quiz, evidence, attempts)
- Modify: `src/lib/actions/progress.ts` (`getOrCreateEnrollment` + `markHandsOnAttendance`), `src/app/learner/page.tsx`, `src/app/learner/my-learning/page.tsx`, `src/lib/data/search.ts:54` (learner branch: published only)
- Test: `tests/unit/enrollment-gating.test.ts` (extend, using its existing fixtures)
- Unchanged on purpose: certificates and portfolio (earned work stays visible), all admin views, weekly-schedule offsets.

**Interfaces:**
- `getOrCreateEnrollment(learnerId: string, courseSlug: string, opts?: { allowDraft?: boolean })`; only `markHandsOnAttendance` passes `allowDraft: true`.
- Refusal message: `This course is not available right now.`

- [ ] Write failing tests:
  - `refuses to enroll in an unpublished course`: `enroll(slug)` → `{ ok: false, error: 'This course is not available right now.' }` and 0 enrollment rows.
  - `an enrolled learner cannot complete a lesson while the course is unpublished`: `markLessonComplete` → `ok: false`; republish → `ok: true`.
- [ ] Run (or record that Docker is unavailable and CI will); implement the check in `getOrCreateEnrollment`.
- [ ] Layout: select `isPublished` by slug; if false and `getRole(user) !== 'ADMIN'` → `notFound()`. Missing slug falls through to the pages' existing handling.
- [ ] Filter unpublished courses out of Home, My Learning and learner search results.
- [ ] Before the PR: count enrollments on currently unpublished courses in the live DB (read-only) and report it, since those learners lose access on deploy.
- [ ] Verify with `agent-browser` as a learner: draft URL, `/learn/<id>`, `/quiz`, `/evidence` all not-found; no card for it on Home or My Learning; republish brings it back. As admin: Preview of a draft still opens.
- [ ] `npm run lint`, `npx tsc --noEmit`, commit. **Stop: user checks the UI.**

---

# Phase 3: top bar, nested rail, thumbnail

Branch off phase 2. Each task is expanded to step level at the start of the phase, against the code as phase 2 left it.

- **Task 4: Editor top bar.** `src/components/admin/course-editor/EditorTopBar.tsx`: back to overview, "Edited <date>", title + badge, save-state slot (`aria-live="polite"`, live from phase 4), Preview, existing `PublishButton`. Replaces the `/edit` header.
- **Task 5: Nested rail.** Extract `LeftRail` to `course-editor/EditorRail.tsx`: sections with round +, numbered lesson cards on a guide line, "+ Add lesson" row, hairline groups, chevrons on panel rows. Lesson ⋮: Duplicate (new action `duplicateLesson(courseSlug, lessonId)` in `curriculum.ts`, copies blocks, inserted after the source) and Delete (existing). "Add your first section" empty state. Drawer under 1024px.
- **Task 6: Thumbnail, Gallery.** Report `migrate status`, wait for OK, then migration `Course.thumbnail String?`. Gallery keys → CSS in one `src/lib/course-thumbnails.ts`; one `CourseThumbnail` component used by General Information, overview, course list, learner cards, with colour fallback. Action `setCourseThumbnail(slug, value: string | null)` validates the key server-side.
- **Task 7: Thumbnail, Upload.** New public bucket, admin-only action, JPG/PNG/WebP ≤ 2 MB checked server-side, 16:9 crop client-side on canvas, % progress. Remove/replace deletes the old object.
- Browser check, **stop: user checks the UI.**

# Phase 4: inline lesson canvas + autosave

- **Task 8: Canvas.** `course-editor/LessonCanvas.tsx`, extracted from `LessonEditorPage`, selected by `?lesson=<id>`. New lesson = one empty text block. Gutter + and ⠿ (`@dnd-kit`), block menu: Duplicate, Move up, Move down, Delete. Classroom / Hands-on chips.
- **Task 9: Autosave.** One `useAutosave` hook: 800ms debounce for text, immediate for structure, writes serialized per lesson, flush on lesson switch and unmount, `beforeunload` while dirty, failure toasts and stays "Not saved". Unit test: two quick edits = one write with the last value; a failed write stays dirty. General Information moves onto the same hook and loses its Save button.
- **Task 10: Derived type + player fix (same commit).** Pure `deriveLessonType(current, blocks)`: `resource` stays; first block video → `video`, image → `image`, else `text`; unit-tested. Remove the Type dropdown. `LessonPlayerView` renders `blocks.slice(1)` under the video.
- **Task 11: Redirects.** `lessons/[lessonId]` → `/edit?lesson=<id>`, `lessons/new?section=<id>` → `/edit?section=<id>&newLesson=1`. Delete the old editor page code.
- Browser check including type-then-navigate and a video+text lesson as a learner. **Stop: user checks the UI.**

# Phase 5: text selection toolbar (own PR)

- **Task 12: Editing.** Tiptap on text blocks only: Normal/H1-H3, fixed colours + highlights, bold, italic, underline, strike, link (http/https only). Stored as Tiptap JSON in the existing `ContentBlock.content`; no schema change.
- **Task 13: Safe rendering.** `renderRichText(content: string): React.ReactNode` builds React elements from an allowlist of nodes and marks, no `dangerouslySetInnerHTML`. Content that isn't a Tiptap doc renders as plain text. Unit tests: plain string, `<script>` string, `javascript:` link dropped, unknown node dropped, colour outside the fixed set dropped. Used by `LessonContent` and any other place that prints `block.content`.
- Browser check as admin and learner, with one old lesson and one new. **Stop: user checks the UI.**
