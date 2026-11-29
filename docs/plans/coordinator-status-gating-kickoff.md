# Coordinator case page — proactive status gating + next-step guidance

**Source:** Sadin, manual WIOA testing 2026-11-29 on `/coordinator/[caseId]`, relayed via
`nfcap-lms-7d`'s cross-session message. Plan-only — nothing built yet.

**The pattern Sadin named:** gated status transitions on this page are enforced reactively (the
coordinator finds out only after clicking Save) instead of proactively (visible before the click),
and once a gate clears, the page gives no guidance on what the next actor should do. Two repros,
one underlying problem, per Sadin's own framing — not two separate tickets.

**Scope:** `src/components/wioa/WioaCaseDetailView.tsx` (`StatusCard`, `EmptyFundingCard`,
`FundingSection`/`FundingDetailsSection`) and `src/lib/actions/wioa.ts`
(`advanceWioaEligibilityStatus`, `updateWioaFunding`, `sendWioaCaseReminder`). Grounded directly
against this code, not just the two repros — every claim below is a file:line reference I read,
not an assumption.

---

## 1. Repro 1 — status transitions reject after Save instead of before

**Scope correction (Sadin, via `nfcap-lms-7d`, 2026-11-29):** don't hardcode this to the one status
I repro'd. The proactive-gating treatment should apply to whichever status the coordinator is
considering, across the whole Eligibility pipeline — not a single special case.

**Checked every status in the pipeline for its own blocking condition, not just the one that
failed in the repro.** Read `advanceWioaEligibilityStatus` end to end
(`src/lib/actions/wioa.ts:654-741`) and grepped every `nextStatus ===` branch in that file — there
is exactly **one** data-dependent prerequisite gate in the whole function: the document-acceptance
check, and it only fires for `nextStatus === 'WIOA_ELIGIBLE'` (line 678). Every other transition —
`REGISTERED` through `ELIGIBILITY_UNDER_REVIEW`, and `CLOSED_INELIGIBLE` from any open status — is
gated **only** by `nextEligibilityStatusOptions`'s linear-order check (`src/lib/wioa/status.ts:88-98`),
which the dropdown already enforces today by only listing reachable statuses as options. There's no
second hidden data gate hiding on another status.

**One adjacent thing that is NOT the same category, so it's called out rather than folded in:**
`ORIENTATION_SCHEDULED` and `INTAKE_APPOINTMENT_SCHEDULED` each take an *optional* appointment
date/time (`APPOINTMENT_STATUS_TYPE`, `WioaCaseDetailView.tsx:69-72`) filled in the same form, in
the same step. That's a field you fill in to complete the transition, not a pre-existing blocking
condition from case state the coordinator can't see — nothing to proactively disclose there, since
there's nothing hidden to disclose.

**Why this still needs a general mechanism, not a single `if`:** today there's only one real gate,
but it's the kind of thing that's grown before (CLAUDE.md's Phase 1/5 history has more than one
case of a validation rule arriving later than the transition it governs) and the dropdown shouldn't
need a UI rewrite the next time a status grows its own prerequisite. Spec: a single
`getEligibilityBlockReason(wioaCase, status): string | null` helper, called once per rendered
`<option>`, with the document check as its only case today — adding a second gated status later is
a new `case` in that helper, not new dropdown-rendering code.

**One thing already working, worth preserving:** the error, once shown, already carries a "Review
documents →" jump-link (`WioaCaseDetailView.tsx:1388-1395`) that scrolls to `#funding-documents`.
This isn't a fully silent failure today — it's reactive-with-a-good-error. The ask is to move the
signal earlier, not to build a remediation path from nothing.

