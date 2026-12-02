# D-7 — Partner Staff dashboard (PTN01-Roster) measures the wrong thing

> **Closed 2026-11-30, commit `3fa3e49`.** Kept for the planning/review detail (rated options,
> design/eng scores) behind the fix; the outcome itself is recorded in
> `docs/build/DEFECTS_AND_HARDENING.md`'s `D-7` row and `CLAUDE.md`'s current-state section — read
> those for status, this file for how the decision was reached.

**Source:** relayed via `nfcap-lms-0d` as part of "Case B" (4 Partner Staff gaps found in a
doc/memory audit). Spec §16 (Partner/Staff Dashboard) wants a follow-up queue sorted by urgency,
cohort-pipeline stage counts, and a document-readiness breakdown. Current build
(`PartnerRosterView.tsx`) has a "Follow-ups this week" KPI that only counts whether staff sent a
reminder in the last 7 days — no urgency logic, no overdue flag, no pipeline counts, no
document-readiness anywhere.

**User confirmed 2026-11-30 to proceed now** (this was deferred pending the DEMO-1..7 register
closing; the register is marked Closed, user explicitly accepted that as satisfying the
deferral despite real unverified gaps behind some of those entries).

---

## 1. Both "open product questions" from the relay are already-closed decisions, not new calls

The relay flagged two things as needing a product answer from Sadin/Manjila. Checked
`docs/MOCKUP-INDEX.md` directly — both are already decided, recorded, and approved. Per
`CLAUDE.md`'s "do not reopen decisions already closed" rule, neither goes back to the user.

- **"Approval rate / funding conversion" (spec §16 ask) vs. "no funding amounts" (approved board
  rule).** `docs/MOCKUP-INDEX.md:805`: PTN01-Roster's row states "**R4: no funding amounts**,"
  approved 2026-11-28 (user). This is the controlling, already-approved decision — the spec's
  broader ask is a known, deliberate deviation here, not an open question. **Resolution: do not
  add approval-rate/funding-conversion to this dashboard.**
- **Whether `phaseCounts` (cohort-pipeline stage counts) violates "no WIOA jargon for Partner."**
  `docs/MOCKUP-INDEX.md:635-638`: "`PTN01-Roster` — columns deliberately avoid *any* WIOA
  phase/status jargon (not just dollar figures) ... reading the role table's restriction as
  strictly as reasonably possible rather than assuming phase labels are safe to reuse."
  **Resolution: do not show raw `WIOA_UI_PHASES` labels** ("Registration" / "Matching" /
  "Contact" / "Eligibility Process") or counts keyed to them. Spec §16 still wants *some* pipeline
  signal, so the fix is a Partner-specific plain-language label map for the same four phase
  buckets, not omitting the signal entirely — see §3 below.

## 2. What's already built and reusable — this is mostly wiring, not new logic

`getWioaReportingSummary` (`src/lib/data/wioa.ts:792`) already computes exactly the three things
spec §16 wants — `phaseCounts`, `documentReadiness`, `followUpQueue` — and already supports:
- `assignedPartnerStaffId` filter (line 795, 799-801) — scopes the whole summary to one Partner
  Staff member's own cases, same filter `partner/page.tsx:16` already uses for `getWioaCases`.
- `includeFunding?: boolean` (line 796) — an explicit, already-built opt-out. Passing `false`
  (the default) is the mechanism that satisfies R4 above with zero new code.

`partner/page.tsx` never calls `getWioaReportingSummary` at all today — it only calls
`getWioaCases`, and `PartnerRosterView.tsx`'s `kpis.followUpsThisWeek` (line 128-135) is computed
client-side from `r.lastFollowUp` existence within 7 days, nothing like the real trigger logic.

## 3. Two real gaps found reading the shared helper, not in the original relay

- **`followUpQueue` isn't actually sorted by urgency today, for any caller.** Checked the push
  loop (`src/lib/data/wioa.ts:895-920`) — items are pushed in query-iteration order, not ranked.
  `determineWioaFollowUpReason` (`src/lib/wioa/follow-up.ts:47-98`) already encodes an implicit
  priority via its `if`/`else` chain (`UPLOAD_CAP_REACHED` > `DOCUMENT_REJECTED` > `NO_RESPONSE` >
  `DOCUMENTS_PENDING` > `ELIGIBLE_NO_FUNDING` > `APPOINTMENT_UPCOMING`) but nothing sorts the queue
  by it. Spec §16 explicitly wants "sorted by urgency" — this needs an actual sort, and it's a gap
  in the shared function, not something new to this ticket.
