# Learner Calendar — kickoff plan

Not a Plane ticket yet — tracked here per user instruction, 2026-12-03. No mockup board, no
NFCAP-n ticket, no DEV-APPROACH gates. Locked in this file so the decisions survive `/clear` and
a future session (or a Plane ticket, once opened) can pick it up without re-deriving them.

## Why this exists

Client requirement: the Learner needs a calendar tool to see **and manage** everything
schedulable — virtual classes/live sessions and WIOA appointments (orientation, intake,
follow-up), plus their own personal items. "Manage" means two different things depending on the
source: a learner can only *view* staff-scheduled sessions/appointments (they don't own that
data), but can fully **add, edit, and delete their own personal calendar entries** — see the new
`PersonalCalendarEvent` source below, added 2026-12-03 once this was called out explicitly. Not
scoped in `docs/client/NFCAP_LMS_Feature_Detail_Client.md` — this is new surface, not a gap in an
existing scoped feature. **v1 is virtual-only** for sessions (decided 2026-12-03) — in-person
sessions are deferred, see the schema section below.

## What already exists vs. what's missing

NFCAP already has three calendar-adjacent models in `prisma/schema.prisma` — the calendar is
**not a new subsystem from scratch**, it's a read-time aggregator over these plus one new model:

| Model | Has | Missing for calendar use |
| --- | --- | --- |
| `Appointment` (:706) | `scheduledAt`, `type` (ORIENTATION/INTAKE/FOLLOWUP), tied to `WioaCase` via `masterCaseId` | nothing — already calendar-ready |
| `CohortDeadline` (:983) | `dueDate`, `label`, `kind` (ORIENTATION/GENERAL), tied to `Cohort` | **added to the merge 2026-12-03** (was missed in the first pass) — nothing else needed, rendered as an all-day item since it's date-only |
| `Cohort`/`CohortMembership` (:946) | groups learners by pathway with start/end dates | no session-level scheduling at all — this is the batch/cohort concept, not individual classes |
| *(none)* | — | **no model for a scheduled live/virtual class with a specific start/end time and meeting link** |

So two new models are needed: a session/class entity (staff-managed), and a personal-event entity
(learner-managed, see below) — everything else is adapting existing data into one read.

## Research — what we borrowed and from where

Three open-source LMS calendar modules were read (not ported — different stacks: Moodle is PHP,
OpenOLAT is Java, Frappe LMS is Python/Frappe+Vue). Full findings are in this conversation; the
decisions below are what survived comparison across all three:

- **Event model**: one flat event concept, source-tagged, merged at query time (Moodle's
  `event` table pattern, confirmed by OpenOLAT's multi-`Kalendar`-aggregation). We implement this
  as a read-side union of `Appointment` + new `CourseSession`, not a new all-purpose table —
  Moodle's single flat table works for them because every event type funnels through their
  calendar API; we'd rather keep `Appointment` as WIOA's own source of truth and not duplicate it.
- **Recurring sessions materialize at creation**, not RRULE-expanded on read (Moodle over
  OpenOLAT — OpenOLAT's on-read expansion over an in-memory `.ics` file was flagged as the weaker
  pattern at Postgres scale). Matches Frappe's template/instance split too (a reusable weekly
  pattern produces concrete dated rows, not a stored RRULE string evaluated per render).
- **UI library: adopt FullCalendar.js** (`@fullcalendar/react` + daygrid/timegrid/list plugins) —
  OpenOLAT wraps the real fullcalendar.io library rather than hand-rolling a grid; this is a real
  dependency to install, the single highest-leverage reuse of the three.
  Default landing view is a **plain upcoming-list**, not a grid (Frappe's `BatchSchedule.vue`
  pattern) — reserve the full calendar grid for a dedicated page.
- **Timezone stored explicitly per session** (Frappe) — don't assume server/browser share one;
  relevant given Coordinators/Partner Staff span sites.
- **Meeting link lives on the session row**, generated/entered at creation, UI blocks "schedule a
  class" until a link exists (Frappe).