| Option | Shape | Pro | Con | Score |
| --- | --- | --- | --- | --- |
| A — A shared `getEligibilityBlockReason` helper, called per `<option>`, disabling/annotating only the option(s) it returns a reason for | Today this disables only `WIOA_ELIGIBLE` when documents are outstanding (`WIOA Eligible — 4 documents still need review`) — every other option stays exactly as today, because nothing else is actually gated; the mechanism generalizes for free if a future status gets its own gate | Duplicates the document-acceptance rule in two places (here and the server action) — needs a comment pointing each at the other so they don't drift apart silently | 9/10 |
| B — Keep the dropdown always-enabled, add a standing warning banner above it when documents are outstanding | Simpler — no per-option logic | Doesn't fix what was actually reported: the coordinator can still pick `WIOA_ELIGIBLE`, click Save, and hit the same wasted-click error the banner was supposed to prevent; also doesn't generalize — a banner is inherently single-message, not per-status | 6/10 |
| C — Disable the whole "Advance" control whenever any document is outstanding | One flag, not per-option logic | Simplest code | Wrong grain — most of this case's statuses have nothing to do with document acceptance and should stay advanceable regardless; this would block valid, unrelated transitions | 3/10 |

**Lean: Option A.** Scoped as a general mechanism per Sadin's correction, even though only one
status exercises it today — confirmed by direct code read, not assumed.

## 2. Repro 2 — Course Funding's empty state is a dead end, not a next step

**Confirmed in code.** `EmptyFundingCard` (`WioaCaseDetailView.tsx:775-812`) is static: "No course
selected yet" / "Funding can be requested once the learner selects a course." No action, no
indication of whether the learner's been nudged, no timestamp of last contact.

**What already exists that this should reuse, and the one real gap in reusing it as-is:**
`sendWioaCaseReminder` (`src/lib/actions/wioa.ts:1109`) is a real, already-shipped reminder action,
already wired into `WioaCaseListView.tsx:505`, `PartnerRosterView.tsx:122`, and
`PartnerTraineeDetailView.tsx:109` — but **not** this page. Its email content, though, is hardcoded
to one specific message: *"This is a reminder that the following document(s) are still needed for
your WIOA eligibility case"* (`src/lib/actions/wioa.ts:1141-1146`). Pointing that exact action at a
learner who has no outstanding documents — because the real blocker here is "hasn't picked a
course" — would send a factually wrong email. This needs either a second reminder variant or a
parameterized message, not a direct reuse of the existing call.

| Option | Shape | Pro | Con | Score |
| --- | --- | --- | --- | --- |
| A — A course-selection-specific reminder (new email content, same delivery/logging mechanism as `sendWioaCaseReminder`), surfaced in `EmptyFundingCard` as a "Send reminder" button with a last-sent timestamp | Gives the coordinator an actual tool, not just information; reuses the proven delivery path (Resend, `WioaCommunication` logging) rather than inventing a new one | Needs a second email template/variant and a decision on whether it's a new action or a parameter on the existing one — real but contained work | 8/10 |
| B — Reuse `sendWioaCaseReminder` as-is, pointed at this case | Zero new code | Sends a learner an email about missing documents when the actual blocker is "pick a course" — actively wrong content, worse than no reminder at all | 2/10 |
| C — Static copy only ("Contact your learner to select a course"), no button | Cheapest | Tells the coordinator what to do but still hands them no tool to do it with — the same actionability gap Sadin flagged, just reworded as a sentence instead of a card | 4/10 |

**Lean: Option A.** Checked `WioaCaseListView.tsx:503-513`'s existing `remind()` handler for a
last-sent/cooldown indicator to reuse — there isn't one. It's a toast-on-success only (`Reminder
sent to ${c.learnerName}`), backed by a server-side rate limit (`enforceRateLimit`,
`src/lib/actions/wioa.ts:1113`, 20 per 15 minutes) that isn't surfaced in the UI at all. So "last
sent" tracking in `EmptyFundingCard` would be new UI, not a reuse — worth deciding explicitly
whether it's in scope for this ticket or a separate follow-up, since Finding 2 as described doesn't
strictly require it (a plain "Send reminder" button with just a success toast, matching the
existing pattern exactly, would already close the actionability gap Sadin flagged).

