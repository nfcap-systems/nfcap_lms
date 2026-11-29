# DEMO-6 + signup-form polish — Round 2

**Status:** Items 1, 3, 5 built and live-verified 2026-11-29. **Item 4 (original ZIP→city/state
autofill) is superseded by item 8** (below) — removed from the form entirely, not just deprioritized;
see item 8 for what replaced it. Item 2 (mobile phone format) built and live-verified 2026-11-29:
fixed the reported rendering defect (the "+1" box read as a separate floating pill) by switching from
a hand-rolled flex div to `@astryxdesign/core`'s own `InputGroup`/`InputGroupText`; **revised again
2026-11-29** per a follow-up screenshot comparison — "+1"'s background now matches the input's own
`--color-background-surface` token instead of `InputGroupText`'s default muted grey, so it reads as
inline within one continuous field rather than a visibly separate boxed segment, and the digits input
now carries a `(XXX) XXX-XXXX` placeholder. Confirmed live via `agent-browser`.

**Item 6 (below) is new scope from 2026-11-29 follow-up feedback, not yet reviewed — do not build.**
Everything above item 6 was already reviewed (`/plan-design-review` + `/plan-eng-review` round 1:
item 1 9.5/10, items 2/4 had gaps now fixed, items 3/5 had small decisions now resolved) and is
built. Builds on the already-shipped `DEMO-5` (`docs/plans/demo-5-signup-known-set-plan.md`, 9.5/10,
merged to `src/app/signup/wioa/SignupWioaAstryx.tsx`).

**Source:** user feedback 2026-11-29, grounded against the running form (agent-browser,
`localhost:3000/signup` and `/signup/wioa`) and the actual code, not just the screenshots supplied.
Standing acceptance bar, same as `DEMO-5`: can a non-technical apprenticeship applicant complete
this unaided.

**Scope:** `src/app/signup/SignupAstryx.tsx` (Step 1) and `src/app/signup/wioa/SignupWioaAstryx.tsx`
(Step 2). Five items, rated separately below.

---

## 1. Date of birth calendar — real, reproduced bug

**Reproduced directly** (agent-browser screenshot): the calendar popover opens to the current month
(November 2026) with only single-month prev/next arrows — no year or decade jump. For a DOB field,
a 40-year-old applicant must click "previous month" **~430 times** to reach their birth year. The
underlying `@astryxdesign/core` `Calendar` component has no year-picker UI at all (checked its
source directly — the month/year label is plain text, not a control); a `Shift+PageUp` keyboard
shortcut jumps a year, but that's undiscoverable to a mouse-only, non-technical user.

