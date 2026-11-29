# DEMO-6 + signup-form polish — Round 2

**Status:** Items 1, 3, 4 (ZIP→city/state autofill), 5 built and live-verified 2026-11-29. Item 2
(mobile phone format) built and live-verified 2026-11-29: fixed the reported rendering defect (the
"+1" box read as a separate floating pill) by switching from a hand-rolled flex div to
`@astryxdesign/core`'s own `InputGroup`/`InputGroupText` — the component the design system actually
built for a prefix-addon case like this (its own doc example is literally an `https://` prefix on a
URL field); confirmed live via `agent-browser` in both empty and filled/focused states — one
continuous bordered control, focus ring wraps the whole group.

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

---

## Out of scope this round

- Mobile phone formatting on `AccountSettingsForm.tsx` (post-signup edit) — flagged above, separate
  ticket.
- `DEMO-7` (currency formatting) — untouched, still needs the specific demo screenshot.

## Next step

Items 1–5 are built and verified — no further review needed on those. **Item 6 is built and
live-verified** 2026-11-29 (search dropdown, selection, "not listed" fallback, state-change-resets-
city all confirmed working via `agent-browser`); the placeholder-overflow bug found during that
verification is fixed (shortened to the 2-letter state code so it fits the field width).

**Item 7 is new, not yet reviewed — do not build.** Send to `nfcap-lms-7e` for `/plan-eng-review`
(does fixing `state2`'s default interact with item 6's state-change-reset logic) and
`/plan-design-review` (Option B's copy/placement, and whether items 1/4's fixes are sufficient on
their own). Bar is >9 before build, same as every prior round. **Not building until the user
explicitly says go, regardless of score.**
