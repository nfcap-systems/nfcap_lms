# DEMO-5 — Signup form: free text → known-set dropdowns

**Status:** `/plan-design-review` round 2 scored 9.5/10 — approved. Built in
`src/app/signup/wioa/SignupWioaAstryx.tsx`. Not yet manually verified in the browser or committed.

**Source:** `docs/plans/demo-feedback-2026-11-27.md` (`DEMO-5`). Standing acceptance bar: can a
non-technical apprenticeship applicant complete this screen unaided.

**Scope:** `src/app/signup/wioa/SignupWioaAstryx.tsx` (Step 2 of signup), fields: Preferred
language, State, Training/apprenticeship interest. (Mobile phone, City, ZIP are `DEMO-6`. Street
address stays free text — not a bounded set. Employment status / Unemployment insurance status are
already dropdowns, out of scope.)

---

## ⚠️ Open question flagged for review, not resolved here — Training/apprenticeship interest

`PRODUCT_CONTEXT.md:171-177` confirms NFCAP is **linear, single-pathway only** today — no
branching, no multiple programs. That makes "convert to a known set" ambiguous for this one field,
so three candidate shapes are rated below instead of picking one unilaterally. **This section is
the thing `/plan-design-review` should weigh in on before build — treat the recommendation below as
provisional, not settled.**

| Option | Shape | Pro | Con | Score (informal) |
| --- | --- | --- | --- | --- |
| A — Fixed single-value confirmation | Read-only / preselected "Flooring & Tile Apprenticeship", not an editable input | Matches reality exactly (one program exists); zero ambiguity for the applicant; satisfies "known set" literally (a set of size one) | Removes a field the applicant currently fills in — if a second pathway ships later, this needs to become a real Selector anyway, so it's throwaway-shaped work either way | 8/10 |
| B — Selector of named courses within the one pathway | Dropdown of the pathway's actual courses (from `AdminCourse`), applicant picks which course interests them first | Gives the applicant something real to choose; previews the course catalog before they've even signed up | Invents course-selection semantics signup doesn't otherwise have (enrollment happens post-signup via `/explore` or admin assignment); the chosen course isn't wired to anything downstream (no `Enrollment` or `WioaCourseCase` created at signup time) — a selection that goes nowhere may be worse than today's free text | 4/10 |
| C — Leave as free text, defer | No change to this field | Zero risk, zero scope creep until multi-pathway is a real product decision | Doesn't satisfy `DEMO-5` for this field; the client's screenshot named this exact field as an example of the problem | 3/10 |

**Recommendation: Option A.** It's the only one that satisfies "known set" without fabricating a
selection flow that doesn't connect to anything real yet. If NFCAP adds a second pathway later,
this becomes Option B's Selector at that point — not wasted, just not yet earned.

