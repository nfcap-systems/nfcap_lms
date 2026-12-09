# Partner Staff visibility gaps — kickoff plan

**Source:** found 2026-12-02 while verifying the Realtime rollout's Partner slice
(`docs/plans/realtime-sync-architecture-kickoff.md`'s Phase 3). Testing a live case-status change
against `/partner/[caseId]` surfaced that nothing on that page shows case status at all — which
led to a full cross-check of `WIOA_Eligibility_Matching_App_Developer_Specification.pdf` against
every field Partner Staff is already permitted to read, on both Partner screens
(`PartnerRosterView.tsx` at `/partner`, `PartnerTraineeDetailView.tsx` at `/partner/[caseId]`).

**The access rule, confirmed, not re-litigated:** `docs/wioa/WIOA_INTEGRATION_PLAN.md` §5a is
explicit — Partner Staff "does **not** see funding amounts/requests," and that is the *only*
restriction named. Case status is never listed as restricted; the RLS policy backing the real-time
trigger (`wioa_case_select`) already grants Partner Staff full read access to the case row,
`status` included. Every gap below is therefore "allowed to see, not shown" — a UI gap, not a
rule this plan is trying to change.

**Scope:** `src/components/wioa/PartnerRosterView.tsx`, `src/components/wioa/PartnerTraineeDetailView.tsx`,
`src/app/partner/page.tsx`, `src/app/partner/[caseId]/page.tsx`, `src/app/partner/reports/page.tsx`,
`src/lib/data/wioa.ts` (one data-layer fix, item 6).

---

## 1. Case status (including closed/terminal state) — High

**Finding:** neither screen shows any individual case's status. The roster shows only an
*aggregate* KPI badge per phase ("Eligibility process: 3"); no per-row status, no status column.
The detail page shows document statuses and course progress only — nothing from `WioaCase.status`,
`closedAt`, or `closureReason`. A closed/ineligible case renders identically to an open one.

**Why the existing `PARTNER_PHASE_LABEL` map (`PartnerRosterView.tsx:36-42`) doesn't fully solve
this:** it buckets the 14 real statuses into the same 6 `WioaUiPhase` values the learner-facing UI
uses. `WIOA_ELIGIBLE` and every pre-review status (`DOCUMENTS_PENDING`, `INTAKE_APPOINTMENT_SCHEDULED`,
etc.) all land in the same `'Eligibility Review'` bucket — so even with this map, a case that has
*already cleared* eligibility would display identically to one still waiting on document review.
That distinction (cleared vs. still pending vs. closed) is exactly the information Partner Staff
needs to know what follow-up, if any, is still theirs to do.

| Option | Shape | Pro | Con | Score |
| --- | --- | --- | --- | --- |
| A — New partner-facing label off the raw 14-status enum | A new `PARTNER_STATUS_LABEL: Record<WioaEligibilityStatus, string>` (plain-language, same tone as the existing phase map), rendered as one `Badge` per row and on the detail page header | Preserves the WIOA_ELIGIBLE / still-pending / closed distinction that actually matters for follow-up; reuses the existing badge/tone pattern | One more label map to maintain alongside `PARTNER_PHASE_LABEL` and `WIOA_ELIGIBILITY_STATUS_LABEL` | 9/10 |
| B — Reuse `PARTNER_PHASE_LABEL` as-is | Render the existing 6-phase label per row/detail | Zero new code | Loses exactly the distinction that motivated this plan (WIOA_ELIGIBLE reads identically to "still under review") | 4/10 |
| C — Show the raw coordinator-facing label (`WIOA_ELIGIBILITY_STATUS_LABEL`) | No new map, reuse Coordinator's own labels | Zero new code, fully accurate | Violates the standing "no WIOA jargon for Partner" rule (`MOCKUP-INDEX.md:635-638`) — "WORKFORCE_BOARD_MATCHED" styled text is exactly what that rule exists to avoid | 2/10 |

**Recommendation: Option A.** Closed cases additionally render a distinct tone (e.g. a muted/grey
badge rather than the in-progress accent) and, on the detail page only, a one-line reason if
`closureReason` is set — matching how `WioaDocumentRecord`'s own rejected-reason text is already
surfaced elsewhere in this same file.

## 2. Appointment date/time — High

**Finding:** the follow-up queue can flag `APPOINTMENT_UPCOMING` as a reason ("Upcoming
appointment"), but the actual `scheduledAt` date is never rendered anywhere Partner Staff can see
it — not in that queue item, not on the detail page, even though `Appointment` rows are already
included in `WioaCaseDetail.appointments` and nothing restricts Partner from reading them.

**Recommendation:** add a "Next appointment: `<date>`" line to the detail page (only when an
unscheduled-but-upcoming appointment exists — most cases will have none, so this should not render
an empty section), and extend the roster's follow-up-queue row to show the date inline next to the
"Upcoming appointment" label instead of just the bare reason text. Low complexity — the data is
already fetched by both pages' existing queries; this is a render-only change.

## 3. Workforce board / AJCC / contact assignment — Medium

**Finding:** `boardName`/`ajccName`/`contactName` are already present on `WioaCaseDetail` and never
rendered on either Partner screen, even though nothing restricts this data from that role.

**Recommendation:** add a small "Matched to: `<board>` · `<AJCC>`" line near the header on the
detail page only (not the roster — would add a column for data that's rarely the first thing a
Partner Staff member needs when scanning their list). Skip adding `contactName` for now — the
spec's reference visual shows contact info paired with Email/Call *actions*, which only exist on
the learner's own Funding page today; showing a name with no action attached is lower value than
items 1/2 and risks implying a capability (contacting the board) that doesn't exist on this screen.

## 4. ETPL apprenticeship-interest milestone — Medium

**Finding:** `etplInterestDeclaredAt` exists on `WioaCaseDetail`, never rendered. It's a real,
staff-set progress marker (Q9c, `docs/plans/wioa-spec-alignment-kickoff.md`), relevant to "review
progress" even though it sits right next to the funding workflow it's a precursor to.

**Recommendation:** one line on the detail page, visible only once declared ("Declared interest in
apprenticeship funding on `<date>`") — no action attached, display-only, and carefully worded to
describe *interest*, not funding status, so it doesn't read as a backdoor funding-amount leak.

## 5. Dashboard filters — Medium

**Finding:** spec §16 asks for filters by Cohort, city, county, workforce board, AJCC, case
manager, status, training program. Today only a document-status filter + free-text search exist.

**Not all 7 are worth building** — same reasoning `DEMO-5` already applied to a different field:
`PRODUCT_CONTEXT.md` confirms NFCAP runs exactly one pathway today, so a "training program" filter
has nothing to filter between, and "case manager" is always the Coordinator who happens to be
assigned — not a dimension Partner Staff's own, already-pre-scoped-to-them roster benefits from
filtering by. City/county aren't tracked as distinct queryable fields on `WioaCaseRecord` today
(only on the board/jurisdiction tables, not denormalized onto the case) — adding them would be new
schema work, not a filter-UI gap.

**Recommendation:** add filters for the two fields that are both real columns already on the case
and genuinely useful at Partner's own scale: **Cohort** (already shown as a column, not yet
filterable) and **status** (once item 1 ships, since there's no point filtering by a field the UI
doesn't display). Skip workforce board (Partner Staff's assigned cases are typically one board in
practice — confirm this isn't actually needed before building it), city/county/case
manager/training program for the reasons above.

## 6. Board-performance metrics wrongly gated behind `includeFunding` — Medium, data-layer bug

**Finding:** `getWioaReportingSummary` (`src/lib/data/wioa.ts:1002-1033`) computes the entire
`boardPerformance` array — which mixes real dollar fields (`totalApprovedAmount`,
`totalRequestedAmount`, `avgDaysToApproval`) with two non-monetary fields the spec explicitly
wants Partner Staff to see (`approvalRate`, `avgDaysToEligibility`) — behind one single
`opts?.includeFunding` flag. Partner's own `/partner/reports/page.tsx` never passes
`includeFunding: true` (correctly, per R4), so it loses the whole section, including the two
fields R4 was never meant to restrict.

**Recommendation:** split `WioaBoardPerformance` into two always/conditionally computed pieces —
`approvalRate`/`avgDaysToEligibility`/`totalCases`/`determinedCases`/`eligibleCases` computed
unconditionally (they only ever touch `WioaCase`/`statusHistory`, never `WioaCourseCase`/
`EtplFundingRequest`/`FundingAuthorization`), and the genuinely monetary fields
(`fundingConversionRate`, `totalApprovedAmount`, `totalRequestedAmount`, `fundedCases`,
`avgDaysToApproval`) still gated behind `includeFunding` exactly as today. `WioaReportsView.tsx`'s
render guard (`{fundingImpact && boardPerformance && (...)}`) needs the same split so Partner Staff
sees a "Board performance" section with eligibility metrics only, while Coordinator/Admin still
get the full section including funding. This is the one item here that's a real pre-existing bug
rather than a missing feature — worth fixing regardless of what else in this plan ships.

---

## Build order

Items 1 and 2 are the ones that actually block the stated job ("review progress... record
follow-up") — build first. Item 6 is an isolated data-layer fix with no UI dependency on the
others — can land independently, any time. Items 3-5 depend on nothing from 1/2/6 either, but are
lower-value; sequence them last.

## Status — closed 2026-12-07

All 6 items built and merged to `stage` via PR #54 (merge commit `512f6430`), on the
`feature/partner-visibility-gaps` branch (built in a separate worktree, since removed). Manually
verified against live deployed data before merge: status badge, matched board/AJCC, and next
appointment date all confirmed rendering correctly on `/partner/[caseId]`. Not independently
re-checked: Coordinator/Admin's Reports page still showing the full funding section unaffected by
item 6's fix, and the Cohort/Status filter combination on the roster under real (not single-case)
data. See `CLAUDE.md`'s "Current state" for the one process deviation this merge involved (no
Anish review, on the user's direct instruction).
