# WIOA funding-amount inputs — USD currency formatting

**Source:** user screenshot, 2026-11-29, `/coordinator/[caseId]`'s funding edit form — "Requested
amount" renders as a bare browser-native number spinner, no `$`, no USD formatting. Split out of
`docs/plans/demo-6-signup-prefill-and-polish-plan.md` (tracked there as `DEMO-7`) since that doc's
own stated scope is the signup form (`SignupAstryx.tsx`/`SignupWioaAstryx.tsx`), not a coordinator
page — see that doc's item 9 for the original draft and the review history that corrected it.

**Scope:** `src/components/wioa/WioaCaseDetailView.tsx` only — `requestedAmount` (lines 1259-1266)
and `approvedAmount` (lines 1310-1318), the only two currency fields in the codebase (grepped
`step="0.01"` project-wide, no other hits).

---

## The gap

Both fields are plain `<Input type="number" min="0" step="0.01">` with no `$` prefix and no
thousands separator while typing. The **read-only summary view already formats correctly** —
`formatMoney()` (`WioaCaseDetailView.tsx:85-88`) renders `$5,000.00`-style output at lines 1088 and
1112 — so the gap is specifically the editable inputs, not the whole page.

## First draft was wrong — corrected here

The original draft (demo-6 doc, item 9) proposed reusing `@astryxdesign/core`'s `InputGroup`/
`InputGroupText`, on the claim that item 2 (mobile phone, same doc) had already proven that pattern.
**`nfcap-lms-7e`'s review caught that this doesn't hold up:** `InputGroup` is Astryx's component,
used only in `SignupWioaAstryx.tsx`. `WioaCaseDetailView.tsx` has **zero** `@astryxdesign` imports —
it's built entirely on this project's own local `Input`/`Field` (`@/components/ui`), a different
component library. Worse, `@astryxdesign/core/astryx.css` is only imported on
`login`/`signup`/`signup/wioa`/`forgot-password`/`reset-password` — not on any coordinator route —
so `InputGroup` would render unstyled there unless that CSS bundle got imported too, and that bundle
ships its own reset + Tailwind theme that could clash with this page's existing tokens
(`--nfcap-border`, `--ink`, `field-input`). Confirmed directly: `WioaCaseDetailView.tsx`'s imports
are `{ Badge, Button, Field, Input, Select, Textarea } from '@/components/ui'` — no Astryx anywhere.

**Corrected shape:** a small local `$`-prefix wrapper around the existing `Input` component —
`Input.tsx` is a 4-line `forwardRef` around a native `<input>`, so a flex container with a `$` span
plus left-padding on the existing `Input` costs about the same as the Astryx route did, without
pulling a second design system into a page that doesn't use one today.

| Option | Shape | Pro | Con | Score |
| --- | --- | --- | --- | --- |
| A — Local `$`-prefix wrapper, reusing `@/components/ui`'s existing `Input`, keep `type="number"` (native spinner, decimal validation, numeric keyboard on mobile) | No new design-system dependency; zero new parsing logic; native `type="number"` still gives correct `step="0.01"` validation | No live thousands-separator while typing (native `<input type="number">` cannot render commas) — a `$12000.00` value shows as `12000.00` with a `$` prefix beside it, not `$12,000.00`, until Save/reload shows the formatted read-only view | 9.5/10 |
| B — Replace with a masked text input: strip non-digits on change, re-render with commas live, store/submit the raw number | Matches the read-only view's exact formatting (`$12,000.00`) while typing, not just after | New custom formatting/parsing logic with no existing precedent in this codebase; loses the native numeric keyboard/spinner/`min`/`step` validation `type="number"` gives for free; real engineering cost for a field a coordinator fills in rarely, not continuously | not recommended |

**Lean: Option A**, corrected to drop Astryx entirely.

## Re-review (`nfcap-lms-7e`, 2026-11-29) — design 9.5/10, eng 9.5/10, clears the bar

Confirmed the correction directly: `WioaCaseDetailView.tsx:8`'s import line is `{ Badge, Button,
Field, Input, Select, Textarea } from '@/components/ui'` — no Astryx anywhere, as stated. Also
checked the CSS this builds on (`src/app/design-system.css:209-222`): `.field-input` is a plain
token-based style (fixed `44px` height, `14px` horizontal padding, `var(--nfcap-border)` /
`var(--surface)` / `var(--ink)`), so a `$`-prefix wrapper is pure CSS positioning on top of an
unchanged `Input` — absolutely-positioned `$` at the same `14px` left offset the input already
uses for its own padding, with the input's `padding-left` increased to make room. No risk of the
visual-system clash the Astryx version had.

**Design 9.5/10.** The `$` prefix is a well-understood convention (every currency field a
coordinator has used elsewhere does this), matches the read-only view it sits next to, and reuses
this page's exact existing tokens rather than introducing new ones. Only non-blocking detail left
to the builder: the `$` glyph's color should be `var(--ink-muted)` (matching other secondary glyphs
on this page, e.g. the hint text) rather than full `var(--ink)`, so it doesn't compete with the
typed value — worth stating but not worth a re-score cycle over.

**Eng 9.5/10.** Zero new dependency, zero new parsing, reuses `Input` unchanged. Only non-blocking
detail: with exactly two call sites in one file, inline the wrapper at each `Field`/`Input` pair
rather than extracting a new shared component — two call sites in the same file don't earn an
abstraction yet; if a third currency field shows up elsewhere later, extract then.

**Clears >9/10 on both. Build-ready**, pending `nfcap-lms-7d`'s current coordinator-status-gating
diff landing on `WioaCaseDetailView.tsx` first (file-ownership note above still applies), and the
user's go-ahead.

## Not building yet — file-ownership note

Both target lines sit inside `WioaCaseDetailView.tsx`, which has an active uncommitted diff owned by
`nfcap-lms-7d` (the coordinator-status-gating-kickoff build,
`docs/plans/coordinator-status-gating-kickoff.md`). Editing those lines before that diff lands risks
a collision — queued to build once `7d`'s current pass is committed, not touching the file
underneath them.

## Status — Done (`nfcap-lms-7e`, 2026-11-29, per explicit user instruction)

Built by `nfcap-lms-53` on top of `nfcap-lms-7d`'s landed diff (`$`-prefix wrapper on
`requestedAmount`/`approvedAmount`, matching the reviewed Option A exactly — spot-checked against
source). Marked Done here per the user's direct instruction; no separate `agent-browser`/manual
pass confirming the rendered `$` prefix was completed before this mark.

## Next step

Corrected draft above, not yet scored. Sending to `nfcap-lms-7e` for `/plan-design-review` +
`/plan-eng-review`. Nothing builds until it clears >9/10 on both and the user says go.