- **The existing `reason` text is WIOA jargon and references funding — can't be shown to Partner
  as-is.** E.g. `ELIGIBLE_NO_FUNDING`'s reason is `"Eligible — no ETPL funding request started
  yet"` — "ETPL" and "WIOA Eligible" are exactly the jargon `docs/MOCKUP-INDEX.md:635` says to
  avoid, and it references funding-request state, brushing against R4's spirit even without a
  dollar figure. The existing `reasonCode` (a stable enum, not display text) is fine to reuse;
  the human-readable string needs a Partner-specific plain-language translation, same pattern as
  `WIOA_STATUS_LABEL`-style per-audience label maps already used elsewhere in this codebase.

## 4. Proposed build

| Option | Shape | Pro | Con | Score |
| --- | --- | --- | --- | --- |
| A — Wire `getWioaReportingSummary({ assignedPartnerStaffId: user.id, includeFunding: false })` into `partner/page.tsx`; sort `followUpQueue` by `reasonCode` priority (shared fix, benefits every caller); add a `PARTNER_PHASE_LABEL`/`PARTNER_FOLLOWUP_REASON_LABEL` translation layer (new, small, Partner-only) over the existing `reasonCode`/phase keys; replace the KPI row's weak "Follow-ups this week" with the real queue count + overdue flag, and add a document-readiness breakdown row (complete/missing/under-review/rejected, already computed) | Reuses the real, shared, already-tested urgency logic and filters; the sort fix benefits Reports/cron too; new code is exactly two small label maps, no new data-fetching or business logic | The urgency-sort fix touches a function three callers share (`getWioaReportingSummary`'s own callers) — needs a quick check that Reports' own display doesn't assume today's unsorted order before landing it there, not just assumed safe | 9/10 |
| B — Build a parallel, Partner-only urgency/readiness computation instead of reusing `getWioaReportingSummary` | No risk of touching a shared function other callers depend on | Duplicates business logic (`determineWioaFollowUpReason`'s priority chain, document-status tallying) that already exists in exactly one place for exactly this reason (the function's own comment says "single source of truth... so the business-day fix and the trigger set can't drift between the two callers") — reintroduces the drift risk this function was built to prevent | 3/10 |

**Lean: Option A.** Before landing the sort fix in the shared function, check `getWioaReportingSummary`'s other call sites (Reports page, the cron sweep) don't rely on `followUpQueue`'s current unsorted order — a quick grep, not a design question.

## 5. Design: the two new label maps, spelled out so nothing is invented at build time

**Plain-language phase labels** (replacing `WIOA_UI_PHASES` display, Partner-only — the underlying
phase *keys* stay the same enum values, only the Partner-facing text changes):
- `Registration` → "Just signed up"
- `Matching` → "Finding your office" *(reads odd for staff — reconsider as "Matching in
  progress")*
- `Contact` → "Reached out, waiting to hear back"
- `Eligibility Process` → "Confirming eligibility"

**Plain-language follow-up reasons** (`reasonCode` → Partner-facing text, dropping ETPL/funding
references):
- `UPLOAD_CAP_REACHED` → "Can't upload more documents — needs your help"
- `DOCUMENT_REJECTED` → "A document was rejected — needs resubmission"
- `NO_RESPONSE` → "No response in a few business days"
- `DOCUMENTS_PENDING` → "Documents still pending"
- `ELIGIBLE_NO_FUNDING` → "Eligible — hasn't picked a course yet" *(drops "ETPL"/"funding
  request," keeps the real signal)*
- `APPOINTMENT_UPCOMING` → unchanged ("Upcoming appointment on {date}") — already plain language

These six/four labels are a first-pass proposal, not locked — flagging as copy the user may want
to adjust, not an engineering decision to silently finalize.

## Review (`nfcap-lms-7e`, 2026-11-30) — design 9/10, eng 9/10

Run pragmatically (scoped UI + one shared-function sort fix, not a new screen), per this project's
standing cross-session convention for changes this size.

**Design 9/10.** Both label maps directly implement already-approved constraints (no raw jargon
reuse, no funding figures) rather than inventing new rules, and the readiness/urgency signals map
cleanly onto spec §16's three asks. Docked slightly only because the label copy in §5 is a
first-pass proposal the user should skim before it's final — not a blocker to building against,
since the underlying mechanism (label map keyed by existing enum, not new state) doesn't change
regardless of the exact wording chosen.

**Eng 9/10.** Reuses the one real existing data function end to end (filter, funding opt-out,
all three metrics) with no duplicated business logic — the right call per the function's own
"single source of truth" comment. Docked slightly for the shared-function sort fix needing a
one-time check of Reports'/the cron sweep's assumptions before landing, not because the fix itself
is risky.

**Clears >9/10 on both. Build-ready.**