- **Reminders: a simple daily cron**, no scheduling engine — scan for sessions/appointments
  starting in the next 24h, write to the existing `Notification` model (Frappe's pattern, and it's
  exactly the shape `NotificationType` already supports).
- **Query pattern: range-bound, not load-then-filter** — `WHERE startsAt BETWEEN :from AND :to`,
  indexed, matching the batching convention already in `CLAUDE.md` (`getProgressByLearner`); avoid
  OpenOLAT's load-whole-calendar-then-filter-in-memory anti-pattern.

## Proposed schema addition

```prisma
enum SessionType {
  VIRTUAL_CLASS
  IN_PERSON_CLASS
}

model CourseSession {
  id                String       @id @default(cuid())
  courseId          String
  course            Course       @relation(fields: [courseId], references: [id], onDelete: Cascade)
  cohortId          String?
  cohort            Cohort?      @relation(fields: [cohortId], references: [id], onDelete: SetNull)
  type              SessionType  @default(VIRTUAL_CLASS)
  title             String
  startsAt          DateTime
  endsAt            DateTime
  timezone          String       // IANA name, e.g. "America/Denver" — stored explicitly, never derived from browser
  meetingLink       String?      // required by the action for VIRTUAL_CLASS; unused for IN_PERSON_CLASS
  location          String?      // unused in v1 — dormant until in-person is turned on, see decision below
  recurrenceGroupId String?      // shared across materialized occurrences of one repeating series; null for one-offs
  createdBy         String       // Supabase auth.users.id of the staff member who scheduled it
  createdAt         DateTime     @default(now())

  @@index([courseId, startsAt])
  @@index([cohortId, startsAt])
  @@index([recurrenceGroupId])
}
```

Notes:
- **Decided 2026-12-03: schema supports both now, v1 only *exposes* virtual.** `SessionType` and
  `location` are in the table from the start — this is a deliberate scalability choice: if the
  client asks for in-person classes later, turning it on is a UI/action change (let Admin pick
  `IN_PERSON_CLASS`, require `location` instead of `meetingLink`, render a location string instead
  of a join-link button) with **zero database migration**, because the column already exists and
  every existing virtual row already has `type: VIRTUAL_CLASS` as its default. The alternative
  (add these columns only when in-person is actually requested) would also be a safe additive
  migration, just with the one extra step; doing it now trades a few always-null columns for not
  touching the schema a second time. `meetingLink`/`location` are both nullable — required-ness is
  enforced per-type at the action layer, not the DB, exactly like the format-specific validation
  already done in `advanceWioaEligibilityStatus`.
- The location-format question itself (free-text string vs. a structured `TrainingSite` model) is
  still open — deferred until in-person is actually being built, see "Not building yet" below.
- Who can see a session: anyone enrolled in `courseId` (and in `cohortId` if set). No new
  access-control mechanism — reuses existing enrollment/cohort-membership checks.
- A repeating weekly class is **N rows written at creation** sharing `recurrenceGroupId`, not one
  row with an RRULE string. "Cancel this occurrence" = delete/soft-cancel one row. "Reschedule the
  series" is a bulk update filtered by `recurrenceGroupId` — out of scope for v1, do one-offs and
  simple N-week repeats first.
- **Decided 2026-12-03: `Appointment` stays point-in-time** (no `endsAt` added). On the calendar
  grid it renders as a marker at `scheduledAt`, not a timed block — appointments are short,
  single-purpose check-ins, not something a learner needs to see "block out" duration for.
- `meetingLink` is required (non-nullable in the schema, also checked at the action level as a
  `WioaActionResult`-style `{ ok, error }` return per `CLAUDE.md`'s error-handling convention, so
  a missing link is a clean validation message rather than a DB constraint error).

### Personal events — learner-managed (added 2026-12-03)

```prisma
model PersonalCalendarEvent {
  id        String   @id @default(cuid())
  /// Supabase auth.users.id — same app-enforced-FK convention as Enrollment.learnerId.
  learnerId String
  title     String
  startsAt  DateTime
  endsAt    DateTime?
  notes     String?
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  @@index([learnerId, startsAt])
}
```

