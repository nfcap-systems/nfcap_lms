# AI Canvas — Screen & State Plan

**Status:** Draft for approval — nothing drawn or published yet.
**Date:** 2026-12-13
**Source of truth for scope:** `docs/plans/ai-integration-plan.md` (8 features + shared layer).
**Source of truth for layout/interaction:** Trenning V2 screenshots in `.scratch/behance_images/`
(index in `docs/research/TRENNING_AI_REFERENCE.md`). Skin = NFCAP design tokens, not Trenning's.

## Rules for every board

1. **Clone the reference structure 1:1** — same layout, same control order, same states — then swap in
   NFCAP tokens (colour, radius, type, shadow) and NFCAP content (flooring, not UI/UX).
2. **Only deviate where the AI plan forbids the reference** (listed per board as "Deviation").
3. Every board carries its **state strip**: all states side by side, each labelled with a state id
   (`AI01-S05`). Nothing is described in prose that isn't drawn.
4. Existing shell is reused as-is (learner header, admin shell, `CurriculumBuilderView`, `QuizBankView`,
   `CriterionReviewView`, `AnnouncementsView`, `/admin/analytics`). AI is added *into* these, never a new app.
5. Phone variant only where the host screen already has one (learner screens). Admin screens are desktop-only.

## Fidelity bar (added 2026-12-13, user requirement)

Boards must look **production-level and identical to the Behance reference** in everything except
colour/type tokens. Concretely:

- **Same geometry as the reference:** panel widths, row heights, paddings, radii, shadow depth, icon
  sizes, chip/pill sizes and the density of each screen are measured off the reference image (zoomed
  crops of the specific panel) and reproduced — not eyeballed, not "inspired by".
- **Same polish:** real browser-frame mockups, real content (flooring lessons, real course photos from
  the canvas assets, real learner names from seed data), real scrollbars, truncation, hover/focus
  states drawn — no grey boxes, no lorem ipsum, no flat placeholder blocks.
- **Only the skin changes:** colours, font family, and corner/shadow tokens come from NFCAP's tokens.
  Where a Trenning colour is semantic (e.g. its purple = AI), NFCAP's AI accent takes that exact role.
- **Real NFCAP shell around it:** the AI surface sits inside the actual NFCAP learner/admin header,
  sidebar and page chrome from the existing boards, so it reads as a shipped feature, not a concept.
- **Per-board check before publishing:** reference crop and our board side by side at the same scale;
  any visible difference in spacing, hierarchy or state coverage is fixed, not noted.

## Tokens — to confirm before drawing

Reference uses a purple-indigo AI accent + soft gradient panels + sparkle icon. NFCAP's live tokens
come from the canvas's `nfcap.css` (I have not re-read it this session; the older
`NFCAP_DESIGN_TOKENS.md` is marked stale). Step 0 is to read `nfcap.css` and propose, **not invent**:
- an **AI accent** (one tint + one ink, used only on AI surfaces: sparkle icon, Ask AI button, draft highlight)
- a **draft-state** treatment (the "not yet accepted" highlight/border used in Features 2, 3, 6)
- reuse of existing status tokens for advisory flags (Feature 5) — flags must NOT look like Met/Not Met

## Cross-cutting states (appear on every AI board — drawn once as a "kit" board `AI00`, then referenced)

