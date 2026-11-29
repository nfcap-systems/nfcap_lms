# Case A #3 (resend half) — confirm, don't block, on a rapid repeat outreach send

**Source:** Case A finding #3, split in two during ground-check. The "Call button looks dead" half
was wrong (it's a real `tel:` link, left alone). This half — should staff be stopped from sending
another outreach email to a learner who was just emailed — was real and open, resolved by asking
the user: standard industry pattern (Salesforce/HubSpot/Intercom/Front) is never hard-block a
repeat send, surface "last sent" near the action, and confirm (not block) on a rapid repeat. The
user confirmed this approach.

**Scope:** `src/app/learner/funding/FundingView.tsx`'s `openEmailDialog`/`confirmSend` (the
"Email" button on the "Your matched workforce office" card, ~line 408-484).

---

## 1. What's already there to build on — no new data needed

`communications` (`WioaCommunicationRecord[]`) is already a prop on this component (confirmed:
rendered below as the "Outreach log" card, line 522-547) — `channel`, `recipient`, `sentAt`,
`status` per entry, already the full send history. `lastEmailSentAt` is derivable in one line from
data already in hand: the most recent `communications` entry where `channel === 'EMAIL'` and
`status !== 'FAILED'`.

The existing backend rate limit (`enforceRateLimit`, `src/lib/actions/wioa.ts:1113`, 20/15min) stays
exactly as it is — that's the safety-net layer (item 4 of the pattern), not the UX layer. Nothing
to change there.

## 2. Proposed build

| Option | Shape | Pro | Con | Score |
| --- | --- | --- | --- | --- |
| A — Show "Last emailed {relative time}" as small muted text under the Email button whenever `lastEmailSentAt` exists; if `openEmailDialog()` is called within a short window (propose 4 hours) of that timestamp, show a one-line confirm inside the existing dialog ("You emailed this contact {time} ago — send again?") instead of a separate modal, with the same Confirm & Send button already there | Zero new UI chrome (reuses the existing `Dialog`), zero new queries, matches the stated industry pattern exactly (inform always, confirm on rapid repeat, never block) | Need to pick the "rapid repeat" window — 4 hours is a reasonable first guess, not derived from anything in this codebase; flagging as adjustable copy, not locked | 9/10 |
| B — Disable the Email button entirely for N minutes/hours after a send | Simplest to build | This is exactly the hard-block the user confirmed against — directly contradicts the pattern just agreed on | 1/10 |

**Lean: Option A.**

## Review (`nfcap-lms-7e`, 2026-11-30) — design 9/10, eng 9/10

Run pragmatically, scoped UI change.

**Design 9/10.** Matches the agreed pattern exactly: always-visible context, confirm instead of
block on a rapid repeat, reuses the existing dialog rather than adding new chrome. Docked slightly
only because the exact repeat window (4 hours, proposed above) is a first-pass guess, same caveat
as other first-pass copy in this track — not a blocker, just flagged as adjustable.

**Eng 9/10.** Zero new queries (data already in hand via the existing `communications` prop), zero
new dependencies, reuses the existing `Dialog`/`confirmSend` flow unchanged apart from the added
confirm copy. Docked slightly only for the same window-value caveat as above.

**Clears >9/10 on both. Build-ready.**