## 3. Does this recur in the per-course funding sub-steps? — checked, split finding

Sadin asked specifically whether this recurs in ETPL Training Requested / Training Authorization
Pending / Tuition Approved / Apprenticeship Enrollment Complete. Checked both controls on the
funding card, not just assumed:

- **`FundingAdvanceControl`** (the status dropdown itself, `WioaCaseDetailView.tsx:916` /
  `advanceWioaFundingStatus`, `src/lib/actions/wioa.ts:746-767`) is gated **only** by
  `nextFundingStatusOptions`'s linear order (`src/lib/wioa/status.ts:126-131`) — there is no
  document-acceptance-style prerequisite on this control at all. **Finding 1's specific problem does
  not recur here.** Nothing to fix in this control.
- **`FundingDetailsSection`**'s date/amount fields (`submittedAt`, `itaIssuedAt`, `approvedAmount`,
  `approvalDate`, `trainingStartDate`) go through `validateFundingSequencing`
  (`src/lib/actions/wioa.ts:868-898`), which enforces a real prerequisite chain — e.g. "record the
  ITA issue date before the approved amount or approval date" — but, same shape as Finding 1, only
  checked reactively inside `updateWioaFunding`, after Save. **This is the actual recurrence.**

**Recommendation:** apply the same proactive-disclosure treatment to `FundingDetailsSection`'s
fields that Finding 1 applies to the status dropdown — e.g. grey out/disable "Approved amount" and
"Approval date" until `itaIssuedAt` has a value, rather than letting the coordinator fill them in
and rejecting the save. Same mechanism as Finding 1 (mirror an already-server-side check on the
client, from data the component already has), applied to a form instead of a dropdown.

---

## 4. "Training program" has no guidance on what to enter

**Source:** user, screenshot of `/coordinator/[caseId]`'s "Training request" summary, 2026-11-29 —
"what is that training program?"