| id | State | Where it applies |
|---|---|---|
| X01 | Entry point idle (sparkle button / "Draft with AI") | all |
| X02 | Entry point hover/focus (dual-tone focus ring) | all |
| X03 | Loading / generating with **Stop** | 1,2,3,4,5,6,7,8 |
| X04 | Streaming partial output (text appearing) | 1,2,4,6,8 |
| X05 | Success / result | all |
| X06 | **Stopped** by user (partial kept or cleared) | 1,2,3,8 |
| X07 | **Regenerate / Try again** (new result, "1 of 2" pager) | 1,2,3,4,6 |
| X08 | **Empty / not enough source content** ("I couldn't find this in your course material") | 1,3,4,8 |
| X09 | **Refused / out of scope** (asks for quiz answers, other courses, general knowledge, WIOA) | 1,4,8 |
| X10 | **AI unavailable** — entry point shows "AI is temporarily unavailable" and hides; rest of page unaffected | all |
| X11 | **Rate limit reached** (per-user cap; says when it resets) | all |
| X12 | **Feature switched off** by admin (entry point absent — draw the host screen without it) | all |
| X13 | Thumbs up / thumbs down + optional reason popover | 1,4,8 (answers) |
| X14 | Copy / bookmark toasts, undo toast on discard | 1,2,3 |
| X15 | Guardrail banner(s) | 1,5,8 |
| X16 | "AI-generated, not yet reviewed" label (draft state badge) | 2,3,5,6 |
| X17 | Unsaved-drafts leave-page confirm | 2,3,6 |
| X18 | Keyboard map (↑↓ ↵ esc chips), focus order, reduced-motion (spinner → static text), `aria-live` for streaming | all |

## AI01 — Learner AI Search  (Feature 1 · host: `GlobalSearch`, learner header)

Ref: img-45, img-46. Also img-42 (header placement with "Ask AI" pill beside search).

| id | State |
|---|---|
| S01 | Header at rest: search field + separate **Ask AI** button |
| S02 | Search focused, empty query (recent searches, key hints) |
| S03 | Keyword results — grouped (Today / Past week), type badge (Lesson / Course / Quiz), filters (Sort, Type, Course, Date) |
| S04 | Keyword **no results** → "Ask AI instead" action |
| S05 | AI mode, empty: placeholder "Ask AI to find out what you are looking for…" + the 3 guardrail banners |
| S06 | Question typed in keyword mode → Enter offers "Ask AI" (auto-switch hint) |
| S07 | AI loading: "AI is looking for the information you requested…" + Stop / Regenerate |
| S08 | Answer, single source (numbered list, bold lead-ins, action row, "Based on source ⓘ" chip + badge) |
| S09 | Answer, **multiple sources** (the thinset walkthrough: Lesson 4 + Lesson 2) |
| S10 | Source chip hover (course › section › lesson path) → click lands on the lesson with the block highlighted |
| S11 | Follow-up question in same session ("what about the other type?") — conversation thread |
| S12 | New question / clear conversation |
| S13 | Stopped mid-answer |
| S14 | Regenerated (new answer) |
| S15 | Not found in your course material |
| S16 | Refused: asks for quiz answer / outside enrolled courses / general knowledge |
| S17 | Thumbs-down reason popover + "thanks" confirmation |
| S18 | Copy toast / bookmark toast |
| S19 | Error / unavailable / rate-limited (X10, X11) |
| S20 | **Phone**: header search → full-screen AI sheet, loading, answer, sources |

**Deviation from ref:** no "Created by" filter (no author concept for learners); sources limited to
*enrolled* courses; no general-knowledge answers.

## AI02 — Admin AI Search  (Feature 1 · host: `GlobalSearch` in admin/staff header)

Ref: same as AI01. Draw only the **differences**, not a repeat.

| id | State |
|---|---|
| S01 | Admin header with Ask AI |
| S02 | Answer spanning **all courses** with clickable lesson list (the OSHA walkthrough: 3 lessons in 3 courses) |
| S03 | Source chips show full path course › section › lesson, plus "Open in editor" |
| S04 | Not found / unavailable / rate-limited (reuse kit) |

## AI03 — Content Authoring Assistant  (Feature 2 · host: `CurriculumBuilderView`)

Ref: img-22 (block menu, AI menu, review bar), img-25 (block inserter), img-1/2 (prompt chips).