Two things this field is missing regardless of which option is picked below: **`min`/`max` bounds**.
`src/lib/actions/wioa.ts:82` already enforces 18+ server-side ("You must be at least 18 years old to
start the WIOA eligibility process.") but the picker itself has no `max` (an applicant can currently
click into next month and pick a future date, or a date that makes them 5 years old, and only find
out it's rejected after submitting). Add `max` = 18 years before today, `min` = 100 years before
today, regardless of which option wins.

| Option | Shape | Pro | Con | Score |
| --- | --- | --- | --- | --- |
| A — `presentation="native"` | Forces the browser/OS native date control on every device (desktop included), not just touch. Documented default is `adaptive-native` (native only on coarse/touch pointers) — this explicitly overrides that for fine-pointer too. | Native controls (Chrome/Edge/Firefox/Safari) use typed mm/dd/yyyy segments with scroll/arrow-key increment per segment — no month-by-month clicking at all, which is the actual fix for a far-back date; zero custom code | Loses Astryx's styled popover look or desktop; native control styling varies slightly by browser/OS — acceptable for a field whose job is speed, not brand consistency | 9/10 |
| B — Keep Astryx popover, just add min/max | No navigation change | Zero new behavior to verify | Does not fix the actual reported problem — still ~430 clicks for a 40-year-old applicant, just now bounded clicks | 2/10 |
| C — Keep Astryx popover, add a custom year-jump control | A dropdown or quick-pick decade view bolted onto the existing popover | Keeps the on-brand popover look everywhere | New custom UI to build and maintain on top of a vendor component that doesn't expose a year-picker extension point (confirmed by reading its source — no such prop); real engineering cost for what Option A solves for free | 4/10 |

**Recommendation: Option A** — `presentation="native"`, plus `min`/`max` either way. This is the
one item in this round with a clear right answer; no open question.

**Confirmed (review round 1):** `presentation` and `min`/`max` (`ISODateString`) are real props,
verified directly in `DateInput.tsx:547-560`. `NativeDateField` still wraps in the same shared
`Field` component as every other input on this form — label/border/focus chrome stays consistent,
only the calendar surface itself changes.

**Nit from review, worth stating explicitly:** `min`/`max` must be computed from `new Date()` at
render time (e.g. `today.getFullYear() - 18`), not hardcoded as a frozen ISO string that goes stale
a year from now.

## 2. Mobile phone — fixed US country code + US format

Currently a bare `TextInput type="tel"`, no formatting, no prefix. Product is US-only (confirmed
already in `DEMO-6`'s own scope note).

| Option | Shape | Pro | Con | Score |
| --- | --- | --- | --- | --- |
| A — Static "+1" prefix (non-editable) + format-as-you-type 10-digit input `(XXX) XXX-XXXX` | A read-only "+1" sits to the left of the input; typing digits auto-inserts the `(`/`)`/`-`/space as the applicant types, same pattern as most US signup forms | Matches the client's exact ask; zero ambiguity about country, matches `autoComplete="tel"` already on the field | Needs a small formatter function — new code, not a config flag (no existing phone-mask utility in the codebase — checked) | 9/10 |
| B — Plain `tel` input, `+1` as placeholder text only | Minimal change | Almost no code | Placeholder disappears once typing starts — doesn't solve "fixed" the way the client asked; a placeholder is not a prefix | 2/10 |

**Recommendation: Option A.**

**Storage spec (a real decision, not yet made):** store as **E.164** (`+15551234567`), not the
display-formatted string. Checked every current reader
(`src/components/admin/LearnerProfileView.tsx:429` just renders the raw stored string;
`src/components/account/AccountSettingsForm.tsx:234-238` is a free-text edit field, not yet touched
by this plan) — nothing downstream assumes a particular format today, so this is a one-time choice,
not a migration. E.164 is the safer default if SMS ever gets built against this field later (Phase 6
territory), and the UI still *displays* the formatted version — only the submitted/stored value
changes shape.

**Flagged, not in scope here:** `AccountSettingsForm.tsx`'s own Mobile phone field stays plain free
text after this change — a learner editing their phone post-signup won't get the same formatting.
Worth a follow-up ticket, not bundled into this one (different screen, different review).

**Layout spec (was unspecified — a review gap):** checked `TextInput.tsx` directly — it has no
prefix/suffix/adornment slot (despite the vendor doc's keyword list mentioning "prefix"/"suffix",
no such prop actually exists in the component). So "+1" cannot sit inside the `TextInput`. Spec: an
`HStack gap={0}` containing (a) a small fixed-width box styled to match the `TextInput`'s own border
and height (same border color/radius, no right border, so it reads as one continuous control, not
two separate boxes) showing static "+1", directly butted against (b) the `TextInput` with its own
left border removed to complete the illusion of one field. Both sit under the single "Mobile phone"
label — the label is not duplicated.

**Cursor/backspace behavior (was unspecified — the other review gap):** the formatter strips all
non-digit characters from the field's current value on every keystroke, truncates to the first 10
digits, then rebuilds the display string by inserting `(` before digit 1, `) ` after digit 3, and
`-` after digit 6 — a standard controlled-input mask, recomputed fully on each change rather than
patched in place. This means backspacing through a `)` or `-` character deletes that punctuation
and the digit before it in the same visual backspace the way most US phone masks behave (standard,
expected behavior, not a bug) — it does **not** attempt to preserve exact cursor position through a
punctuation boundary, which is a known, accepted limitation of plain controlled-input masking
without a dedicated masked-input library (none exists in this codebase — confirmed). Verify this
manually via `agent-browser` before calling it done: type a full number, then backspace from the end
to empty, confirming no stuck/duplicated characters — not just that the format looks right when
typed forward.

## 3. Training/apprenticeship interest → documented in the title, not a field row

Currently (after `DEMO-5`) a static label/value row: "Training / apprenticeship interest: Flooring &
Tile Apprenticeship." The user's ask: this doesn't need to be its own field at all — it should be
stated in the page's own title/heading instead.

**Single option, no rating needed — low-risk, well-specified:** remove the field row entirely.
Change the Step 2 heading's supporting text (currently "Step 2 of 2 — these details are used to
match you to your local workforce board; they're not shared anywhere else in the app.") to name the
program directly, e.g.: *"Step 2 of 2 for your **Flooring & Tile Apprenticeship** application — these
details are used to match you to your local workforce board; they're not shared anywhere else in the
app."* The hidden `trainingApprenticeshipInterest` input (already added in `DEMO-5`) stays exactly as
is — only the visible field row is removed, not the submitted value.

**Mixed-weight rendering (was unspecified — a review gap):** checked `Text.tsx` — it has no
mixed-weight inline-span support of its own (a single `Text` is one weight). Spec: three adjacent
sibling `Text as="span"` elements (same `type="body" color="secondary" size="sm"` as today, `as`
already defaults to `'span'` so they flow inline) — plain / `weight="bold"` on just the program name
/ plain — not one `Text` with embedded markdown-style bolding.

**FormSection 3 title (was an oversight, now a decision):** once this ships, `FormSection step={3}`
has no training field left under it — only Employment status and Unemployment insurance status.
Rename its title from "Employment & training" to **"Employment status"**, since "training" no longer
describes anything in that section.

## 4. City/State/ZIP — the real `DEMO-6` decision, needs `/plan-eng-review`

The user's question ("if I start typing the text dynamic value, isn't city and state redundant?") is
exactly `DEMO-6`'s already-identified open question — not a new one. Grounded further this round:
`WorkforceJurisdiction` (`prisma/schema.prisma:499-514`) has `zip`/`city`/`county` but **no `state`
field at all**, and is explicitly documented in-schema as *"ZIP -> board/AJCC routing table... ZIP-only
lookup for the prototype — no city/county fallback"* — i.e. it's seeded only for jurisdictions NFCAP
has configured, not a general nationwide ZIP database. It cannot be reused as-is for this.

| Option | Shape | Pro | Con | Score |
| --- | --- | --- | --- | --- |
| A — Bundled US ZIP→city/state dataset, looked up **server-side only** | Applicant types ZIP once; City + State auto-fill and become read-only/confirmed, not re-entered | Fully solves the redundancy the user is asking about; no external network call, no per-signup cost; works offline/air-gapped | ~40k-ZIP dataset needs sourcing and periodic refresh as ZIPs get added/retired; adds a data file to maintain | 8/10 |
| B — Third-party ZIP lookup API (e.g. Zippopotam.us, SmartyStreets, Google) | Always current, no bundled data to maintain | Recurring cost (several of these are metered/paid at volume) and a new runtime dependency on an external service's uptime, directly on the signup critical path — a non-technical applicant mid-signup is the worst moment for a third-party outage | 5/10 |
| C — Validate-only (ZIP stays its own field, cross-checked against City/State for plausibility, nothing auto-filled) | No redundancy *removed*, just contradictions caught (e.g. ZIP 90210 with State "NY" flagged) | Needs the same city/state-per-ZIP data as Option A anyway to validate, but delivers less of the win (still two fields to type) | 5/10 |
| D — Leave as three independent fields (status quo) | Zero work | Doesn't answer the user's question at all — the redundancy they flagged stays | 1/10 |

**No recommendation forced here** — this is the cost/maintenance tradeoff the original `DEMO-6`
note said would need `/plan-eng-review` specifically, and that hasn't run yet. My lean is **Option
A** (bundled dataset): it's the only one that actually removes the redundancy without a recurring
external dependency sitting on the signup path, and "one city maps to many ZIPs" (noted in the
original `DEMO-6` write-up) cuts against a city/state→ZIP-list dropdown but not against the reverse
direction (ZIP→city/state), which is what's being proposed here and is a clean many-to-one lookup.
**This is the item to send to `/plan-eng-review`, not just `/plan-design-review`.**

**Four gaps from the eng review, now fixed:**

1. **Licensing, corrected.** "USPS/Census-derived" was wrong as written — USPS's own City-State
   product is a licensed CASS product, not redistributable, and Census ZCTA crosswalk files don't
   give a clean one-city-per-ZIP mapping on their own. Named source instead: **GeoNames' US ZIP
   dataset (CC BY 4.0, free, explicitly redistributable with attribution)**, or simplemaps' free-tier
   US ZIP dataset as a fallback candidate — either names an actual redistribution-safe source, not a
   guess.
2. **Placement, specified.** The dataset is **never sent to the client**. Lookup happens through a
   server-side route (a Server Action, matching this codebase's existing pattern), given one ZIP and
   returning only `{ city, state } | null` — never the full ~40k-row table. This follows `CLAUDE.md`'s
   own "fetch the narrowest shape that works" convention directly.
3. **Not-found fallback, specified.** If a typed ZIP isn't in the dataset (new or rare ZIP), City and
   State **revert to plain editable `TextInput`/`Selector` fields** (today's behavior) rather than
   blocking submission — the applicant can still finish the form by hand. This is the only option
   consistent with "non-technical applicant, unaided": a hard block on an unrecognized ZIP would strand
   exactly the applicant this whole round is trying to help.
4. **Refresh cadence and owner, resolved (2026-11-29, consulted with the review session).** Not a
   human-owned calendar obligation — those rot silently on a one-builder team. Instead: a **code-level
   self-check**, same shape as the existing `predev` migration-drift check (`CLAUDE.local.md` #8). The
   ZIP-dataset module carries a `generatedAt` constant (the date the source data was pulled); `predev`
   (same place `prisma migrate status` already runs) compares it to today and prints a non-blocking
   warning once it's past ~100 days (quarterly + slack). Whoever is in the codebase next after it goes
   stale sees the warning and refreshes it — no ticket, no reminder to forget. One line recorded in
   `docs/build/DEFECTS_AND_HARDENING.md` as the paper trail, pointing at the check. A recurring Plane
   ticket was considered and rejected — Plane is documented elsewhere in this repo as inconsistently
   connected, the wrong foundation for a quarterly obligation.

## 5. Step 1 background — "more clear and industrial pattern"

Current (`SignupAstryx.tsx:23-31`): a licensed photo (`warehouse-floor-bg.jpg`, concrete floor,
Unsplash-credited) under a `rgba(15,17,21,0.55)` dark overlay. The user's screenshot shows the
result: dim, slightly cluttered (visible roof beams, floor markings) rather than a clean industrial
pattern.

| Option | Shape | Pro | Con | Score |
| --- | --- | --- | --- | --- |
| A — Lighter overlay on the same photo (e.g. 0.3-0.35 instead of 0.55) | One-line change | Trivial, keeps the real jobsite photo (consistent with `CLAUDE.local.md`'s own "use real imagery, not flat boxes" lesson) | May still read as "busy" if the clutter the user is reacting to is the photo's content, not just its darkness — untested which one is the actual complaint | 6/10 |
| B — Swap to a different, deliberately pattern-like industrial photo (e.g. tile/flooring texture, less architectural clutter) — same treatment as Step 2 (`tile-installation.jpg`) already uses | Likely closer to "clear and industrial pattern" if the issue is the specific photo's busyness, not just overlay darkness | Needs a specific replacement image sourced/licensed the same way the current one was | 7/10 |
| C — Flat industrial-toned color/gradient background, no photo | Cleanest, zero clutter | Directly contradicts the standing "real imagery, not flat boxes" rule (`CLAUDE.local.md`) — this exact mistake was already caught and corrected once before | 2/10 |

**Decided by the user (2026-11-29), overriding the review's lean:** use the **same** background
(`tile-installation.jpg`, same as Step 2) for Step 1 too, rather than sourcing a different/
complementary photo. This accepts the tradeoff the review flagged — both steps will look visually
identical, so "Step X of 2" text becomes the only progress cue — as a known, deliberate choice, not
an oversight. Implementation: change `SignupAstryx.tsx:28`'s `backgroundImage` url from
`/images/auth/warehouse-floor-bg.jpg` to `/images/learner/tile-installation.jpg` (same path Step 2
already uses), and match the overlay opacity Step 2 uses (`0.6`) for visual consistency rather than
Step 1's current `0.55`.

## 6. City-as-dependent-dropdown-on-State — new scope, 2026-11-29, revised after review round 1

**Source:** user feedback, verbatim: *"if I add Texas state, in the same way I need city dropdown
for Texas making it dynamic."* Given after item 4 (ZIP→City/State autofill with editable fallback)
was already built and verified. This was never covered by item 4's own approval — that item's scope
was specifically ZIP-driven autofill, not a State→City direction, and its own write-up only noted
"a filtered list may not be the improvement it first appears for large cities" as a reason *not* to
build a city-from-state dropdown, not a spec for one. This is genuinely new scope.

**Grounded against the real dataset**, not estimated: the already-bundled GeoNames file
(`src/lib/data/zip-lookup/us-zip-city-state.json`) was queried directly for distinct city counts per
state. 52 states/territories, **29,542 total distinct (state, city) pairs**. The ten largest:
PA 1,786, NY 1,610, **TX 1,469**, IL 1,286, CA 1,239, OH 1,063, MO 938, IA 934, MI 881, VA 837. The
original plan's "Texas has hundreds of incorporated cities" undersold it — the ZIP dataset's distinct
city count for TX is actually ~1,469 (GeoNames includes unincorporated places/CDPs the ZIP system
delivers to, not just incorporated cities, so this is larger than a strict "incorporated cities"
count, but it's the real list this feature would have to present). A plain `<select>` of 1,469 items
is not usable without search — confirms the original plan's instinct, now with a real number instead
of a guess.

**What already exists that this can reuse:** `STATE_OPTIONS`'s own State field already uses
`Selector` with `hasSearch` — the codebase already has a typeahead-searchable dropdown pattern in
production on this exact form, one field over. Checked `@astryxdesign/core`'s `Typeahead` component
(`node_modules/@astryxdesign/core/src/Typeahead/Typeahead.tsx`) directly: it takes a "search source"
abstraction (its own doc anatomy explicitly lists an async "Loading status... shown while an
asynchronous source is pending"), a `debounceMs` prop (settable to `0` for a synchronous/local
source, left at its default for a remote one), and a `minQueryLength` before it queries at all — i.e.
it already supports exactly the two shapes below as first-class, not something to bolt on.

| Option | Shape | Pro | Con | Score |
| --- | --- | --- | --- | --- |
| A — Per-state city list, fetched whole on State selection, local search | A new Server Action (`lookupCitiesForState(state)`, same pattern as `lookupZipCityState`) returns the full sorted city array for the selected state once; a `Selector`/`Typeahead` with `hasSearch`/`debounceMs={0}` filters it client-side as the applicant types | One request per State selection, not per keystroke; works offline once fetched; reuses the exact `hasSearch` pattern already live on the State field itself — least new interaction surface | Worst case (TX) ships ~1,469 short strings over the wire in one response — real but small (a full all-states index is 332KB measured directly; one state's slice is well under that, TX alone is a small fraction) and still never the whole 41k-ZIP table, consistent with `CLAUDE.md`'s "fetch the narrowest shape that works" | 8/10 |
| B — Server-filtered-as-you-type, debounced | `lookupCitiesForState(state, query)` Server Action returns only the top ~20 matches for the current prefix; `Typeahead` wired to call it on each keystroke past `minQueryLength`, using its native `debounceMs` | Smallest possible payload per keystroke, scales to any state size with no per-state size difference | A new interaction shape on this form (every other field here is local-only); adds latency-dependent typing feel and a loading-spinner state to design for; more server round-trips over the life of filling one field than Option A's one | 6/10 |
| C — Leave City as free-text, State-filtered only for *validation* (flag a mismatch, don't constrain entry) | No dropdown; City stays `TextInput`, cross-checked against the per-state list after the fact | Zero new dropdown UX risk | Does not answer what the user actually asked for — they explicitly asked for a dropdown ("I need city dropdown"), not a validator | 2/10 |

**My lean: Option A.** One request per State pick (not per keystroke) matches the ZIP lookup's own
shape (item 4: one request per ZIP, not per digit), keeps every searchable field on this form on the
same local-`hasSearch` interaction, and the actual payload size for any single state — even TX — is
small; the 332KB figure above is the sum across all 52, never sent in one response. Needs
`/plan-eng-review` to confirm that lean (bundle/response-size tradeoff is exactly its lane) before
treating it as decided, same as item 4 originally required.

**Open questions this needs resolved before implementation, not during it** (flagging now so review
can weigh in on all of them at once, not by surprise on a later round):

1. **Does this replace or sit beside the ZIP-first flow?** Today ZIP drives City+State together and
   locks both (`cityStateLocked`) until "Edit" is clicked. The user's ask names State→City, not
   ZIP→City/State — the two are not obviously compatible as a single always-on dropdown. Proposed
   default, open to review: **State→City-dropdown applies only once the applicant is off the ZIP
   autofill path** — i.e. ZIP not yet resolved, ZIP lookup returned not-found, or the applicant
   clicked "Edit" to override. On that path, City's field type switches from today's plain
   `TextInput` to the new state-scoped dropdown once a State is picked; State itself still requires
   picking first for the City dropdown to have anything to filter by. This changes nothing about the
   already-approved, already-live ZIP-first happy path.
2. **Does picking a City from the dropdown back-fill ZIP?** No — proposed: leave it empty/required as
   today. A city-to-ZIP mapping is one-to-many (the same "one city maps to many ZIPs" fact item 4's
   original write-up already flagged), so there's no single correct ZIP to fill in from a City pick
   alone; the applicant still types their own ZIP. Needs explicit review sign-off since this is a
   real UX asymmetry (ZIP→City/State is 1:1 enough to autofill; City/State→ZIP is not).
3. **Field order on the no-ZIP-yet path.** If City becomes State-dependent, State visually/logically
   needs to be chosen before City can offer anything — but the current grid is ZIP / City / State
   left-to-right, City before State. Either reorder to ZIP / State / City on this path, or keep the
   visual order and just leave the City dropdown disabled-with-placeholder ("Select a state first")
   until State has a value, matching the `cityStateLocked`/`isDisabled` pattern this form already
   uses elsewhere. Leaning toward the disabled-placeholder approach — it keeps the grid order stable
   between the ZIP-resolved and ZIP-not-resolved paths, one less thing to visually reconcile.

**Review round 1 (`nfcap-lms-7e`, 2026-11-29): eng 7.5/10, design 9/10 on the field-order question —
Option A and all three open-question leans confirmed correct, not revisited below. Six real gaps,
now specified:**

1. **State changes after a City was already picked under the old State — reset City.** Changing
   State clears `city` back to `''` (same `setCityStateOverride(false)`-on-ZIP-change pattern this
   form already uses at `SignupWioaAstryx.tsx:392-395`, applied to the new State `onChange` instead).
   Prevents shipping a submitted (State=CA, City=Austin) mismatch.
2. **Race condition on the city-list fetch — same guard item 4 already uses.** `lookupCitiesForState`
   gets the identical `cancelled` flag pattern already in this file for the ZIP lookup
   (`SignupWioaAstryx.tsx:245-261`): a `useEffect` keyed on `state`, cleanup sets `cancelled = true`,
   every `.then()` checks it before calling `setState`. Not a new pattern — the existing one, reused.
3. **`lookupCitiesForState` failure path — same principle as item 4's ZIP not-found.** On a thrown/
   rejected Server Action call, City falls back to a plain editable `TextInput` (today's shape),
   exactly like ZIP-not-found already does for City+State — never a hang or a silently empty
   dropdown. One shared boolean (e.g. `cityListUnavailable`) drives both the error path and the
   "city isn't listed" escape hatch in point 5 below, since they resolve to the same fallback UI.
4. **and 6 (merged — related, resolved together).** `minQueryLength` stays unset/`0` so the local
   array is never gated behind a minimum keystroke count the way a *remote* search source would be
   (item 4's dataset is already fetched locally per state — there's nothing to wait on) — **but** the
   dropdown's empty-query state does not render the raw unfiltered list (a problem specifically for
   PA's 1,786 and TX's 1,469). Typeahead's own `menu.render`/empty-state slot (confirmed present in
   its anatomy) renders a prompt instead — `` `Type to search ${count} cities in ${stateName}` `` —
   until the applicant types at least one character, at which point normal local filtering takes
   over immediately on that first keystroke, no further minimum. Reconciles "don't gate the first
   keystroke" with "don't dump 1,786 rows on focus" without contradicting either.
5. **Escape hatch for a city not in the bundled list.** The one gap review called "the one that
   actually matters most" — GeoNames won't have every new incorporation/CDP-naming edge case, and a
   closed list can strand a legitimate applicant, the exact failure item 4's "never block submission"
   principle already exists to prevent. Spec: the dropdown's result list always carries one more row
   at the bottom, "My city isn't listed," visually separated (matching `Typeahead`'s documented
   "Result group heading" capability) from the real matches; picking it drops City into the same
   plain-`TextInput` fallback as points 3 and the not-found path, so the applicant can just type it.

**Review round 2 (`nfcap-lms-7e`, 2026-11-29): eng 9.5/10, design 9.5/10 — clears the >9 bar.**
Verified the two new claims against source directly (`BaseTypeahead.tsx:132-142` for the `menu.render`
slot, `Typeahead.doc.mjs`/`BaseTypeahead.doc.mjs` for "Result group heading"), not taken on faith.
One implementation nuance to watch, not a plan blocker: `hasEntriesOnFocus` defaults to `false` on
this component — confirm during build that focusing the field actually opens the menu to show the
`menu.render` prompt text; may need `hasEntriesOnFocus` set alongside `minQueryLength={0}` if it
doesn't by default. Approved for build readiness; **still not building until the user explicitly
says go**, same as every prior item.

**Superseded 2026-11-29, after build** — City was built and live-verified as a `Typeahead` exactly
as reviewed above, then changed again the same day per direct user feedback: "no dont let user type
to search just normal dropdown like how we have in the state." City is now a plain `Selector`
(`hasSearch`, same component/config as the State field right next to it), opening to the full
alphabetical city list immediately rather than requiring a keystroke first (`Typeahead`'s
`bootstrap: () => []` forced that). "My city isn't listed" is now just the list's last plain option,
not a visually separated group — matching State's own "no special grouping" shape. The
`citySearchSource`/`createStaticSource`/`SearchableItem` machinery and the `Typeahead` import are
removed entirely, not left dead. Confirmed live via `agent-browser`: Colorado → City opens to a
400-item list (399 cities + "My city isn't listed") with no typing required; selecting "Denver"
still correctly cascades into item 8's ZIP dropdown. Typecheck/lint clean.

**Breadcrumb from `nfcap-lms-7e` (2026-11-29), not a problem today:** `Selector` has no
virtualization/windowing, so PA's worst case renders all 1,786 cities + "not listed" (1,787 DOM
nodes) on open, not just the handful a `Typeahead` would have shown. CO's 399 opened fine. If a
sluggish-open complaint ever surfaces specifically on a large state, this is the first thing to
check.

## 7. Address section reads as confusing for a non-technical applicant — new scope, 2026-11-29

**Source:** user feedback on a live screenshot of the built Address section (Step 2), verbatim
framing: "if I were a learner from a non-technical perspective I am still confused to fill up the
form... the address section is still more confusing... the dropdown seems confusing... the order is
still confusing." Grounded directly against the running form and source, not just the screenshot.

**Four separate findings, not one bug:**

1. **State defaults to "California" with nothing typed yet — a real bug, not a design choice.**
   `SignupWioaAstryx.tsx:242`: `const [state2, setState2] = useState('CA');` — hardcoded, not derived
   from anything (no geolocation, no prior step). A Texas applicant sees "California" sitting in the
   State field before touching the form, with no visual cue it's an arbitrary placeholder rather than
   a real default.
2. **Bug #1 causes a second, bigger problem: the fallback path is what every applicant sees first.**
   The actual designed happy path (item 4, already built) is ZIP → City/State auto-fill and lock. But
   City's branch logic (`SignupWioaAstryx.tsx:477`) only shows the simple disabled "Select a state
   first" placeholder when `state2` is empty — because `state2` is never empty, that branch is dead
   code in practice, and every applicant lands straight on the complex manual city-search Typeahead
   (item 6, "Search 1,239 cities in CA") before ever entering a ZIP. The harder path is now the
   default experience, not the edge case it was designed to be.
3. **Field order (Street → ZIP → City → State) breaks the order every US form trains people to
   expect (Street → City → State → ZIP).** Deliberate in the code — ZIP drives the other two — but
   nothing on screen explains why ZIP jumped ahead of City/State, so it just reads as "wrong."
4. **"ZIP code" label wraps into three stacked lines** (`ZIP` / `code` / `Required`) in the live
   screenshot. `threeColGridStyle` (`SignupWioaAstryx.tsx:163-167`) gives ZIP the narrowest column
   (`0.8fr` vs `1.3fr`/`1.3fr`) of the three — too narrow for its own two-word label at this font
   size, a layout bug independent of the other three findings.

| # | Fix | Shape | Risk | Score |
| --- | --- | --- | --- | --- |
| 1 | `state2` default | Change `useState('CA')` → `useState('')`, matching `city`'s own already-empty default. Existing `!state2` branch (disabled "Select a state first" City placeholder, already built and correct) now actually fires on load. Also makes `Selector`'s own placeholder ("Select one" per its other instances, or a State-specific one) show instead of a real state. | One-line change; the branch it unblocks is already built, reviewed, and live — not new UI | 9/10, clear bug fix |
| 4 | ZIP column width | Widen `threeColGridStyle` from `0.8fr 1.3fr 1.3fr` to something ZIP's label fits at, e.g. `1fr 1.2fr 1.2fr`, or shorten the label text (`"ZIP"` alone, since the column header context + required dot already carries "code" is implied) | CSS-only, no logic change | 9/10, clear bug fix |

**Items 1 and 4 are straightforward bug fixes** — low risk, no open design question, ready to build
once reviewed. **Items 2 and 3 are the same underlying UX question and need a real decision:**

| Option | Shape | Pro | Con | Score |
| --- | --- | --- | --- | --- |
| A — Fix the `state2` bug only (item 1); leave field order and explain nothing | ZIP → City → State order stays; once State starts empty, the simple "Select a state first" placeholder is at least what a fresh applicant sees before City turns into a search box | Smallest change; the ZIP-first happy path (type ZIP, City+State auto-fill and lock) now actually triggers correctly for most applicants, who likely never see the City/State fields open up at all | The order still looks backwards to anyone who falls off the ZIP happy path (unrecognized ZIP, or they clear it) — no microcopy explains why ZIP comes before City | 7/10 |
| B — A, plus one line of guidance above the row | Same as A, plus small supporting text under the "2 Address" heading: e.g. "Enter your ZIP code first — we'll fill in your city and state for you." | Directly answers "why is the order like this" without restructuring anything already built and verified (item 4) | One more line of copy to fit into an already-dense form | 8/10 |
| C — Reorder fields to the conventional Street/City/State/ZIP, keep ZIP's autofill behavior wired regardless of position | Matches the order every applicant already expects from every other form they've filled out | Visually familiar | ZIP typed *last* triggering City/State to retroactively populate *above* it reads as stranger than ZIP-first does today — autofill reaching backward up the form is a novel interaction with no precedent on this form; also re-opens item 4's already-reviewed, already-shipped layout, which the project's "don't reopen closed decisions" convention argues against doing lightly | 4/10 |

**My lean: Option B.** It fixes the actual bug (item 1) that's silently defeating the already-approved
ZIP-first design, and the one line of copy answers "why is ZIP first" directly instead of either
re-litigating item 4 (Option C) or leaving the question unanswered (Option A). Needs
`/plan-design-review` for the copy/placement and `/plan-eng-review` to confirm items 1 and 4 don't
interact badly with item 6's state-change-resets-city logic (building on empty `state2` instead of
`'CA'` as the "from" value) — low risk, but item 6 was built assuming a State is already present on
load, so this should be checked, not assumed.

**Review round 1 (`nfcap-lms-7e`, 2026-11-29): item 1 9.5/10 (no notes), item 4 9/10 (approach right,
specific column-width values unmeasured — confirm via `agent-browser` against the real rendered
font/weight before calling it done, don't just ship the proposed numbers untested), items 2+3's
Option B lean confirmed correct at 8.5/10 eng, 8.5/10 design, two gaps before it clears >9. Both
verified directly against source (`SignupWioaAstryx.tsx:242-301`, `475-536`), not taken on faith —
confirmed no conflict with item 6: the city-list fetch effect already guards on `!state2`
(line 286), and the reset-on-State-change logic lives in the `Selector`'s own `onChange` (line
522-529), not anything keyed to the initial value, so `useState('CA')` → `useState('')` is safe as
proposed.**

**Two gaps, now specified:**

1. **Guidance-line visibility must key off `zipResolved`, not show unconditionally.** Once ZIP
   resolves, the form already shows "City and State filled in from your ZIP code."
   (`SignupWioaAstryx.tsx:532-536`, inside `{zipResolved && (...)}`). If the new "Enter your ZIP code
   first..." line stayed visible at the same time, the applicant would see two overlapping
   explanations right after succeeding. Spec: new guidance line renders only while `!zipResolved`;
   once ZIP resolves, it's replaced by the existing confirmation message — never both on screen at
   once.
2. **Reuse the existing supporting-text style, don't invent a new one.** The form already has a
   convention for exactly this kind of secondary explanatory line —
   `<Text type="supporting" color="secondary" size="sm">` (same component/props as the
   `zipResolved` confirmation message two lines below it). The new guidance line uses the identical
   `type`/`color`/`size`, not a separate visual treatment.

## 8. Flip Address causality to State → City → ZIP, replacing ZIP-first entirely — new scope, 2026-11-29

**Source:** user decision, relayed via `nfcap-lms-7e` after two clarifying questions confirmed
directly: (1) when a City has multiple ZIPs, ZIP becomes a dropdown pre-filtered to that city's known
ZIPs, not free-text-validated-against-city; (2) this **replaces** item 4's ZIP-first autofill, it does
not sit beside it as an alternate path.

**This explicitly removes a built, reviewed, live-verified feature.** Item 4 (ZIP → City/State
autofill-and-lock, reviewed 9/10, shipped and manually verified 2026-11-29) goes away under this
design — stated here plainly so it reads as a deliberate reversal, not a silent regression discovered
later. Item 6 (State → City dropdown) is reused as-is; this item only adds the next link, City → ZIP.

**Grounded against the actual data layer, not assumed:**

1. **Can `lookupZipsForCity` reuse today's dataset, or does this need a new index?** Checked
   `src/lib/actions/zip-lookup.ts` directly. `ZIP_LOOKUP` is a flat `zip -> [city, state]` map; item
   6's `getStateCityIndex()` already builds a lazy, memoized `state -> city[]` index from that same
   table on first call. A `getCityZipIndex()` following the identical pattern (`(state, city) ->
   zip[]`, built once from the same already-loaded `ZIP_LOOKUP`) is a direct reuse of the existing
   shape — no new committed dataset, no second file to keep in sync. Same `CLAUDE.md` "fetch the
   narrowest shape that works" convention item 6 already follows: `lookupZipsForCity(state, city)`
   returns one city's ZIP array, never the full table.
2. **Auto-select vs. always-show-a-dropdown, answered with real numbers, not a guess.** Computed
   directly against the bundled GeoNames dataset: of 29,542 distinct (state, city) pairs, **27,359
   (92.6%) have exactly one ZIP**; only 2,183 (7.4%) have more than one. The worst case is DC
   ("Washington", 271 ZIPs — a real outlier, not representative). **Recommendation: auto-select the
   single ZIP silently (populate the field, still editable, not locked the way item 4's autofill was)
   when a city has exactly one; show the dropdown only when it has more than one.** This makes the
   dropdown interaction something ~7% of applicants see, not the default experience for everyone —
   the inverse of item 7's finding #2 about item 6's search box showing by default. Needs
   `/plan-design-review` sign-off: does the field silently populating (not locked/disabled) read as
   confusing on its own, the same class of question item 4's lock-vs-edit decision already answered
   once for ZIP→City/State?
3. **Not-found-equivalent fallback, specified.** Every city in the reverse index came from the same
   `ZIP_LOOKUP` table it's built from, so a city the index actually returns always has at least one
   ZIP — there's no "city with zero ZIPs" case from the *known* dataset. The real gap is the "My city
   isn't listed" escape hatch (item 6, point 5): once an applicant drops into free-text City, there's
   nothing to look up by, so ZIP **reverts to free-text entry, unvalidated**, same as today — the
   same "never block submission" principle item 4 already established, applied to the new direction.
4. **Field order, stated plainly so it isn't assumed to carry over.** **Street → State → City → ZIP**
   — the fourth reordering this grid has been through across items 4/6/7/8. State must be picked
   before City can offer anything (item 6, unchanged); City must be picked before ZIP can
   auto-populate or offer a list (this item). ZIP moves from first to last.

**Direct consequence for item 7, flagged for the user, not buried in review notes:** item 7's items
2–3 (Option B: keep ZIP-first, add a guidance line explaining why ZIP comes before City/State) are
written for a field order this item eliminates entirely. If item 7 ships first and item 8 ships
right after, the guidance line briefly exists only to be deleted. **Item 7's items 1 and 4 (the
`state2` default bug and the ZIP-label-wrap layout bug) stay valid regardless of which flow wins** —
item 1 because `state2` starting empty is correct under either flow, item 4 because *some* field in
that row will need a readable label under either order. Only item 7's 2–3 (the guidance-copy
decision) is superseded by this item. Recommend building 1 and 4 now, holding 2–3, and treating item
8 as the thing that actually resolves item 7's original "order is confusing" complaint — not an
either/or the user needs to pick between, a sequencing question for the user to confirm before
either lands.

| Option | Shape | Pro | Con | Score |
| --- | --- | --- | --- | --- |
| A — Auto-select single-ZIP cities, dropdown only for multi-ZIP (recommendation above) | ZIP field populates automatically and stays editable the moment City resolves to one ZIP; becomes a `Selector`/`Typeahead` dropdown of that city's ZIPs when there's more than one | Matches the 92.6% single-ZIP reality — nearly every applicant never sees a ZIP decision at all; reuses `hasSearch`/`Typeahead` patterns already live on State and City | Two different ZIP field *shapes* depending on the city picked (plain populated text vs. dropdown) — more states to design/test than item 4's single always-locked shape | 8/10 |
| B — Always show a ZIP dropdown, even for single-ZIP cities (a one-item list) | One consistent field shape regardless of city | Simpler to implement/test — no branching on list length | Forces an extra click to confirm a ZIP there was never a real choice about, for 92.6% of applicants — actively worse than today's ZIP-first autofill for the common case | 3/10 |
| C — ZIP stays free-text always, City→ZIP is validation-only (flag mismatch, don't constrain) | No new dropdown shape | Zero new interaction risk | Doesn't deliver what the user actually asked for (a City→ZIP dropdown), same reasoning item 6's own Option C was rejected for | 2/10 |

**My lean: Option A**, per the reasoning above. Needs `/plan-eng-review` (the `getCityZipIndex`
reuse-of-existing-pattern claim, and whether auto-populate-but-editable vs. item 4's lock-on-resolve
is the right shape for the single-ZIP case) and `/plan-design-review` (the two-shapes-of-one-field
question, and the item 7 sequencing recommendation above). **Not building until the user explicitly
says go — and specifically, not building item 7's items 2–3 until the user confirms the sequencing
call above, since building them now would be work this item makes obsolete almost immediately.**

**Review round 1 (`nfcap-lms-7e`, 2026-11-29): grounding independently re-verified** — read
`zip-lookup.ts` directly, recomputed the single/multi-ZIP split against the real dataset
independently and got identical numbers (27,359/92.6% single, 2,183/7.4% multi, DC "Washington" at
271 max). **Item 7 sequencing call: signed off** — hold items 2–3, build 1 and 4 now, no objection to
the reasoning. **Eng 8.5/10, design 8.5/10 — three gaps before it clears >9:**

1. **Race guard on the new City→ZIP lookup effect, now stated explicitly.** The effect that fires
   `lookupZipsForCity` on City change gets the identical `cancelled`-flag pattern already used twice
   on this form — item 4's ZIP lookup and item 6's city-list fetch (`SignupWioaAstryx.tsx:285-301`).
   Not a new pattern, the same one, applied a third time.
2. **"My city isn't listed" must clear any auto-filled ZIP, specified.** Picking "not listed" already
   resets `city` to `''` and sets `cityNotListedChosen` (item 6, `SignupWioaAstryx.tsx:503-505`). This
   item adds: the same handler also clears `zip` back to `''` — an auto-filled ZIP from the
   single-ZIP case must not sit stale next to a City the applicant then free-texted something
   different into.
3. **Confirmation copy for the silent auto-fill case, specified.** The single-ZIP auto-populate has
   no explanatory affordance anywhere else in the plan — every other auto-fill on this form has one
   (item 4's "City and State filled in from your ZIP code.", item 6's dropdown is an explicit pick,
   not silent). Spec: when ZIP auto-populates from a single-ZIP City, show
   `<Text type="supporting" color="secondary" size="sm">ZIP filled in from your city.</Text>` directly
   below the row — same reused convention item 7 already pinned down, not a new style.

**Review round 2 (`nfcap-lms-7e`, 2026-11-29): eng 9.5/10, design 9.5/10 — clears the >9 bar.** All
three gaps closed exactly as specified; no open correctness or copy gaps left.

**Built and live-verified 2026-11-29** (user confirmed go-ahead directly, having independently
spotted the same gap item 8 was written to close). `getCityZipIndex`/`lookupZipsForCity` added to
`zip-lookup.ts` (`lookupZipCityState`, item 4's now-dead export, removed — nothing else called it);
`SignupWioaAstryx.tsx`'s Address row reordered to State/City/ZIP, the old ZIP-first `cityStateLocked`/
`cityStateOverride`/`zipResolved` machinery removed entirely, and ZIP now cascades off City exactly
as specified (auto-fill-and-editable for a single-ZIP city, a searchable `Selector` dropdown for a
multi-ZIP one, free-text fallback shared with City's own "not listed"/list-unavailable paths).
Confirmed live via `agent-browser`: Washington, DC → "Washington" produces a 271-entry searchable ZIP
dropdown; Wyoming → "Sundance" auto-fills `82729` with the confirmation line; changing State resets
City and ZIP together; clearing City resets ZIP back to its disabled placeholder; "My city isn't
listed" drops both City and ZIP into empty, enabled free-text fields. Typecheck and lint clean.

**Item 7's items 2–3 are now moot, not just held** — item 8 removed the ZIP-first order those items
were written to explain, so there is no ZIP-first guidance copy left to build. Marked closed, not
carried forward.

---

## 9. `DEMO-7` — currency formatting on WIOA funding-amount inputs — moved out

**Moved 2026-11-29** to its own doc,
`docs/plans/wioa-funding-amount-currency-format-kickoff.md` — this item's actual scope
(`WioaCaseDetailView.tsx`, a coordinator page) was outside this doc's own stated `Scope` line
(`SignupAstryx.tsx`/`SignupWioaAstryx.tsx`), a gap `nfcap-lms-7e`'s review of the first draft
correctly flagged. That first draft also proposed reusing `@astryxdesign/core`'s `InputGroup`,
which doesn't apply to this page (`WioaCaseDetailView.tsx` has zero Astryx imports) — see the new
doc for the corrected approach and current review status.

## Out of scope this round

- Mobile phone formatting on `AccountSettingsForm.tsx` (post-signup edit) — flagged above, separate
  ticket.

## Next step

Items 1–5 are built and verified — no further review needed on those. **Item 6 is built and
live-verified** 2026-11-29 (search dropdown, selection, "not listed" fallback, state-change-resets-
city all confirmed working via `agent-browser`); the placeholder-overflow bug found during that
verification is fixed (shortened to the 2-letter state code so it fits the field width).

**Item 7's items 1 and 4 are built and live-verified** 2026-11-29 (user approved the split: build 1/4
now, hold 2-3 — see below): `state2` now defaults to `''` (`SignupWioaAstryx.tsx:246`) and
`threeColGridStyle`'s ZIP column widened from `0.8fr` to `1fr` (now `1fr 1.2fr 1.2fr`). Confirmed via
`agent-browser`: State shows "Select one," City shows the disabled "Select a state first" placeholder
on load (the ZIP-first happy path is now what a fresh applicant actually sees, not the item 6
city-search fallback), and "ZIP code · Required" renders on one line.

**Item 7's items 2-3 are held, not built** — superseded by item 8's full ZIP-first removal (user
confirmed via the sequencing call both sessions signed off on). If item 8 doesn't ship, revisit 2-3
on their own merits; if it does, this guidance copy becomes moot and should be dropped from scope
rather than built and then immediately deleted.