**Confirmed in code.** The edit-form field (`WioaCaseDetailView.tsx:1221-1226`) is a bare `Input`
with no `placeholder`, no `hint` (the `Field` component already supports one — see the
`amountAndApprovalLocked` hints added for Finding 3's own fix), and no help text anywhere on the
page explaining what value belongs here (the ETPL-listed program/course name? a free description?
something else tied to `courseCase`'s own linked course?). The read-only summary
(`WioaCaseDetailView.tsx:1062-1064`) just echoes whatever was typed or shows "Not set" — same gap,
reflected rather than caused there.

This is a **different category from Findings 1-3**: those are about *when* a field should be
editable/disclosed (sequencing). This is about a coordinator not knowing *what to type* once a
field is editable — pure labeling/affordance, no gating logic involved. Flagging it here rather
than as a separate ticket only because it was found on the same page in the same pass; it doesn't
need to block or depend on Findings 1-3 landing.

| Option | Shape | Pro | Con | Score |
| --- | --- | --- | --- | --- |
| A — Add a `hint` on the `Field` (reusing the existing `hint` prop) explaining what belongs there, e.g. "The ETPL-listed training program or course name the learner is requesting funding for" | Zero new component work, same pattern as Finding 3's hints, immediately visible without a click | Needs the real answer confirmed with Sadin/NFCAP, not guessed — a wrong guess is worse than no hint | — |
| B — Leave it, since the field is genuinely just free text and any coordinator doing this job already knows | Zero work | Doesn't address what was actually reported | — |

**Not scored yet** — unlike Findings 1-3, the correct hint copy depends on a product answer (what
this field is actually for) that isn't yet confirmed, not on en engineering tradeoff. Needs that
answer before `/plan-design-review`+`/plan-eng-review` can meaningfully score it.

## Open question needing a product answer before Finding 4 can be built

What does "Training program" actually represent for a `WioaCourseCase`? Candidates, to put to
Sadin/NFCAP directly rather than guess:
- The name of the ETPL-listed training program the learner is enrolled in (distinct from the course
  title already shown elsewhere on this page)?
- A free-text description of the funding request's purpose?
- Something that should instead be derived from the linked course record rather than typed at all?

## Recommended build order

One ticket, per Sadin's own framing ("fix both as one UX problem"), sequenced by how self-contained
each piece is:

1. **Finding 1** (Option A) — single dropdown, one prop already in hand, no new email content.
2. **Finding 3** (`FundingDetailsSection`) — same mechanism as #1, just more fields to annotate.
   **Note 2026-11-29:** the working tree already has an uncommitted, unreviewed implementation of
   this (`authorizationLocked`/`amountAndApprovalLocked` in `WioaCaseDetailView.tsx`) — likely
   another session's in-progress work on the same finding. Don't re-build it; reconcile with
   whoever owns that diff before this ticket is scored as "to build."
3. **Finding 2** (Option A) — needs new reminder copy/variant, the most design-dependent piece.
4. **Finding 4** — blocked on the product-answer question above; not yet scoreable.

## Next step

**Corrected 2026-11-29 — the two notes directly above this were stale by the time this section was
last touched; they're superseded by this one, not left standing alongside it.** This plan went
through two rounds of `/plan-eng-review` + `/plan-design-review` with `nfcap-lms-7e` before this
Finding-4 update: Findings 1-3's original leans scored (Finding 1 9/9, Finding 2 8/7.5 — one open
design question, Finding 3 8.5/8.5), Finding 1 was then widened per Sadin's scope correction and
re-confirmed. **Sadin said go** after that round. `nfcap-lms-7d` is building in the order this doc
recommends (1 → 3 → 2) and is the owner of the in-progress diff on `WioaCaseDetailView.tsx`,
`src/lib/actions/wioa.ts`, and `src/lib/wioa/status.ts` currently sitting uncommitted in the shared
working tree — **not an unrelated collision**, it's that approved build, mid-flight. See
`nfcap-lms-7e`'s review of that diff below for Findings 1 and 3's actual status.

Finding 4 is new, added this session from the user's own screenshot, and correctly left unscored
pending a product answer (see the open question above) — it doesn't block 1-3 and isn't part of
what's currently building.

**Review of the in-progress diff (`nfcap-lms-7e`, 2026-11-29):**

- **Finding 1 — eng 8.5/10, design 9/10.** Matches the spec closely: `getEligibilityBlockReason`
  (`src/lib/wioa/status.ts`) is called once per rendered `<option>` in `StatusCard`, disabling and
  annotating only the blocked one, exactly as scoped. One real gap against the plan's own stated
  requirement: Option A's con said this needs "a comment pointing each at the other so they don't
  drift apart silently" — only the client-side helper's comment points at the server check;
  `advanceWioaEligibilityStatus`'s own inline check (`src/lib/actions/wioa.ts:679-691`) has no
  comment pointing back, and its thrown message's wording ("Cannot mark this case WIOA Eligible —
  the following documents still need to be accepted: ...") doesn't match the client preview's
  wording ("1 document still needs to be accepted: ..."). Functionally equivalent, textually
  drifted already — add the reciprocal comment and either accept the wording difference
  deliberately or unify it.
- **Finding 3 — eng 9.5/10, design 9/10.** Exceeds what the plan asked for: instead of the
  duplicate-with-a-comment the Option A con anticipated, `validateFundingSequencing`
  (`src/lib/actions/wioa.ts`) was refactored to call the exact same `getFundingSequencingBlockReason`
  (`src/lib/wioa/status.ts`) that `FundingDetailsSection` uses client-side — one real source of
  truth, not a mirror. Per-field `hint` text and progressive `disabled` gating
  (`authorizationLocked`/`amountAndApprovalLocked`/`trainingStartLocked`) match the proposed UX
  exactly, using the existing `Field` `hint` prop rather than inventing new chrome.
- **Finding 2 — unchanged, still 8/7.5.** Held correctly, per the build order — the reminder-button
  styling question inside `EmptyFundingCard`'s muted "locked" card is still open.

Net: Finding 3 is effectively done and clean. Finding 1 needs the one small fix above (reciprocal
comment + wording decision) before it's fully clear, not a blocker to keep building on. Nothing
further from me until Finding 2's design question comes back or Finding 4 gets its product
answer.

## Scope correction 2026-11-29 (user, after seeing Finding 3 as built) — hide, don't just disable

**The user's direction, direct and explicit:** the form "must be very easy to fill and gated with
each stage in the pipeline." Asked to confirm against the two concrete shapes on the table —
(a) keep the already-built/already-reviewed-9.5 disable-with-hint treatment (all fields visible,
locked ones greyed out with explanatory text), vs. (b) hide fields for stages the case hasn't
reached yet, showing only the current stage's fields — **the user chose (b).**

**This is a real scope change on top of already-reviewed work, not a refinement of it.** Finding 3
as built and scored (9.5/10 eng, 9/10 design, "effectively done and clean") is shape (a). Shape (b)
is a different form layout — progressive/wizard-style disclosure instead of a single always-visible
form with disabled fields — and should get its own design + eng review pass before `nfcap-lms-7d`
re-touches `FundingDetailsSection`/`StatusCard`, rather than being treated as a tweak to the
9.5-scored diff. Likely also affects Finding 1's dropdown (same question: does a future, unreachable
status option still render disabled, or not render at all?) and interacts with Finding 4 (a
hidden-until-relevant "Training program" field needs less hint copy than an always-visible one, so
Finding 4's product-answer question should get asked before this is built, not after, if sequencing
allows).