- Deliberately its own small model, not a reuse of `CourseSession` with a nullable `courseId` —
  it has none of `CourseSession`'s staff-only fields (`type`, `meetingLink`, `location`,
  `recurrenceGroupId`, `createdBy`-as-staff, course/cohort scoping) and reusing that table would
  mean every query has to branch on "is this a staff row or a learner row," exactly the kind of
  shared-model overload `CLAUDE.local.md` #6 warns about.
- `endsAt` is optional — a personal reminder ("submit timesheet") may have no duration; a personal
  appointment the learner books themselves ("dentist, 2-4pm") can set one. No recurrence in v1 —
  a learner adds one event at a time; if repeat-personal-events is wanted later it's an additive
  column (`recurrenceGroupId`, same pattern as `CourseSession`), not a redesign.
  No `timezone` column: unlike `CourseSession` (created by staff who may be in a different site
  than the learner viewing it), a personal event is always created and viewed by the same person,
  so the browser's local timezone at creation time is sufficient — add one only if that
  assumption breaks (e.g. a learner managing events while traveling).
- Fully learner-owned: standard create/edit/delete, scoped to `learnerId = current user` — no new
  access-control mechanism, same shape as any other "my own data" action in this app (e.g.
  Account Settings' contact-info edit).

## Data/action layer

New files, following the existing split (`src/lib/data/*.ts` reads, `src/lib/actions/*.ts`
writes):

- `src/lib/data/calendar.ts` — `getLearnerCalendarEvents(learnerId, from, to)`. Internally queries
  four sources and merges into one normalized `CalendarEvent` shape (`{ id, source: 'SESSION' |
  'APPOINTMENT' | 'PERSONAL' | 'DEADLINE', title, startsAt, endsAt, allDay: boolean, meetingLink |
  null, href, editable: boolean }`):
  - `CourseSession` rows for courses the learner is enrolled in, `startsAt`/`endsAt` in range.
  - `Appointment` rows for the learner's own `WioaCase`, `scheduledAt` in range (no `endsAt` on
    `Appointment` today — render as a point-in-time item, not a block).
  - `PersonalCalendarEvent` rows owned by the learner, `startsAt` in range.
  - `CohortDeadline` rows for the learner's cohort, `dueDate` in range (added 2026-12-03 — this
    was the one real gap found when re-checking the schema against the open-source research: it
    already powers the Home page's "Upcoming Deadlines" card and `DEADLINE_UPCOMING` notification,
    but was never merged into the calendar itself).
  `allDay` is `true` only for `DEADLINE` (it's a date with no clock time) — borrowed from Moodle's
  `timesort`-vs-`timestart` distinction: a date-only item still needs to sort/render correctly
  without a fake time attached to it. On the FullCalendar grid this maps directly to FullCalendar's
  native `allDay: true` event flag (renders as a banner across the day, not a timed block); on the
  upcoming list it's grouped under its day with no time label.
  `editable` is `true` only for `PERSONAL` — the UI uses this one flag to decide whether to show
  edit/delete affordances on an item, rather than re-deriving "is this mine" per component (the
  exact duplication mistake flagged in `CLAUDE.local.md` #9).
  Range-bound query on all four sides (`BETWEEN :from AND :to`), no in-memory load-then-filter.
- `src/lib/actions/courseSessions.ts` — staff-facing create/cancel for `CourseSession` (Admin-only,
  per the decision above). Create validates `meetingLink` presence and returns `{ ok, error }` on
  failure per the error-handling convention. **v1 only accepts `type: VIRTUAL_CLASS`** — reject
  `IN_PERSON_CLASS` at the action level (not just hide it in the UI) until that's actually built,
  so the dormant schema fields can't be reached through a stray API call.
- `src/lib/actions/personalCalendarEvents.ts` — learner-facing create/update/delete for
  `PersonalCalendarEvent`. Every action takes the current authenticated user as `learnerId`
  directly (no id passed from the client to write with) and update/delete additionally filter
  `WHERE learnerId = currentUser AND id = :id` so one learner can never touch another's row —
  standard ownership check, not a new pattern.
- Reminder cron: extend whatever already scans for `DEADLINE_UPCOMING`/`WIOA_FOLLOW_UP_NEEDED`
  (check `src/lib/actions/wioa-notifications.ts` and `notifications.ts` for the existing cron
  entry point before adding a new one) to also scan `CourseSession`/`Appointment` starting in the
  next 24h and emit a new `NotificationType.SESSION_UPCOMING`. `PersonalCalendarEvent` is excluded
  from this reminder for v1 — the learner set the reminder themselves by creating the event, a
  duplicate system notification isn't adding information; revisit only if asked for.

## UI

- `src/app/learner/calendar/` — new route. `page.tsx` default view: upcoming-list (next 5-10
  items, grouped by day), per Frappe's pattern — this is what a learner checking in actually
  wants, not a grid.
- A "Full calendar" view within the same route (tab or toggle) using `@fullcalendar/react` with
  `dayGridPlugin`/`timeGridPlugin`/`listPlugin`. Color-code by `source` (session/appointment/
  personal/deadline) and by course, matching OpenOLAT's per-source color concept — no new
  color-storage model needed, derive color from `source`/`courseId` in the component.
- **Small color-key legend** below the grid (e.g. "● Class ● Appointment ● Deadline ● Personal"),
  borrowed from the same OpenOLAT per-source-color idea minus the toggle part (toggles are
  deferred — see "Not building yet" below) — a legend alone is cheap and makes the color-coding
  actually legible on first use, not just decorative.
- Use FullCalendar's **built-in toolbar** (prev/next, "today" button, and the month/week/day/list
  view switcher) rather than building custom nav controls — this is a config option on the library,
  not extra work, and it's the same interaction OpenOLAT's wrapper exposes.
- **Add/edit/delete, personal events only.** A "+ Add event" action on both the upcoming-list and
  grid views opens a small form (title, start, optional end, optional notes) that calls
  `personalCalendarEvents.ts`'s create action. An existing item only shows edit/delete controls
  when `editable: true` (i.e. `source === 'PERSONAL'`) — a `CourseSession` or `Appointment` item
  is view-only to the learner, exactly as the "who manages what" distinction in "Why this exists"
  describes. FullCalendar's native click-to-create/click-to-edit interaction handlers are reused
  for this on the grid view; the list view gets a plain edit/delete icon per row.
- Each item links through to the real destination: a session → the course page (or opens
  `meetingLink` directly if it's starting soon), an appointment → `/learner/funding`, a deadline →
  the relevant course/evidence page, a personal event → opens its own edit form (nothing else to
  link to).
- Needs `loading.tsx` per the project's performance convention (`CLAUDE.md` §Performance
  conventions #2) — this is a new route segment.

### Admin UI — scheduling screen (added 2026-12-03)

The learner side above was fully specified; the Admin side that actually *creates* a
`CourseSession` was not — this closes that gap. Checked Frappe's `LiveClassForm.vue` and Moodle's
`event_form.php` (real staff-facing "create a class/event" forms, not concepts this time — actual
field lists) and combined what translates:

- **Fields**, in order: Course (required, pre-filled if opened from that course's admin page) →
  Cohort (optional select, default "All enrolled learners") → Title → Date → Time → Duration in
  minutes (used to compute `endsAt`) → Timezone (dropdown, defaults to the Admin's own) → Meeting
  link (required text field — no conferencing-provider/account integration in v1, just a plain
  URL, unlike Frappe's Zoom/Meet account wiring which we're deliberately not porting).
- **Repeat section, Moodle's exact pattern**: a checkbox "Repeat weekly" that unlocks a disabled-
  until-checked number field "for N weeks" (default blank). On submit, the action materializes N
  rows sharing one `recurrenceGroupId`, per the recurrence decision above. No "edit all N in the
  series" radio choice (Moodle has this for editing; out of scope per the v1 scope decision) — a
  staff member cancels occurrences one at a time.
- **Validation, Frappe's pattern**: inline, field-specific messages (not a bulk error block) —
  flag a missing Title/Date/Time/Timezone/Meeting link individually, and specifically reject a
  past date/time. Returned as `{ ok: false, error }` from the action per `CLAUDE.md`'s
  error-handling convention, same shape already used for `courseSessions.ts`.
- **Where it lives**: a form/dialog reachable from the course's existing Admin management surface
  (the same place course content gets managed today — not a brand-new top-level Admin route), plus
  a simple list of that course's upcoming sessions with a "Cancel" action per row.
- Needs its own `loading.tsx` if it becomes a distinct route segment rather than a dialog on an
  existing page.

- Home page: consider surfacing the single next upcoming item as a small card (mirrors how
  `CohortDeadline`'s ORIENTATION kind already gets a highlighted card on Home) — defer to a
  follow-up, not v1, to keep this plan scoped.

## Decisions locked 2026-12-03

1. **Who schedules sessions: Admin only**, not Coordinator. The action's role guard checks Admin
   alone.
2. **Cohort scoping: either** — `cohortId` stays optional on `CourseSession` (null = course-wide,
   visible to every enrolled learner; set = scoped to that one cohort). This is the scalable
   choice regardless of how many cohorts end up running concurrently per course: the query shape
   (`WHERE courseId IN (...) AND (cohortId IS NULL OR cohortId = :learnerCohort)`, indexed on
   `(courseId, startsAt)` / `(cohortId, startsAt)`) doesn't change as rows grow, the filter is
   enforced once in `getLearnerCalendarEvents` so every consumer inherits it (not re-derived per
   UI surface — see `CLAUDE.local.md` #9 on why that matters), and recurrence/cohort-scoping are
   independent axes that don't multiply complexity. Only a future requirement to target *multiple
   specific* cohorts at once (not "all" or "one") would force a redesign (a join table instead of
   a nullable FK) — not needed now.

## Scope — locked 2026-12-03

All open questions resolved. v1 is:
- One-off sessions + simple fixed-count weekly repeats (e.g. "every Tuesday for 6 weeks") —
  materialized as N rows at creation, no open-ended/biweekly/nth-weekday patterns.
- `CourseSession` creation is Admin-only.
- Virtual classes only (`type: VIRTUAL_CLASS`); `SessionType`/`location` exist in the schema but
  are dormant — the action rejects `IN_PERSON_CLASS` until that's separately scoped.
- **Personal events are fully learner-managed** (added 2026-12-03) — a learner can add, edit, and
  delete their own `PersonalCalendarEvent` rows; this is the one source they can write to, not
  just view.
- **`CohortDeadline` is merged in as a fourth view-only source** (added 2026-12-03), rendered as
  an all-day item — closes the gap where deadlines existed in the schema/Home widget but weren't
  on the calendar.
- UI: an upcoming-list default view + a full FullCalendar month/week/day/list grid with its
  built-in toolbar (today/prev/next, view switcher) and a color-key legend, plus add/edit/delete
  affordances scoped to personal events only. Nothing else.
- Nothing from "Not building yet" below is pulled into v1.

## Test plan (added 2026-12-03)

Following this project's existing split: `tests/unit/*.test.ts` (Vitest) for data/action logic,
`tests/e2e/*.spec.ts` (Playwright) for real click-through flows.

**Unit:**
- `tests/unit/calendar-merge.test.ts` — `getLearnerCalendarEvents` merges all four sources
  correctly for a given range; a `CourseSession` outside the range is excluded; `allDay` is `true`
  only for `DEADLINE` rows; `editable` is `true` only for `PERSONAL` rows; an `Appointment` with no
  `endsAt` doesn't throw or get coerced into a fake duration.
- `tests/unit/calendar-cohort-scoping.test.ts` — a `CourseSession` with `cohortId: null` appears
  for every learner enrolled in the course; one with `cohortId` set appears only for that cohort's
  members, confirming the decision in "Cohort scoping: either" actually holds at the query level.
- `tests/unit/course-sessions-actions.test.ts` — `courseSessions.ts`'s create action: rejects a
  missing `meetingLink` with `{ ok: false, error }` (not a throw, per `CLAUDE.md`'s error-handling
  convention); rejects a past `startsAt`; rejects `type: IN_PERSON_CLASS` outright (the schema
  allows it, the action must not, per the "dormant field" decision); a repeat request for N weeks
  creates exactly N rows sharing one `recurrenceGroupId`; a non-Admin caller is refused.
- `tests/unit/personal-calendar-events-actions.test.ts` — create/update/delete all scope to
  `learnerId = currentUser`; one learner's update/delete call against another learner's event id
  returns a not-found/refusal, never silently succeeds or leaks the row — this is the one source
  a learner can write to, so its ownership check is the highest-value test in this plan.
- Reminder-cron scan (wherever it lands per the "Reminder cron" note above): a `CourseSession` or
  `Appointment` starting within 24h produces one `Notification`; one starting in 48h does not;
  `PersonalCalendarEvent` never produces one (per that deliberate exclusion).

**E2E:**
- `tests/e2e/learner-calendar.spec.ts` — log in as the seeded demo learner, open
  `/learner/calendar`, confirm the upcoming list renders seeded items from at least two different
  sources, switch to the grid view, confirm the same items render there, click through a session
  item and confirm it reaches the course page (or opens the meeting link), click through an
  appointment item and confirm it reaches `/learner/funding`.
- `tests/e2e/learner-calendar-personal-events.spec.ts` — add a personal event via the real "+ Add
  event" form (not a direct API call), confirm it appears on both views, edit it, confirm the
  change persists, delete it, confirm it's gone. Also confirms a non-personal item shows no
  edit/delete affordance.
- `tests/e2e/admin-schedule-session.spec.ts` — as Admin, schedule a one-off virtual class (fills
  the real form, not a direct action call), then switch to the demo learner and confirm it shows
  up on their calendar; separately, schedule a 3-week repeat and confirm 3 occurrences appear.
  **Flag before writing this one**: if the Admin scheduling screen ends up on a dynamic `/admin/
  [param]` route, check `docs/build/DEFECTS_AND_HARDENING.md` `D-11` first — that's the open,
  unfixed `cacheComponents`/PPR bug that currently forces `wioa-status.spec.ts` to be quarantined
  for exactly this reason (a dynamic route under `/admin`, `/coordinator`, or `/partner`). A new
  e2e test navigating to such a route will hit the same flake; `/learner/calendar` itself is safe
  (it's under `/learner`, not one of the three affected layouts).

Not planned: load/performance testing of the merge query at scale (the indexing decisions above
are the mitigation; revisit only if real usage shows it's warranted) and automated testing of the
timezone-rendering edge case across DST boundaries (manual spot-check is enough for v1).

## Not building yet

- **In-person sessions** (decided 2026-12-03) — v1 only exposes virtual classes in the UI/action
  layer, though `SessionType`/`location` already exist in the schema for this (see schema section
  above) so turning it on later needs no migration. Still undecided when that happens: whether
  `location` stays free-text or becomes a structured `TrainingSite` model.
- iCal/webcal subscription export (OpenOLAT and Moodle both have it; genuinely low-risk/low-effort
  add-on, but it's a nice-to-have, not core to "see and manage" — candidate for a fast follow-up).
- Per-user calendar-source visibility toggles (OpenOLAT's `CalendarUserConfiguration`) — now that
  three sources exist (sessions, appointments, personal), this becomes more plausible later, but
  still deferred for v1: color-coding without a show/hide toggle is enough until someone actually
  asks to filter a source out of view.
- Drag-to-reschedule in the UI — FullCalendar supports it, but it's a staff-editing affordance, not
  a learner one; defer until there's a staff-facing calendar management screen to attach it to.