| id | State |
|---|---|
| S01 | Empty lesson with **"Draft with AI"** brief bar (topic / bullets / title), submit |
| S02 | Brief validation (empty brief, too short) |
| S03 | Block **⋮ Actions menu** with Ask AI (Mention/Comment omitted — not in scope) |
| S04 | **Text selection toolbar** with Ask AI beside formatting |
| S05 | AI menu — Write: Continue · Edit selection: Expand, Simplify, Fix spelling & grammar, Shorter, Longer, Change tone · (Summarize) |
| S06 | Generating pill "AI is generating your request…" + Stop / Regenerate |
| S07 | Full-lesson draft appears as **6 draft blocks** (H2, text, text, numbered list, text, bullets) in draft visual state, labelled not-visible-to-learners |
| S08 | Per-block hover actions: **Accept / Edit / Discard** |
| S09 | Bulk bar: Accept all · Discard all · "6 drafts pending" counter |
| S10 | Inline edit result with review bar: "Tell AI what to do next…", **1 of 2** pager, Replace selection / Insert below / Continue writing / Make longer / Simplify / Try again / Discard |
| S11 | Block accepted (becomes normal) · block edited (opens normal block editor pre-filled) · block discarded (undo toast) |
| S12 | Thin-context warning ("this course has little text content — drafts may be generic") |
| S13 | Leave page with pending drafts → confirm (X17) |
| S14 | Error / unavailable / rate limit (kit) |
| S15 | Published-lesson guard: drafts never appear in learner preview — show Preview as learner |

**Deviation from ref:** **no Translate**, no "Mention", no AI image/video generation (text blocks only);
"Essay / Case Study / Article" chips replaced by NFCAP intents. **Open decision O2** below.

## AI04 — Quiz Draft Assistant  (Feature 3 · host: `QuizBankView`)

Ref: img-30 (Create from Scratch / Create with AI, modal, question-type dropdown, quantity, difficulty).

| id | State |
|---|---|
| S01 | Quiz Bank toolbar: **Draft questions from course content** beside Add question |
| S02 | Empty bank: **Create from scratch / Create with AI** choice |
| S03 | Draft modal: course (prefilled), optional section/lesson, count stepper, difficulty (if kept) |
| S04 | Modal validation (selected section has too little text → X08 inline) |
| S05 | Generating: "Drafting 10 questions from Section 2…" with Stop |
| S06 | Review list: each draft card = question, 4 options with correct marked, **source lesson link**, Accept / Edit / Discard |
| S07 | Summary bar: "7 accepted · 2 edited · 1 discarded · 0 pending" |
| S08 | Edit: opens the normal question editor pre-filled |
| S09 | Possible duplicate of an existing bank question (warning chip on card) |
| S10 | Bank now contains accepted questions (AI badge removed after accept) |
| S11 | Leave with pending drafts → confirm (X17) |
| S12 | Partial result (fewer than requested) · error · unavailable · rate limit |