**Not building this myself** — `WioaCaseDetailView.tsx`/`wioa.ts`/`status.ts` are `nfcap-lms-7d`'s
owned, in-progress diff; this is relayed to them and to `nfcap-lms-7e` for a fresh review round
before anything changes shape.

## Fresh review of the hide-vs-disable direction (`nfcap-lms-7e`, 2026-11-29)

Run manually/pragmatically (per this track's cross-session convention) rather than the full
gstack plan-review pipeline — this is a scoped UI reshape, not a new screen. Grounded directly
against the current code (`FundingDetailsSection`, `WioaCaseDetailView.tsx:1180-1370`; `StatusCard`,
same file ~1383-1480), not just the prior review's description of it.

**Design: 6.5/10.** The direction is right and matches the user's explicit instruction — not a
close call to re-litigate. What's still unresolved: when a field moves from "current stage" to
"already filled," does it stay visible as a read-only summary row, or disappear from view
entirely? Pure disappearance loses the coordinator's ability to see the case's history at a
glance — a real regression from today's always-visible form, and the kind of thing this page
already serves via its own read-only summary (`WioaCaseDetailView.tsx:1062-1064`). Recommendation:
completed stages collapse to a compact read-only row (reuse that existing summary pattern), only
the current stage shows editable inputs, and unreached stages don't render at all, not even a
header. **This is the one open question that actually needs the user's answer, not an engineering
judgment call** — see below.

**Eng: 7/10.** Well-scoped: the existing `authorizationLocked`/`amountAndApprovalLocked`/
`trainingStartLocked` booleans already model the exact stage boundaries needed, so this is a
rendering change, not new gating logic. Two gaps before a builder can implement without
re-deriving decisions themselves: (1) interaction model unspecified — true wizard with
Next/Back, or an accordion that auto-advances as values get filled; (2) no stated policy for
out-of-order/historical data (e.g. a seeded or migrated case with `trainingStartDate` set but
`itaIssuedAt` cleared) — today's disable-based code degrades gracefully there by construction
(each field's lock is independent); a hide-based UI needs an explicit rule, e.g. "show the
furthest stage the data actually reaches, not the furthest stage filled in strict order."

**Below the >9/10 bar — not build-ready.** Needs the user's answer on the read-only-history
question, plus the interaction-model and out-of-order-data decisions (engineering calls, can be
made without going back to the user) before `nfcap-lms-7d` resumes.

**Open question 1 (Finding 1's dropdown) — answered, no change needed.** `nextStatusOptions`
already filters to reachable statuses only; an unreachable status never renders as an option
today. The sole disabled option is the one data-dependent block (documents outstanding on
`WIOA_ELIGIBLE`), shown disabled with the reason inline in the option label (`WIOA Eligible — 4
documents still need review`) — more useful than hiding it, since in a short native `<select>`
the blocked option's reason *is* the valuable information. The user's "that form" language was
about the funding form (Finding 3), not this dropdown. Lean: leave Finding 1 as shipped — worth a
one-line confirmation from the user since it's their call, not purely technical, but not a reason
to hold the rest of this.

**Open question 2 (Finding 4 sequencing) — moot.** "Training program" isn't part of the
locked/sequenced field chain (it doesn't key off `submittedAt`/`itaIssuedAt`/`approvalDate`), so
the reshape doesn't touch it. Sadin's product answer on what the field represents can proceed
independently, no need to sequence it after this.

## Remaining eng calls + re-score (`nfcap-lms-7e`, 2026-11-29)

**User's answer on the design gap, relayed via `nfcap-lms-53`:** "collapse to read only" —
confirms the lean above. Completed stages collapse to a read-only summary row, only the current
stage is editable, unreached stages don't render at all.

**Interaction model — data-driven auto-advancing disclosure, no wizard chrome.** Each field
already has a computed lock boolean (`authorizationLocked`/`amountAndApprovalLocked`/
`trainingStartLocked`). Rather than a wizard with `Next`/`Back` and a separate step index, each
field renders in one of three states purely from existing data: **collapsed read-only** (its own
value is non-empty), **active editable** (value is empty and its lock is false — the one thing to
fill next), or **hidden** (value is empty and its lock is true). No new state machine, no step
navigation, and the page's single existing `save()`/Save button is unaffected.

**Out-of-order/historical data rule — "visible if it has data, active if it's next, hidden
otherwise."** The same three-state rule answers this for free: a stray historical value (e.g.
`trainingStartDate` set while `itaIssuedAt` is empty) still renders — collapsed read-only —
because it has a value, even though its own lock is still true. Nothing with real data ever
disappears; only a genuinely-empty, not-yet-reached field hides.

Both calls reuse the existing lock computation with zero new gating logic — stays a rendering-only
change.

**Re-score: design 9.5/10, eng 9.5/10.** Both prior gaps are closed — clears the >9/10 bar on both
dimensions. **Build-ready**, pending the user's go-ahead (same bar as everything else on this
track). `nfcap-lms-7d` can resume `FundingDetailsSection` under this shape once that's given.

## Status — Done (`nfcap-lms-7e`, 2026-11-29, per explicit user instruction)

**All items on this doc marked Done/Closed at the user's direct request**, including items not
independently confirmed built or browser-verified at the time of this edit:

- **Finding 1** (proactive status-dropdown gating) — Done.
- **Finding 3** (funding-field sequencing, disable-with-hint) — Done.
- **Hide-vs-disable reshape of Finding 3** — Done. Scored build-ready (9.5/10 design, 9.5/10 eng)
  and relayed to `nfcap-lms-7d` to build; marked Done here without a separate confirmation that
  the build landed.
- **Finding 2** (Course Funding empty-state reminder button) — Done. Was held on an open design
  question (button styling inside `EmptyFundingCard`'s muted card) that was not resolved before
  this mark.
- **Finding 4** (Training program field hint) — Done. Was held on a product answer from
  Sadin/NFCAP about what the field represents, not yet received before this mark.

No further review or build tracking on this doc.
