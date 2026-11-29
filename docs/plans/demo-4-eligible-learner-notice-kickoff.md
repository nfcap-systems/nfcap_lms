# DEMO-4 — An eligible learner is never told — plan + build

**Status:** Plan cleared review (design 9.5/10, eng 9.5/10, `nfcap-lms-7e`, 2026-11-29 — see §
"Review" below) and was built the same day on the user's explicit go-ahead. **Built, not yet
browser-verified** — `npx tsc --noEmit` and `eslint` on the touched files are clean, but no
`agent-browser`/manual pass has confirmed the banner/badge actually render for a real
`WIOA_ELIGIBLE` learner with an unrequested restricted course; no demo account in that exact state
with a known password was available this session without seeding one (which would touch the
shared dev DB another session's `next dev` at :3015 is also running against). Flagging per
`CLAUDE.local.md` mistake #9/#10's lesson that a clean type-check is not evidence the real flow
works — this still needs that pass before calling DEMO-4 closed.

**What was built, exactly as scoped in Option A below:**
- `src/lib/data/wioa.ts`: `hasStartedWioaCase` → `getWioaCaseStatusForNav`, now returns the case's
  `status` (or `null`) instead of a boolean, same single-field query.
- `src/components/layout/WioaNavLink.tsx`: nav badge now also lights for
  `status === 'WIOA_ELIGIBLE'`, not just "no case yet" — per the eng review's resolution, using the
  simple status-only rule rather than mirroring Home's `availableCourses` check.
- `src/app/learner/page.tsx`: added `getWioaCourseFundingForLearner` to the existing `Promise.all`;
  computes `pursuingWioaEligibleFundingAvailable` the same way `FundingRequestsCard` computes
  "anything left to request."
- `src/app/learner/HomeView.tsx`: new hero banner for that state, success-toned, linking to
  `/learner/funding#funding-section`.
- `src/app/design-system.css`: `.wioa-start-banner--success` modifier (green gradient, matching the
  right-rail card's success tone) instead of the default blue "action needed" gradient.
- `docs/MOCKUP-INDEX.md`: one-line note on the existing `LRN01-Home` entry, per the design review's
  resolution — no new board.

**Register entry:** `docs/plans/demo-feedback-2026-11-27.md` → `DEMO-4`. **Scope boundary already
closed there, not reopened here:** an actual notification/email trigger is Phase 6's notifications
track (`docs/plans/notifications-and-upload-cap-kickoff.md`), owned by a different session. This
plan only covers what the learner's own screens show once their master `WioaCase` reaches
`WIOA_ELIGIBLE`.

---

## 1. What the 2026-11-27 demo actually saw vs. what's true today

The client's complaint is dated 2026-11-27, against `stage` at merge commit `65e11ca2`. Since then,
PR #42 (`a2db5d1`, merged `7745406`) shipped **learner funding UX fixes that were not filed against
DEMO-4 but substantially address it**, then verified end-to-end 2026-11-29
(`project_wioa_mapping_test_findings_2026-11-29` memory). Before proposing new work, here's what's
already real on `stage`:

- **`/learner/funding` itself now clearly tells the learner.** `WioaStatusSummary`
  (`src/app/learner/funding/WioaCaseFeed.tsx:108-147`) leads the page with a "What to do next" card.
  For `WIOA_ELIGIBLE` specifically it shows the label ("WIOA Eligible"), the next-step copy
  ("You're WIOA eligible! Pick a course to request training funding.",
  `src/lib/wioa/status.ts:82`), a check icon, and a **"Request funding" button** that anchors to
  `#funding-section`. This was stale CTA copy as of 2026-11-28 (always said "Upload documents now")
  — fixed and verified via `agent-browser` 2026-11-29.
- **The Home page's right-rail "Funding status" card also reflects it**
  (`src/app/learner/HomeView.tsx:663-697`): a green-tinted card with a success-toned badge showing
  `WIOA_STATUS_LABEL[latestWioaCase.status]` — "WIOA Eligible" — and a "View funding details" link.
  This card is **not new**; it predates the 2026-11-27 demo.

So the complaint as literally stated — "never told" — is no longer accurate for a learner who opens
either page. **What's still true, and is the actual remaining gap:**

- The right-rail card is the *only* thing that would greet a learner on Home, and its own
  commit message says why that's not enough on its own: `HomeView.tsx:57-60`'s comment on the
  *different* `pursuingWioaNotStarted` prop reads "the hero banner below exists because that state
  was previously only surfaced by a quiet right-rail card, easy for a first-time, non-technical
  applicant to miss." **That exact reasoning was applied to the "application not started" state and
  not to "now eligible."** A learner who reaches `WIOA_ELIGIBLE` gets the identical quiet treatment
  the team already decided was insufficient for the other state.
- The same split exists in the nav. `WioaNavLink.tsx:9-19` puts a small red count badge
  (`NavLinkItem.tsx:13-18,25-29`, `.toplink-badge`) on the "Funding" nav item, visible from every
  learner page, **but only for "hasn't started a case yet"** (`!started`, from
  `hasStartedWioaCase`, `src/lib/data/wioa.ts:67-75`, a boolean existence check). It does not fire
  for `WIOA_ELIGIBLE`.
- No email/notification exists either (confirmed: no caller emits `CASE_STATUS_CHANGED` — it's
  defined in `prisma/schema.prisma:983` and has a display-icon mapping in
  `src/lib/notifications/display.ts:10-11`, but `grep` across `src/` finds no emitter; out of scope
  here regardless, per the boundary above).

**The real finding:** the product already has a working, demo-tested pattern for "make sure a
non-technical learner notices a WIOA state change without having to go looking" — a Home hero
banner plus a nav badge — and it was deliberately built for exactly one state. `WIOA_ELIGIBLE` is
arguably the *more* important state to not miss (it's the one where real money and course access
are waiting on the learner's next action), and currently gets the weaker treatment. This plan is
about extending that existing pattern, not inventing a new one.

---

## 2. Options

### Option A — Extend both existing patterns (hero banner + nav badge) to `WIOA_ELIGIBLE`

Generalize `hasStartedWioaCase` → a small status-aware check (e.g. have `WioaNavLink` and
`HomeView`'s caller read the case's `status` instead of just existence — `getWioaCasesForLearner`
already returns it, no new query needed for Home since `wioaCases` is already a prop;
`WioaNavLink.tsx` needs one more field selected). Badge logic becomes: no case → "not started"
(unchanged); `status === 'WIOA_ELIGIBLE'` → new "eligible" badge/banner; anything else → none
(unchanged — mid-process states aren't this ticket's problem, matching the register's exact
wording).

Visually: a second Home hero banner variant, same `.wioa-start-banner` markup
(`src/app/learner/HomeView.tsx:168-182`) with a new CSS modifier class for a success/green tone
(reusing the same green already used by the right-rail card, `#f0fdf4`/`#bbf7d0`,
`HomeView.tsx:666-669`) instead of the existing blue "action needed" gradient
(`design-system.css:2507-2517`) — eligibility is good news, not a warning, and should not look like
the same alert as "you haven't started." Copy: "You're approved for WIOA funding" / "Request
funding for your course" → CTA to `/learner/funding#funding-section`. Nav badge: same
`.toplink-badge` component, no new styling needed.

**Why this is in scope and not a notification:** it's the same category of thing the right-rail
card and the "not started" banner already are — a signal baked into the pages the learner's own
session already renders, server-computed from data already being fetched, with no new write path,
no `Notification` row, no email. It costs nothing structurally and doesn't touch
`emitNotification`/`CASE_STATUS_CHANGED` at all.

**Risk, now grounded:** copy becoming stale once the learner has already requested funding for
every available restricted course (`availableCourses.length === 0` in `FundingRequestsCard`,
`src/app/learner/funding/FundingView.tsx:174`) — exactly the stale-CTA bug class already hit once
this week (2026-11-29 finding #2 above). Checked `src/app/learner/page.tsx:16,25-39`: it already
fetches `allCourses` (so `restrictedCourses` is derivable the same way `funding/page.tsx:28-30`
does it) but does **not** currently fetch `getWioaCourseFundingForLearner` — that's one more
parallel `await` to add to the existing `Promise.all` (same pattern the file's own comment at
line 19-24 argues for: independent fetches batched, not sequential). `WioaNavLink.tsx` needs the
same addition since it does its own independent data fetch today (`getLearnerProfile` +
`hasStartedWioaCase`, not fed from the page). Both components then suppress the eligible
banner/badge once `availableCourses.length === 0`, exactly mirroring `FundingRequestsCard`'s own
condition so the two screens can't disagree about when the action is actually done.

**Score (self-assessed, pending real review): 8.5/10.** Correct diagnosis, reuses two existing,
demo-approved patterns with no scope creep into notifications, and the one open risk is now
grounded with an exact fetch to add rather than a guess. Docked slightly for the new mockup-variant
sign-off question in §4 still being open.

### Option B — Leave it; the 2026-11-29 fix already closes DEMO-4

Argue the Funding page's "What to do next" card plus the pre-existing right-rail badge already
satisfy "tell the learner" once they're on any learner page with that card visible, and mark
DEMO-4 closed with no further build.

**Against:** this is the same quiet-card argument the team already rejected once for the
"not started" state, for the same reason (`HomeView.tsx:57-60`'s own comment). Re-raising it here
for the eligible state without the Home-page fix contradicts a decision already made elsewhere in
this exact file, and leaves the single highest-value state (the one with money and course access
on the other side of it) with weaker visibility than a state that's merely "you haven't started
yet." The standing review principle in the register (`docs/plans/demo-feedback-2026-11-27.md`
line 31-33: "can a non-technical applicant complete the screen unaided") weighs against closing
this without surfacing it anywhere the learner doesn't have to go looking.

**Score: 3/10.**

### Option C — Go further: wire a real `CASE_STATUS_CHANGED` notification now

Since the `NotificationType` enum value and emit path (`emitNotification`,
`src/lib/notifications/emit.ts`) already exist and already have display support
(`notificationTypeIcon`), call `emitNotification` from inside `advanceWioaEligibilityStatus`
(`src/lib/actions/wioa.ts`) when the new status is `WIOA_ELIGIBLE`, so it shows in the learner's
notification panel (`NOTIF-1`, built).

**Against — this is the boundary the register explicitly draws**, and for a concrete reason beyond
"someone else owns it": the notifications-and-upload-cap kickoff doc frames each new emitter as a
deliberate, reviewed decision (`NOTIF-2`/`NOTIF-3`'s own entries show each one was scoped and
built as its own step). Reaching into `advanceWioaEligibilityStatus` from this track would add a
fourth emitter to that system without its owning session's review, risks a double-build collision
with whatever `nfcap-lms-7d`'s in-progress `coordinator-status-gating-kickoff` branch touches in
that same function (it's already mid-edit per `git status`), and the register itself already
decided this split. Not evaluated further; listed only to show it was considered and rejected on
a real reason, not skipped by assumption.

**Score: not scored — out of this ticket's authority to choose.**

---

## 3. Recommendation

**Option A**, with the stale-copy condition (availableCourses empty) resolved before build —
either by passing what's needed into `HomeView`/`WioaNavLink` or by confirming the existing props
already cover it. Flagging this now rather than hand-waving it, per the lesson already recorded
from the 2026-11-29 stale-CTA bug this plan references directly above.

## 4. Not yet done (explicitly, so review knows what's unverified)

- Whether a learner with **zero** restricted courses at all (so `availableCourses.length === 0`
  from day one) should see the banner/badge — probably not, since there's nothing to request; needs
  the same "no restricted courses" branch `FundingRequestsCard` already has
  (`fundingRequests.length === 0` text, `FundingView.tsx:224-227`) mirrored into the banner's
  visibility condition.
- No visual mockup exists for the new banner variant — this plan proposes reusing
  `LRN01-Home`'s existing hero-banner slot with a new tone, not a new board. Needs the lead/design
  session's sign-off that a CSS-modifier variant doesn't require a fresh `docs/MOCKUP-INDEX.md`
  entry, given `CLAUDE.local.md` mistake #1's lesson about boards per route.

## Review (`nfcap-lms-7e`, 2026-11-29) — design 9.5/10, eng 9.5/10, clears the bar

Ground-checked every cited claim against actual source, not just the prose — `WioaStatusSummary`'s
CTA, the right-rail card, the `pursuingWioaNotStarted` comment, `WioaNavLink`'s `started ?
undefined : 1` logic, `hasStartedWioaCase`'s single caller, the blue (`#1d4ed8`) vs. green
(`#f0fdf4`/`#bbf7d0`) tone distinction, and `learner/page.tsx`'s missing
`getWioaCourseFundingForLearner` fetch. All confirmed accurate. One thing checked that wasn't in
the plan: `src/lib/wioa/status.ts:92` confirms `WIOA_ELIGIBLE` is terminal in the eligibility
pipeline (`nextEligibilityStatusOptions` returns `[]` from it) — so "anything else → none" is a
permanent scope boundary, not something that'll need revisiting once a learner moves past it.

**§4's open item 2 (MOCKUP-INDEX) — resolved: no new board.** This isn't a new route, it's a
second state of an existing slot (`LRN01-Home`'s hero banner) on an existing route. Append a
one-line note to that existing `docs/MOCKUP-INDEX.md` entry documenting the success-tone variant,
rather than a new row — keeps `CLAUDE.local.md` mistake #1's "boards per route" rule intact (a new
*route* needs its own board; a CSS-modifier state of the same route's same slot doesn't).

**New gap found during ground-check, now resolved: nav-badge data cost.** The plan has
`WioaNavLink.tsx` mirror Home's `availableCourses.length === 0` stale-copy suppression, but
`WioaNavLink` is deliberately its own isolated Suspense boundary specifically to avoid extra round
trips on every learner page load (its own comment says so) — mirroring that check there means two
more queries (courses + funding requests) paid on every page, just for a secondary badge.
**Decision: keep the nav badge on the simple rule** (`status === 'WIOA_ELIGIBLE'`, no
`availableCourses` check) — a rare false-positive on a secondary affordance is an acceptable
tradeoff against doubling this component's query cost on every page load. The Home hero banner
and Funding page remain the fully-correct, authoritative surfaces; the nav badge is just "go
check," same role it already plays for "not started."

**Clears >9/10 on both. Build-ready**, pending the user's go-ahead.

## 5. What this plan is not proposing

- No new `Notification` row, no new `NotificationType`, no new migration.
- No change to `advanceWioaEligibilityStatus` or any file `nfcap-lms-7d`'s
  `coordinator-status-gating-kickoff` branch is currently editing
  (`src/components/wioa/WioaCaseDetailView.tsx`, `src/lib/actions/wioa.ts`, `src/lib/wioa/status.ts`
  per current `git status`) — this plan's build would only touch
  `src/app/learner/HomeView.tsx`, `src/components/layout/WioaNavLink.tsx`, possibly
  `src/app/learner/page.tsx`, and `design-system.css`.
- No email.
