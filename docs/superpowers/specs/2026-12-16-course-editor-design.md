# Course overview + editor redesign — design

Date: 2026-12-16. Status: approved 2026-12-16. References: the user's 6 screenshots (editor canvas,
top bar, pages rail, our existing rail, content canvas, course overview) dated 2026-12-16.

## Intent
Admins get lost because browsing and editing a course are the same screen
(`/admin/courses/[courseId]` is the builder). Make course building feel like writing a document:
create a course → land in an editor → add sections/lessons → Publish. A separate read-only
overview is the course's home.

## Goals
1. **Overview page** at `/admin/courses/[courseId]` matching the reference: status badge, title,
   category/access tags, description (Read more), "Details Content" block (N sections & M lessons,
   estimated duration, certificate), "Page content" list (sections, each expandable to its
   lessons), and an action card with **Preview** and **Edit**. Thumbnail only if the course has
   an image already.
2. **Editor** at `/admin/courses/[courseId]/edit`, three zones:
   - **Top bar**: back arrow (to overview), "Edited <date>", course title + Draft/Published
     badge, save-state ("Saving…" / "Saved"), Preview, Publish (or Unpublish).
   - **Left rail**: General Information; Sections (round + button, same as for lessons), each one row (title only, no lesson count)
     with its numbered lesson cards indented beneath on a guide line, ending in a labelled
     "+ Add lesson" row (no second round +, it read as "add section"); Assessment Criteria; Sessions;
     Knowledge Assessment. Same entries as today. Groups are separated by hairline dividers, not
     wrapped in bordered cards (only lessons are cards). Rows that open a panel (General Information,
     Assessment Criteria, Sessions, Knowledge Assessment) show a right chevron.
   - **Right canvas**: selecting a lesson edits it inline (title, duration, content blocks
     with the existing add-block picker). Other entries render their existing panels.
3. **Autosave** everywhere in the editor; no Save button. Debounced text edits (~800ms) and
   immediate structural changes; errors toast and keep the unsaved state visible.
4. **Publish** is explicit, in the top bar. Opens a checklist dialog: ≥1 section, ≥1 lesson,
   description present. Blocks with reasons if unmet. Unpublish allowed. Courses start Draft.
5. **Create flow**: New Course dialog → redirect to `/edit` with General Information selected and an
   "Add your first section" empty state.