**Deviation from ref:** inputs limited to **course content** (ref also has paste text / URL / upload —
plan doesn't include). Question type = multiple choice only (ref has hotspot/drag-drop/graphing).
**Open decision O3.**

## AI05 — Learner Quiz Coach  (Feature 4 · host: quiz results screen in `QuizFlow`)

Ref: img-48, img-49 (chat panel, draft pager, thumbs, New), img-53 (results screen layout).

| id | State |
|---|---|
| S01 | Results screen with **Explain** button on each incorrect answer only |
| S02 | Passed attempt with a few wrong → Explain still available on those |
| S03 | Perfect score → no Explain buttons |
| S04 | **During an active attempt** → button absent (draw the question screen without it) |
| S05 | Explain panel opening (loading, shows the question + learner's answer + correct answer) |
| S06 | Explanation with source link ("See: Lesson 4 › Curing and Setting Times") |
| S07 | Already explained (collapsed/expanded, no re-spend) |
| S08 | ~~Follow-up input~~ — **O4 closed: no follow-up input.** Quiz Coach is one-shot Explain only; conversational follow-ups live in Feature 8 (AI10). Draw the Explain panel without a text input. |
| S09 | Thumbs up / down |
| S10 | No source found → "Review this lesson" fallback, no invented explanation |
| S11 | Error / unavailable / rate limit (kit) |
| S12 | **Phone** results + bottom sheet explanation |
| S13 | Out of attempts (maxAttempts hit) — Explain still allowed, retry disabled |

**Deviation from ref:** ref is a general floating chatbot ("Summarize it for me", "What should I
learn next?", diagrams, tables, read-aloud). Plan excludes all of that — the conversation surface
is Feature 8 (AI10), not the Quiz Coach. **O4 closed: one-shot Explain, no follow-up input.**

## AI06 — Evidence Review Assistant  (Feature 5 · host: reviewer queue + `CriterionReviewView`)

Ref: no direct equivalent. Compose from NFCAP's existing review screens + Trenning's flag/advisory
patterns (img-54 "Report an issue", img-28 status chips).

| id | State |
|---|---|
| S01 | Queue row with AI pre-check flag chip(s) (advisory colour, not Met/Not Met colours) |
| S02 | Queue row, no flags (no chip — **never** "looks good", that implies pass) |
| S03 | Queue row, pre-check pending / failed / unavailable |
| S04 | Review screen: advisory panel listing flags per photo (not an installed floor · too dark · blurry · selfie/irrelevant) |
| S05 | Flag dismissed by reviewer (and "was this flag wrong?" thumbs) |
| S06 | Guardrail banner: "AI flags are advisory. You decide Met / Not Met." |
| S07 | Reviewer marks **Not Met** → **AI Draft Feedback** button appears |
| S08 | Generating feedback |
| S09 | Draft in the feedback box with AI draft badge, fully editable; Send / Regenerate / Discard |
| S10 | Sent (badge gone, learner sees normal reviewer feedback) |
| S11 | Error / unavailable (reviewer workflow unaffected) |
| S12 | **Met** path: no AI button at all (draw it to prove the guardrail) |

## AI07 — Communication Drafter  (Feature 6 · host: `AnnouncementsView`; later Messaging)

| id | State |
|---|---|
| S01 | Announcement composer with **AI Draft** button |
| S02 | Intent picker: Cohort welcome · Deadline reminder · Progress check-in |
| S03 | Context chips auto-filled from real data (cohort, course, date) — editable |
| S04 | **Missing data** (e.g. no deadline set) → asks admin to fill, never invents |
| S05 | Generating |
| S06 | Draft inserted with draft highlight; edit inline; Accept / Discard / Try again |
| S07 | Published (badge gone) |
| S08 | Error / unavailable / rate limit (kit) |
| S09 | Coordinator surface — **announcements only; no WIOA messaging** (see O5) |

## AI08 — Data Query  (Feature 7 · host: `/admin/analytics`) — **gated, draw last**

| id | State |
|---|---|
| S01 | Query box on analytics page with example questions |
| S02 | Loading |
| S03 | Answer (table/list, names link to learner profiles) + **"Query used"** disclosure |
| S04 | No rows returned |
| S05 | Can't answer / **write request refused** ("read-only") |
| S06 | Ambiguous question → clarifying prompt |
| S07 | Error / unavailable / rate limit |
| S08 | **Feature gated** (not yet unlocked) — show analytics page without it |

## AI09 — Admin AI Settings & Usage  (Feature 0 · **proposed**, plan implies it but doesn't specify a screen)

Plan promises: rate limits "configurable by admin", usage/cost analytics, thumbs-down → content-gap flag,
gradual rollout. Those need a screen or they can't be operated.

| id | State |
|---|---|
| S01 | Per-feature on/off + rollout (all / one cohort) |
| S02 | Rate limits per role |
| S03 | Usage & cost by feature, by month |
| S04 | Answer-quality: thumbs-up rate (the 70% gate for Feature 7), content-gap list from thumbs-downs |
| S05 | Empty (no usage yet) |

## AI10 — Learner AI Assistant  (Feature 8 · host: lesson player + `LearnerHeader`)

Ref: img-48 (empty-state welcome card, full panel), img-49 (active chat, diagram answer + table
answer, draft pager, thumbs, + New), thumb_1045568419_AI_ASSISTANT.jpg (lesson-player widget with
three chip cards), img-47 (lesson player showing Content/Discussion/File rail — where the widget
sits in context). Also img-42 (learner header with Ask AI pill — for header-icon placement
consistency with Feature 1).

**Two placements, one assistant:** a floating-button widget on the lesson player, and a header-icon
slide-out panel on all other learner pages. Both share the same conversation engine (Feature 0).
Feature 1's "Ask AI" search is a separate entry point — one-shot search, not conversation.

### Widget states (lesson player)

| id | State |
|---|---|
| S01 | Lesson player at rest: **floating sparkle button** bottom-right of content area, below the Content/Discussion/File rail |
| S02 | Button hover/focus (dual-tone focus ring, AI accent pulse) |
| S03 | Widget opens: **empty state** — bot icon, "Hi! I'm your NFCAP learning assistant. Ask me about your course material.", three chip cards (Explain this lesson / Where am I in my course? / What's next?), each with subtitle, message input with mic icon (illustrative), "✨ Powered by NFCAP" footer |
| S04 | Chip tapped ("Explain this lesson"): loading state — progress bar across widget header, "Explaining Lesson 4: Thinset Application…" + **Stop** |
| S05 | Answer with citation: text explanation, **"Based on source ⓘ"** chip (Lesson 4 › Thinset Application), thumbs up/down, copy, **"1 of 1"** draft label (pager drawn, single draft) |
| S06 | Follow-up typed: "what's open time?" — second answer in thread, new citation chip (same or different lesson) |
| S07 | "Where am I?" chip answer: formatted progress summary from real data ("4 of 8 lessons · Last quiz: 60% · Evidence: not submitted"), no source chip (this is data, not retrieval) |
| S08 | "What's next?" chip answer: "Next: Lesson 5 — Grouting Techniques [→ Go to lesson]" link, or "All lessons complete — take the quiz [→ Start quiz]", or "Quiz passed — submit evidence [→ Evidence]" |

### Panel states (header)

| id | State |
|---|---|
| S09 | `LearnerHeader` with **sparkle icon** beside search and notifications (draw alongside the Feature 1 "Ask AI" pill — two distinct buttons) |
| S10 | Panel open: **empty state** — same layout as S03 but Chip 1 is **"Ask about your courses"** (free-text prompt, no single-lesson context); Chips 2 and 3 identical |
| S11 | Panel with multi-turn thread: question → answer with citation → follow-up → answer |
| S12 | Panel header: **≡** (disabled, greyed), **"+ New"**, **×** close |
| S13 | **+ New** tapped: thread clears, returns to empty state (S10) |

### Shared states (both placements)

| id | State |
|---|---|
| S14 | **Stopped** mid-answer: partial text shown, "Answer stopped" label, **Regenerate** button |
| S15 | **Regenerated**: new answer replaces the old one (single draft, no pager flip) |
| S16 | **Not found**: "I couldn't find this in your course material. Try rephrasing, or contact your trainer." — no source chip, no invented content |
| S17 | **Refused — quiz answer**: "For explanations of specific quiz answers, use the Explain button on your quiz results page." (redirects to Feature 4) |
| S18 | **Refused — WIOA / funding / evidence / certification**: "I can't help with that. Contact your coordinator for WIOA and funding questions, or your trainer for evidence and certification." |
| S19 | **Refused — general knowledge**: "I can only answer questions about your NFCAP course material." |
| S20 | **Active quiz attempt**: floating button **absent** on the quiz-attempt screen (draw the question screen without it, to prove the structural gate — same pattern as AI05-S04) |
| S21 | **AI unavailable**: floating button / header icon shows "AI is temporarily unavailable" tooltip and is disabled (X10) |
| S22 | **Rate limited**: "You've reached your question limit. Resets in [time]." (X11) |

### Phone states

| id | State |
|---|---|
| S23 | Phone lesson player: floating button → bottom sheet (same as S03 content, sheet height ~60% of viewport, drag handle) |
| S24 | Phone header: sparkle icon → full-screen sheet (same as AI01-S20 pattern) with the panel states |

### Deviations from reference

| Reference element | NFCAP | Reason |
|---|---|---|
| "View other draft" pager showing multiple drafts | Drawn, locked to "1 of 1" | Multi-draft = N× cost; regenerate covers retry; retrieval answers don't benefit from variant selection |
| Mic input | Drawn, non-functional (v2) | Web Speech API browser-dependent, no value for text-first trade platform |
| Speaker / read-aloud icon | **Not drawn** | Plan boundary: no read-aloud |
| Inline generated diagrams | **Not drawn** | Plan boundary: no generated diagrams; answers are text with citations |
| Inline generated tables | **Drawn (S25–S27, user decision 2026-12-14)** | Table built from enrolled course content only, with citations; inline scroll + expand + Download. Diagrams remain not drawn. |
| ≡ hamburger / thread history | Drawn, disabled/greyed (v2) | No v1 use case for revisiting past threads; "+ New" clears |
| General-knowledge answers | **Not drawn** | Answers only from enrolled course content; "I can only answer questions about your NFCAP course material" |
| "Summarize it for me" chip | Replaced by "Explain this lesson" | Same intent, scoped to the current lesson rather than a vague "it" |
| "My Learning Progress" chip | Replaced by "Where am I in my course?" | Same intent, clearer label, answered from real data not model inference |
| "What should I learn next?" chip | Replaced by "What's next?" | Same intent, answered from pathway order not AI recommendation |

### Open decisions

- **O8 — Widget panel width on desktop.** The reference's Ripan widget is ~320px wide. NFCAP's
  lesson player has a right sidebar (Content/Discussion/File) that's ~280px. Does the widget
  overlay the sidebar, replace it, or sit beside it? Recommend **overlay** (same as the reference —
  the widget floats above, and clicking outside closes it; the sidebar stays behind).
- **O9 — "Powered by NFCAP" copy.** Exact text: "Powered by NFCAP", "✨ NFCAP AI", or just the
  NFCAP sparkle mark? Recommend "✨ Powered by NFCAP" matching the reference's "✨ Powered by
  trenning" pattern.

## Board count

AI00 kit (18 cross-cutting) · AI01 (20) · AI02 (4) · AI03 (15) · AI04 (12) · AI05 (13) · AI06 (12) ·
AI07 (9) · AI08 (8) · AI09 (5) · **AI10 (24)** = **10 boards + kit, ~140 states.**
Suggested draw order: AI00 → AI01 → AI05 → **AI10** → AI03 → AI04 → AI06 → AI07 → AI02 → AI09 → AI08.

## Open decisions (need your call before drawing)

- **O1 — AI accent colour.** Purple like the reference, or an NFCAP-derived tint? Recommend one
  distinct AI tint so AI surfaces are recognisable.
- **O2 — Content AI menu.** Clone the reference's full menu (Continue, Improve, Fix grammar, Shorter,
  Longer, Tone, Simplify, Summarize) or only the plan's three (Expand, Simplify, Continue)?
  Recommend the full menu minus Translate.
- **O3 — Quiz draft inputs.** Course content only (per plan), or also paste text / upload document like
  the reference? Recommend course-content only for v1.
- **~~O4 — Quiz Coach shape.~~ Closed: one-shot Explain, no follow-up input.** Feature 4 stays a
  separate, results-screen-only, structurally gated feature. Feature 8 (AI10) is the conversation
  surface; it redirects quiz-answer questions to Feature 4. See Feature 8's rewrite in
  `ai-integration-plan.md` for the four reasons.
- **O5 — Coordinator use of the drafter.** Plan says Admin/Coordinator, but WIOA is AI-excluded.
  Confirm Coordinator gets announcements only.
- **O6 — AI09 settings screen.** Draw it (recommended) or treat as out of canvas scope?
- **O7 — Pre-check "no flags" state.** Show nothing (recommended) rather than any reassurance.

## What this plan does not cover

Real NFCAP header/shell pixel specs (read from existing boards at draw time), animation timing,
copywriting beyond the plan's quoted strings, and the canvas page itself — you're creating that.
