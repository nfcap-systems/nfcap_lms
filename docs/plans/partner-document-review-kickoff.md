# Case B, item #2 — Partner Staff can't Accept/Reject documents

> **Closed 2026-11-30, commit `3fa3e49`.** Kept for the planning/review detail behind the fix; the
> outcome is recorded in `docs/build/DEFECTS_AND_HARDENING.md`'s `D-10` row and `CLAUDE.md`'s
> current-state section.

**Source:** relayed via `nfcap-lms-0d`'s Case B audit. `PartnerTraineeDetailView.tsx` has no
Accept/Reject action for a trainee's uploaded WIOA documents — only "View" (for
accepted/not-applicable docs) and "Send reminder" (for missing/rejected docs). Coordinators
already have Accept/Reject on the equivalent screen.

**Confirmed in scope, not a new permission model — two independent checks:**
- `docs/MOCKUP-INDEX.md:640-641`: "`PTN02-LearnerDetail` ... Includes document Accept/Reject —
  confirmed in scope (`NFCAP_LMS_Production_Scope_Summary_Client.md:31`: step 3's document
  accept/reject is 'Trainee, **Partner Staff**')." Already approved, not a new decision.
- `setWioaDocumentStatus`'s access check, `requireMasterCaseAccess`
  (`src/lib/actions/wioa.ts:39-51`), already explicitly authorizes `PARTNER_STAFF` for their own
  assigned case (`masterCase.assignedPartnerStaffId !== user.id` → throw; otherwise allowed). This
  is a pure UI-wiring gap — zero new server-side authorization work.

---

## 1. What's actually missing, read directly against both files

`PartnerTraineeDetailView.tsx`'s per-document action area (lines 219-237) is a single ternary:
MISSING/REJECTED → "Send reminder" button; everything else → "View" button. There's no Accept/
Reject anywhere, and no per-row local state to hold a "reviewing, entering a rejection reason"
mode — `wioaCase.documents.map(...)` renders rows inline in the parent component, not via a
sub-component, so there's nowhere to put that state without a small refactor.

Coordinator's equivalent (`DocumentReviewRow`, `WioaCaseDetailView.tsx:513-650`) already has the
full pattern: its own `reviewing`/`reason` state, a `review(status)` function calling
`setWioaDocumentStatus(doc.id, status, status === 'REJECTED' ? reason : undefined)`, Accept/Reject
buttons gated on `doc.status === 'UPLOADED' || doc.status === 'UNDER_REVIEW'`, and a reject-reason
`Textarea` shown only while `reviewing`. The action itself needs zero changes — this is reusing an
already-shipped, already-tested server action end to end.

## 2. A second, smaller gap found in the same region: View and the review action are wrongly
coupled as mutually exclusive

Coordinator's row shows "View" independently (whenever `doc.fileName` exists) *and*, separately,
Accept/Reject when reviewable — the two aren't mutually exclusive. Partner's current single
ternary makes them exclusive: a `REJECTED` document (which still has the original `fileName` on
record) only gets "Send reminder," with no way to view what was actually rejected. That's a real,
pre-existing usability gap in the current build, same root cause as the missing Accept/Reject (the
action area was built as one slot instead of independent, stackable actions) — worth fixing in the
same pass rather than leaving it once the row is being touched anyway.

## 3. Proposed build

| Option | Shape | Pro | Con | Score |
| --- | --- | --- | --- | --- |
| A — Extract a `PartnerDocumentRow` sub-component (mirrors `DocumentReviewRow`, trimmed to what's actually in scope: no version-history toggle, no upload-cap override — those weren't asked for and aren't in the confirmed-scope line above). Independent action slots: View (whenever `fileName` exists) + Accept/Reject (`UPLOADED`/`UNDER_REVIEW`) + Send reminder (`MISSING`/`REJECTED`) — not a single ternary. Reuses `setWioaDocumentStatus` unchanged. No toast on success, matching this component's own existing convention (`saveNote`/`sendReminder` use plain `router.refresh()`, no `sonner` import today) rather than importing Coordinator's toast pattern | Reuses the proven, already-tested server action with zero new authorization logic; fixes the View/Reject coupling bug in the same small diff; stays consistent with this file's own existing style instead of importing a different convention from Coordinator's file | A real but small refactor (inline map → sub-component) to get per-row state, not a one-line change | 9.5/10 |
| B — Keep the single ternary, just add a third branch for Accept/Reject, no state refactor | Smaller diff | Can't hold a per-row "entering rejection reason" `Textarea` state cleanly without it leaking across rows (shared state would show the reject box on every row at once, or need an id-keyed state object instead of a real refactor — same complexity, worse code) — and leaves the View/Reject coupling bug unfixed | 5/10 |

**Lean: Option A.**

## Review (`nfcap-lms-7e`, 2026-11-30) — design 9.5/10, eng 9.5/10

Run pragmatically per this project's standing convention for scoped changes this size.

**Design 9.5/10.** Matches the confirmed-scope line exactly (Accept/Reject only, nothing beyond
it), reuses Coordinator's already-validated interaction pattern for consistency across the two
roles doing the same kind of action, and the View/Reject decoupling fix removes a real, silent gap
in the current build rather than leaving it. No open question — the action, its gating
(`UPLOADED`/`UNDER_REVIEW`), and the reject-reason flow are all already specified by the existing
server action and Coordinator's shipped UI; nothing here is new product/design territory.

**Eng 9.5/10.** Zero new server-side work (action + its authorization already exist and already
cover `PARTNER_STAFF`), zero new dependencies, and the one refactor (inline map → sub-component) is
mechanical, not risky — it's extracting state that already needs to exist, not inventing new
behavior. Deliberately narrower than Coordinator's row (no version history, no upload-cap
override) since those weren't asked for and aren't in the confirmed-scope citation above — resist
scope creep here even though the reference implementation has more.

**Clears >9/10 on both. Build-ready — no further review needed before `nfcap-lms-0d`'s builder
starts.**