**UI spec (was unspecified — a review gap):** rendered as **plain static text** — a label/value
row ("Training / apprenticeship interest: Flooring & Tile Apprenticeship"), matching the visual
weight of other `Text` elements in this `FormSection`, **not** a disabled-looking Selector or input.
A grayed-out, unclickable input reads as broken to a non-technical applicant ("why can't I type in
this box") — static text has no such affordance to misread. The existing
`trainingApprenticeshipInterest` form field stays wired via a `<input type="hidden"
name="trainingApprenticeshipInterest" value="Flooring & Tile Apprenticeship" />` alongside the other
hidden inputs already in this form (`name`/`email`/`password`/`pursuingWioa`/`dateOfBirth`), so
submission is unchanged. `trainingInterest` state and its `canSubmit` check
(`SignupWioaAstryx.tsx:151`) are removed — the value is now a constant, not user input, so there's
nothing left to validate as non-empty.

---

## State → 50-state + DC Selector

Currently `TextInput`, free text, defaults `'CA'` (`state2` in code, `SignupWioaAstryx.tsx:131`).

| Option | Shape | Pro | Con | Score |
| --- | --- | --- | --- | --- |
| A — Full 50-state + DC `Selector` | Standard US state list, **label = full state name** ("California"), **value = 2-letter code** (matches current storage) | Textbook known-set fix; no ambiguity; matches `autoComplete="address-level1"` semantics already on the field | List of 51 is long for a single-select without search | 9/10 |
| B — Searchable combobox | Same list, but typeahead-filtered | Faster for a 51-item list | Adds a new control pattern when a plain Selector likely already supports filtering | 6/10 |

**Confirmed, not contingent:** `@astryxdesign/core`'s `Selector` has a real `hasSearch` prop
(search input, typeahead filtering, `emptySearchText`) — verified directly in
`node_modules/@astryxdesign/core/src/Selector/Selector.tsx`. Option A is implementable as-is.

**Recommendation: Option A**, with `hasSearch` enabled.

**Label spec (was the gap that cost this plan its first review pass):** option labels must be the
full state name, not the 2-letter code. This form's own Preferred-language section names Spanish,
Vietnamese, Mandarin, and Haitian-Creole/Punjabi speakers as real users of this exact screen — a
bare list of codes ("CA, NY, TX…") is not self-evident to a non-native-English, non-technical
applicant the way "California" is. The Selector's own selected-value display must also render the
full name, not the stored code.

**Layout spec:** State currently sits in `threeColGridStyle` (`1.4fr 0.8fr 1fr` — City/State/ZIP),
with the 0.8fr column sized for a 2-character `TextInput`. Full state names ("North Carolina",
"Massachusetts") risk clipping at that width. Resolve before build, not after: either (a) widen the
State column (e.g. `1.2fr 1.3fr 1fr`, City/State/ZIP, since City also needs room) and verify no
overflow across all 51 labels, or (b) confirm the Selector truncates with a `title` attribute /
accessible tooltip carrying the untruncated name, and accept the truncation. Option (a) is
preferred — truncating a state name serves the layout at the applicant's expense, which the
standing principle (non-technical applicant, unaided) weighs against.

## Preferred language → curated Selector

Currently `TextInput`, free text, defaults `'English'`. No existing curated language list anywhere
in the codebase (grepped `src/` for `language`/`STATE_OPTIONS`-equivalent — none).

| Option | Shape | Pro | Con | Score |
| --- | --- | --- | --- | --- |
| A — Short curated list + "Other" free-text fallback | ~8-10 languages most relevant to NFCAP's actual applicant population (English, Spanish, + whatever the real demographic data supports) plus an "Other" option that reveals a text input | Covers the real-world long tail (this is exactly the kind of field where a closed list without an escape hatch breaks for a genuine edge case) while still being a dropdown for the common case | Needs the actual curated list decided — not a standards body list like states, this one is a judgment call about NFCAP's applicant base | 8/10 |
| B — Full ISO language list | Every language, no "Other" needed | Never wrong | Enormous list for a single-select, overkill for what's realistically a short regional list; worse for a non-technical applicant than a short list | 3/10 |

**Recommendation: Option A.**

**Curated list, grounded (was a flagged placeholder, now resolved):** `docs/wioa/
REAL_WORLD_OUTREACH_EMAILS_CONTEXT.md` places real applicants in Contra Costa County, CA. That
county's top non-English languages by census data are Spanish, Chinese (Mandarin/Cantonese),
Tagalog, Vietnamese, and Punjabi — Haitian Creole is a weak regional fit (much larger East Coast
population than East Bay). Final list: **English, Spanish, Vietnamese, Mandarin, Punjabi, Tagalog,
Other.**

(Note: `REAL_WORLD_OUTREACH_EMAILS_CONTEXT.md` is currently untracked and contains real PII per its
own header, which says to gitignore it before any commit — that hasn't happened yet. Separate from
this plan, but flagged.)

**"Other" reveal, specified (was unspecified — the other review gap):** selecting "Other" reveals
a `TextInput` inline, directly below the Selector in the same `FormSection`, not a modal — consistent
with how this form already handles everything else (no modals anywhere in Step 2). Required-ness:
`preferredLanguage` is **not** required anywhere in this form today (`SignupWioaAstryx.tsx:143-151`'s
`canSubmit` never checks it) — the "Other" text input inherits that: optional, matching the field's
existing behavior. No behavior change to `canSubmit`.

---

## Out of scope for this plan

- Mobile phone, City, ZIP — `DEMO-6`, needs the city/state→ZIP data-source decision first.
- Street address — free text is correct; not a bounded set.
- Funding currency formatting — `DEMO-7`.

## Next step

Send this file to the review session for `/plan-design-review` (judged against the standing
principle: can a non-technical applicant complete this unaided). Bar is a score above 9 before
build. The two flagged items above (training-interest shape, curated language list) are explicitly
surfaced in-document rather than blocking on a separate question-answer round-trip first.