6. **Thumbnail picker**. General Information shows the thumbnail as a banner at the top with
   **Update** and **Remove** buttons (or "Add thumbnail" when unset); uploads show progress in %. No
   "Reposition": it would need another column, so crop at upload. Also shown on overview, course
   list and learner cards, with a colour fallback when unset. Dialog tabs: **Gallery** (colour/gradient swatches +
   CSS flooring patterns — no photos needed, none exist yet; real trade photos can be added to the
   gallery later) and **Upload** (new public Supabase bucket, JPG/PNG/WebP ≤ 2 MB, 16:9 crop,
   server-side admin check). Stored as one nullable `Course.thumbnail` string (gallery key or
   upload path) — the only schema change in this design; check `prisma migrate status` against the
   live DB before applying. No Unsplash (needs API key/proxy/attribution; stock photos don't fit).
   Build in phase 3, Upload after Gallery.

**Lesson canvas** (mockup step 5 is the visual reference):
- Document-style, no boxes around blocks. A new lesson opens as a blank page with one empty text
  block ("Write something here…").
- Hovering or focusing a block shows **+** and **⠿** in the left gutter (always visible on touch).
  + opens the type picker and inserts below (replaces the block if it is an empty text block). ⠿
  drags to reorder (`@dnd-kit`, already installed); clicking it opens Duplicate, Move up, Move down,
  Delete. Menus close on outside click and Esc.
- Block types are the existing eight only: Text, Heading 1/2/3, Bullet list, Numbered list, Image,
  Video. No Checklist or Callout.
- Selecting text opens a toolbar: Text ▾ (Normal, H1–H3), Color ▾ (small fixed set of text colours
  and highlights), bold, italic, underline, strikethrough, link (http/https only). Planned with
  Tiptap; learner-side rendering must sanitize, and existing plain-text blocks must keep rendering.
  The mockup's `execCommand` is throwaway.
- Each lesson row in the rail has a **⋮** menu: Duplicate, Delete. There is no separate "Delete
  lesson" button on the canvas.

Under the lesson title, one row of chips: the read-only type label, **Classroom** minutes
(`durationMinutes`, editable in the chip) and **Hands-on** minutes (`handsOnMinutes`, editable and
removable; when 0 it shows as "+ Add hands-on time"). Both times are per lesson; sections have none.

7. **No lesson "Type" dropdown.** It duplicates the Video block. Type is derived on save from the
   first block (video → `VIDEO`, image → `IMAGE`, otherwise `TEXT`) and shown as a read-only label
   ("Video lesson"). A lesson that is already `RESOURCE` stays `RESOURCE`.
8. **Drafts are closed to learners.** Today nothing on the learner course page, lesson player or
   `getOrCreateEnrollment` checks `isPublished`, so anyone with the URL can open and enroll in an
   unpublished course. Fixed with the Publish action (phase 2): non-admins get not-found on a draft
   and enrolling is refused server-side. Learners already enrolled in a course that is later
   unpublished also lose access until it is republished.

## Closed question
A new course starts empty, with "Add your first section" (option B). Rejected: auto-seeding a hidden
"Section 1" (A), which saves a click but changes the rail's shape when a second section is added.

## Non-goals
Statistics chart, trainers, Assign button, "Report Issue"/"Discussion" tabs, collaborator avatars,
version history, zoom, Ask AI / write with AI, math and code formatting, "Set as Introduction",
banner reposition, stepping through lessons in admin
Preview, any schema change beyond `Course.thumbnail`. Add later if asked.

## Anti-goals
No lost edits on navigation; no half-built course visible to learners; no broken old lesson links.

## Constraints (from the code)
- `Course.isPublished` already exists; `setCoursePublished` (`src/lib/actions/courses.ts`) is
  only wired to the course list today. Publish validation must live server-side in the action, not
  only in the dialog.
- Lesson editor is `LessonEditorPage` in `CurriculumBuilderView.tsx` (~1700-line file). Edit mode
  saves blocks live; add mode collects locally. Extract its body into a reusable component used
  by the canvas.
- Server Actions that can fail expectedly must return `{ ok, error }` (CLAUDE.md error-handling
  convention); `setCoursePublished` currently throws/returns void — convert it.
- Routes need `loading.tsx`; no `force-dynamic`.
- Old routes `/lessons/new?section=` and `/lessons/[lessonId]` redirect to
  `/edit?lesson=<id>` / `?section=<id>&newLesson=1`; `?section=` deep links keep working.
- Overview "Preview" uses `/learner/courses/[id]?preview=1`. Read in code (not run): it works for
  drafts, since `getCourseBySlug` has no published filter, but shows the course landing page only.
  Lessons stay unclickable because the admin is not enrolled.
- `LessonPlayerView.tsx:160-248`: a `video` lesson whose first block has a URL renders **only that
  block**. With type derived (goal 7), a video followed by text would hide the text, so the player
  must render `blocks.slice(1)` below the video, in the same PR as the dropdown removal.
- Reuse `admin-ui`/`ui` components and existing design tokens; no new dependencies except Tiptap for
  the text toolbar (phase 5).

## Approaches considered
- A. Wrap existing builder with a top bar; lessons stay a separate page. Smallest, but doesn't match
  the reference (navigation away on every lesson).
- **B. Single editor shell with inline lesson canvas (chosen by user: "match the ref").**
- C. Same as B for lessons only; moot, since the other panels already render in the canvas.

## Decided by the user
Scope = details + page content + edit only. Match the reference. Autosave + explicit Publish was my
recommendation and was not objected to.

## Left to the builder
Exact debounce, empty-state copy, checklist wording, mobile collapse of the rail (suggest: rail
becomes a top drawer under 1024px; 44px touch targets), and a11y (rail as a labelled nav, canvas
focus moves on selection, save-state in an `aria-live="polite"` region).

## Phasing (separate PRs)
1. Mockups — done 2026-12-16: `temp_ss/mockups/course-editor-journey.html`.
2. Overview page + route split (`/edit` hosts the current builder unchanged) + Publish action +
   closing drafts to learners.
3. Editor shell/top bar + nested rail (with lesson ⋮ menu) + thumbnail (Gallery, then Upload).
4. Inline lesson canvas (blank page, +/⠿ blocks, time chips, derived type + player fix) + autosave +
   redirects.
5. Text selection toolbar (Tiptap + safe learner-side rendering), its own PR.
