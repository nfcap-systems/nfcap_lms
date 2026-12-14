# NFCAP LMS — AI Integration Plan

**Status:** Draft (product-level plan, not a build spec)
**Date:** 2026-12-13
**Scope:** Post-launch enhancement — builds on top of the complete 65-feature system (Phases 0–8)

---

## Executive Summary

AI in NFCAP does four things: **helps learners understand material**, **helps learners find things and stay oriented**,
**helps admins author and review faster**, and **helps nobody skip steps**. It never makes
certification decisions, never generates unsupervised training content, and never touches the WIOA
funding module.

Eight features across three build phases, estimated at 280–355 hours total. Every AI output
requires explicit human review before it becomes part of the system — nothing is auto-committed.

**Decisions needed from NFCAP before building:**

| Decision | Why it matters |
|---|---|
| Does NFCAP consider lesson content proprietary enough that sending it to an external AI API is a concern? | All AI features send lesson text to an LLM provider. If this is sensitive, an on-premise or private-cloud model deployment is needed (adds cost and complexity). |
| Is AI a priority vs. finishing Phase 7 (Accessibility) and Phase 8 (Launch) first? | AI is an enhancement, not a dependency. The system works fully without it. |
| Should AI features be available to all learners from day one, or rolled out gradually (e.g. one cohort first)? | Affects cost projections and feedback-collection strategy. |

---

## The Content Model That Makes This Work

Lessons are structured as ordered `ContentBlock` rows — text paragraphs, headers (H1/H2/H3), bullet
lists, numbered lists, images, and videos — authored by admins in `CurriculumBuilderView`. Text is
stored as real, queryable database rows (not opaque blobs), organized under Lesson → Section →
Course. This block structure is the foundation for all AI features:

- **Retrieval:** text/header/list blocks are directly searchable and embeddable for search and the
  quiz coach
- **Authoring:** AI-drafted content produces the same block types the admin already works with — no
  format translation needed
- **Citations:** every block belongs to a specific lesson in a specific section, so AI answers can
  link back to the exact source

**Content-strategy requirement:** courses should have meaningful text content alongside any video,
not just video URLs with thin descriptions. This is about curriculum quality regardless of AI — but
it also ensures AI features have real material to work with. If a course is mostly video with
minimal text blocks, the retrieval surface shrinks and Features 1 and 4 lose most of their value.

---

## Feature 0: Shared AI Layer (Infrastructure)

**What it is:** the backend pipeline that all eight features build on. Not user-visible, but
everything depends on it.

**Components:**

- **Embedding & retrieval:** indexes lesson/section text content using vector embeddings (Supabase
  supports `pgvector` natively). When a user asks a question, retrieves the most relevant content
  blocks and passes them to the LLM alongside the query. This is what grounds every AI answer in
  real course material rather than freeform generation.
- **Context-awareness:** every AI entry point passes page context to the shared layer — current
  course, section, lesson (if on the lesson player), user role, and enrollment scope. "Explain
  this" from Tile Installation → Lesson 4 retrieves from that lesson first, then the broader
  course. "Draft questions" from the Quiz Bank passes the course ID. The AI never asks the user to
  specify context the UI already knows.
- **Conversation history:** the AI remembers the current session's questions, so "what about the
  other type?" works as a follow-up without re-stating the full context. Stored per-user, cleared
  on session end or explicitly.
- **Feedback collection:** thumbs up/down on every AI answer. Feeds quality tracking — if learners
  consistently thumbs-down answers about a specific topic, that flags a content gap, not an AI
  problem.
- **Usage analytics:** query volume, model cost, and response quality per feature. Essential for
  the running-cost visibility the client needs (see the cost model section below).
- **Rate limiting:** per-user query caps to prevent cost spikes.

**Estimated hours:** 50–60

---

## Feature 1: AI-Powered Search (Learner + Admin)

**The pain it solves:** the current search bar (`GlobalSearch`) is keyword-only. A learner typing
"how do I deal with moisture in concrete subfloor" matches nothing unless a lesson title has those
exact words. An admin trying to find "which course covers PPE" has to open each course manually.
Learners with questions about course material have no way to ask other than re-reading lessons or
leaving the platform entirely.

**What the user sees:** the existing search bar in the header — same position, same look. Two modes:

1. **Normal typing** → keyword search results (what `GlobalSearch` does today, unchanged)
2. **Click "Ask AI"** (or type a question and press enter) → switches to AI mode:
   - Placeholder text: "Ask AI to find out what you are looking for..."
   - Submit → loading state: "AI is looking for the information you requested..." with **Stop** and
     **Regenerate** buttons
   - Answer appears: formatted text (numbered lists, bold lead-ins) synthesized from real course
     content
   - Action row: thumbs up/down, copy, bookmark, regenerate
   - **"Based on source ⓘ"** section at the bottom showing the specific lesson/page it drew from,
     with a content-type badge (Page / Course / Quiz). Clicking the source navigates to the actual
     lesson content.

**Three guardrail banners** (displayed below the input in AI mode):
1. "Answers are based on learning contents you have access to."
2. "If an answer looks incorrect, contact your trainer."
3. "You can't update missing info, contact your trainer."

**Walkthrough (learner):** types "what's the difference between modified and unmodified thinset?"
→ answer draws from Lesson 4 (Thinset Application) and Lesson 2 (Substrate Preparation) where
unmodified thinset was first mentioned. Both sources linked. Learner taps the Lesson 2 source and
jumps directly to that content.

**Walkthrough (admin):** types "which lessons mention OSHA safety requirements" → synthesized
answer: "OSHA safety requirements appear in 3 lessons: Safety & Tools → Lesson 1 (general PPE),
Tile Installation → Lesson 2 (silica dust), Flooring Fundamentals → Lesson 5 (fall protection)."
Each is a clickable link.

**Where it appears:** `GlobalSearch` component (already in both learner and admin/staff headers).

**Scope:**
- Learner: answers from enrolled courses only — no cross-course leakage, no general knowledge
- Admin: answers from all courses
- If the content doesn't cover the question, says so: "I couldn't find this in your course
  material" — no hallucinated filler
- Never gives assessment hints or quiz answers

**Estimated hours:** 40–50

---

## Feature 2: Content Authoring Assistant (Admin)

**The pain it solves:** NFCAP's curriculum is authored by flooring trade experts — people who know
the trade deeply but aren't professional content writers. Getting them to produce structured,
well-written lesson text from their expertise is the real bottleneck. It's not a knowledge problem;
it's a "sitting down and writing paragraphs" problem.

**What the admin sees:** in `CurriculumBuilderView`, alongside the existing block-editing tools:

**a) "Draft with AI" on a new/empty lesson:** admin gives a brief — a topic sentence, bullet
points, or just a title — and the AI drafts a full lesson in the existing block format (headers,
text paragraphs, lists). The draft appears as editable blocks, not committed.

**b) "Expand" / "Simplify" / "Continue" on an existing text block:** select a text block →
contextual actions appear. "Expand" takes a terse expert note ("back-buttering needed for large
format >15in tiles, full coverage, no voids") and drafts it into a proper learner-readable
paragraph. "Simplify" rewrites dense text for a non-technical audience. "Continue" extends the
block with a natural follow-on.

**c) The review loop:** every AI-generated block appears in a "draft" visual state (subtle
highlight or border). The admin can: **Accept** (block becomes normal content), **Edit** (opens in
the normal block editor, pre-filled), or **Discard**. Nothing is published to learners until
explicitly accepted.

**Walkthrough:** trade expert opens Tile Installation → Section 3 → new lesson "Grouting
Techniques." Types in the brief: "cover sanded vs unsanded grout, mixing ratios, application with
float, cleanup timing, common mistakes." Clicks "Draft with AI." Gets 6 blocks: an H2 header, two
text paragraphs comparing sanded/unsanded, a numbered list of application steps, a text block on
cleanup timing, and a bullet list of common mistakes. The expert reads through — changes the mixing
ratio in paragraph 2 (AI had a generic ratio, expert knows the specific manufacturer spec NFCAP
teaches), accepts the rest, discards the common-mistakes list and writes their own from field
experience. Total time: 15 minutes instead of 90.

**Where it appears:** `CurriculumBuilderView` (`/admin/courses/[courseId]`).

**Boundaries:**
- AI-drafted blocks are never visible to learners until the admin explicitly accepts them
- The AI draws on the course's existing content for context (tone, terminology, level of detail) so
  drafts are stylistically consistent
- Text blocks only — no auto-generation of images or videos

**Note:** this feature does NOT need the retrieval/embedding layer — it sends existing lesson blocks
directly to the LLM as context. It can ship independently of Features 1, 3, and 4.

**Estimated hours:** 35–45

---

## Feature 3: Quiz Draft Assistant (Admin)

**The pain it solves:** the quiz bank (`QuizQuestion` model) supports random draw, attempt limits,
pass thresholds — all built. The bottleneck is populating the bank with enough quality questions per
course. Writing good multiple-choice questions from flooring content is tedious: the expert knows
what to test but writing 4 plausible options per question, with one clearly correct, is slow work.

**What the admin sees:** on the Quiz Bank screen, a **"Draft questions from course content"** button
alongside the existing "Add question." The admin picks:
- Which course (and optionally which section/lesson to focus on)
- How many questions to draft
- Difficulty level (if relevant)

The system reads that content and proposes questions in draft state. Each shows: the question text,
answer options with the correct one marked, and the source lesson it was derived from. Per question:
**Accept** (enters the bank), **Edit** (opens the normal question editor pre-filled), or
**Discard**.

**Walkthrough:** admin opens the quiz bank for "Tile Installation", clicks "Draft 10 questions from
Section 2: Surface Preparation." Gets 10 proposed multiple-choice questions. Accepts 7 as-is, edits
2 (one had a subtlety wrong about moisture threshold percentages — the expert catches it immediately
because they know the trade standard), discards 1 (too obvious). 9 questions in the bank in 10
minutes instead of 60+ minutes of manual authoring.

**Where it appears:** Quiz Bank management screen (`/admin/courses/[courseId]`, `QuizBankView`).

**Boundaries:**
- Draft questions never enter the live bank without explicit admin accept
- No AI question generation at attempt-time — the existing random-draw from the reviewed bank is
  correct for a certification assessment (predictable, auditable, expert-reviewed)
- Generated questions cite their source lesson so the admin can verify the question actually tests
  what that lesson teaches

**Estimated hours:** 25–30

---

## Feature 4: AI Quiz Coach (Learner)

**The pain it solves:** a learner fails a quiz attempt (we have `passThreshold`, `maxAttempts`,
attempt history), sees they got 5/10, but doesn't know *why* they got each wrong answer wrong.
Today they just retry blind, which wastes attempts and doesn't build understanding.

**What the learner sees:** after a submitted quiz attempt, an **"Explain"** button next to each
incorrect answer. The AI explains why the correct answer is correct, drawing from the specific
lesson content that teaches that concept, with a source link to that lesson.

**Walkthrough:** learner completes the Tile Installation quiz, scores 6/10. On question 3 ("What is
the minimum cure time for thinset before grouting?"), they picked "12 hours" but the correct answer
is "24 hours." They tap "Explain." The AI responds: "Thinset needs a minimum of 24 hours to fully
cure before grouting. Applying grout too early can disturb the bond and cause tile movement. See:
Lesson 4, section 'Curing and Setting Times'." The learner taps the link, re-reads that section,
and understands the concept before their next attempt.

**Where it appears:** quiz results screen (after a submitted attempt).

**Boundaries:**
- Only available after a submitted attempt, only for questions the learner already answered wrong
- Never reveals answers for an upcoming attempt
- Never available during an active attempt
- Sources link back to the specific lesson content, reinforcing the course material rather than
  replacing it

**Why this is high value:** directly improves learner pass rates on retakes, which means faster
certification — NFCAP's core metric. It's the most defensible AI use: literally pointing learners
back to the material they missed.

**Estimated hours:** 20–25

---

## Feature 5: AI Evidence Review Assistant (Admin)

**The pain it solves:** the evidence review queue is the admin's biggest time sink — checking
submitted photos criterion by criterion, then writing specific feedback when something doesn't
pass. The same kinds of feedback get written repeatedly ("photo doesn't show full room", "image too
dark to evaluate").

**Two capabilities:**

**a) Photo pre-check:** when a learner submits evidence photos against criteria, AI does a basic
sanity check before the admin opens the queue. Flags like: "This photo appears to be a close-up of
a tool, not an installed floor" or "This photo is too dark/blurry to evaluate." These appear as
advisory notes on the review screen — not judgments, just flags to help the admin triage faster.

**b) Feedback drafting:** when the admin marks a criterion "Not Met", an **"AI Draft Feedback"**
button appears. AI drafts specific feedback referencing the criterion's requirements: "Your
submission for 'Full room installation shot' appears to show only a partial view. The criterion
requires the full room to be visible including all edges. Consider re-shooting from the doorway."
The admin edits the draft and sends.

**Walkthrough:** admin opens the review queue. Sees 12 submissions. AI pre-check flags show that
2 submissions have obvious issues (one photo is a selfie, another is completely dark). The admin
skips to those first, marks them Not Met quickly, clicks "AI Draft Feedback" on each, edits the
drafts lightly, and sends. The remaining 10 submissions get full manual review — but the two
easy-reject cases took 2 minutes instead of 10.

**Where it appears:** evidence review screen (the reviewer queue, `CriterionReviewView`).

**Boundaries:**
- AI **never** makes the Met/Not Met decision. Never. The admin is always the judge.
- Pre-check flags are advisory — the admin can ignore them
- Feedback drafts are always editable before sending
- The photo pre-check is a basic sanity check (is this a relevant photo at all?), not a quality
  assessment of the trade work itself

**Estimated hours:** 30–40

---

## Feature 6: AI Communication Drafter (Admin / Coordinator)

**The pain it solves:** admins and coordinators repeatedly write similar messages — cohort welcome
emails, deadline reminders, progress check-ins. These are formulaic but still take time to compose
from scratch each time.

**What the admin sees:** when creating an announcement or drafting a message, an **"AI Draft"**
button pre-fills based on context. The admin selects a template intent ("Cohort welcome", "Deadline
reminder", "Progress check-in") and the AI drafts using the relevant data (cohort name, course
name, dates). Admin edits and sends — same accept/edit/discard pattern as content authoring.

**Walkthrough:** admin creates an announcement for Cohort B. Clicks "AI Draft" → selects "Deadline
reminder." AI drafts: "Cohort B — a reminder that the Tile Installation course evidence submission
deadline is January 15, 2027. If you've completed your practical work, please submit your photos
through the Evidence tab on your course page. Questions? Reach out to your instructor." Admin
tweaks the tone, adds a specific instruction about photo angles, publishes.

**Where it appears:** announcement creation screen (`AnnouncementsView`), and future messaging
screens when Phase 6 feature #1 (Messaging) is built.

**Boundaries:**
- Drafts are never sent without explicit admin review and publish action
- Pre-fills from real system data (cohort names, course names, dates) — no hallucinated details

**Estimated hours:** 15–20

---

## Feature 7: AI Data Query (Admin) — Gated

**The pain it solves:** the analytics page (Phase 6 #6, built) shows cohort completion trends,
time-to-complete, at-risk flags. But the admin can only see what the dashboard was built to show.
Questions like "how many learners completed Tile Installation in November?" or "which cohort has the
lowest average quiz score?" require navigating multiple screens or aren't answerable at all.

**What the admin sees:** a natural-language query box on the analytics page. Type a question about
LMS data → the AI translates it into a query against the existing data models → returns a formatted
answer. The query it ran is shown alongside the answer so the admin can verify.

**Walkthrough:** admin types "which learners in Cohort A haven't started any lessons yet?" → answer:
"3 learners in Cohort A have no completed lessons: [Name 1], [Name 2], [Name 3]. All enrolled on
[date]." Each name links to the learner's profile.

**Where it appears:** analytics page (`/admin/analytics`).

**Boundaries:**
- Read-only — the AI can query data, never modify it
- Shows the query it ran so the admin can verify the answer
- Scoped to the data the admin role already has access to — no privilege escalation

**Build gate:** Feature 7 builds only after Features 1–3 have been live for 30+ days with a
thumbs-up rate above 70% on AI-Powered Search answers. If the retrieval layer proves unreliable on
straightforward content questions, natural-language-to-data queries will be worse — Feature 7 is
dropped entirely rather than shipped poorly. The admin analytics page (already built) is the
fallback and already covers the most common questions.

**Estimated hours:** 35–45

---

## Feature 8: Learner AI Assistant (Learner)

*Added 2026-12-14. Revised same day with placement, element and boundary decisions for canvas
planning (AI10). Reference: `docs/research/TRENNING_AI_REFERENCE.md` §3; reference images
`.scratch/behance_images/` img-48, img-49, thumb_1045568419_AI_ASSISTANT.jpg.*

**The pain it solves:** a learner stuck mid-lesson has two options today: re-read, or leave the
platform to ask someone. Feature 1 answers one-shot searches and Feature 4 covers wrong quiz
answers, but neither lets a learner have a short back-and-forth about the material they're on
("what does 'open time' mean?" → "so how long do I have for large tiles?").

### Two placements, one assistant

| Entry point | Location | Opens | Context |
|---|---|---|---|
| **Floating sparkle button** | Lesson player (`/learner/courses/[courseId]/lessons/[lessonId]`), bottom-right of content area | Widget panel overlay on right side, within the lesson-player frame | Auto-scoped to the current lesson |
| **Header sparkle icon** | `LearnerHeader` (all learner pages except lesson player), beside search and notifications | Slide-out panel from right edge, full height | Scoped to enrolled courses broadly (no single-lesson context) |

Both placements share Feature 0's retrieval, context-awareness and conversation-history layers.
Feature 1's "Ask AI" in `GlobalSearch` is a **search** (one-shot, find-and-cite). Feature 8 is a
**conversation** (multi-turn, explain-and-follow-up). They sit side by side in the header, not
overlapping. The lesson player has no search pill — the floating widget IS the AI entry point there.

### What the learner sees

**Empty state:** welcome card — "Hi! I'm your NFCAP learning assistant. Ask me about your course
material." — with a message input and three quick-prompt chips:

| Chip | Widget (lesson player) | Panel (header) | Data source |
|---|---|---|---|
| **Explain this lesson** | Sends current lesson's `ContentBlock` rows to the retrieval layer | Replaced by "Ask about your courses" (free-text, no single lesson) | Feature 0 retrieval on `ContentBlock` |
| **Where am I in my course?** | Same in both | Same in both | `CourseProgress` from `getProgressByLearner()` (`src/lib/data/progress.ts`): `completedLessonIds` count vs total, quiz attempts/scores, evidence status. Formatted by the model, **no inference** — "You've completed 4 of 8 lessons. Last quiz: 60%, 2 attempts remaining." |
| **What's next?** | Same in both | Same in both | Same `CourseProgress` + course section/lesson order from `src/lib/data/courses.ts`. Next = first lesson not in `completedLessonIds`. Cross-course: `getPathwaySummary()` from `src/lib/data/pathway.ts`. Always a link, never a recommendation. |

**Conversation:** multi-turn, each answer carrying the same **"Based on source"** citation chips as
Feature 1, thumbs up/down, copy, regenerate, **Stop** while generating, and **+ New** to start a
fresh thread. Same three guardrail banners as Feature 1.

**Walkthrough:** learner is on Tile Installation → Lesson 4. Taps the floating sparkle button.
Widget opens with the three chips. Taps "Explain this lesson." Gets a short summary citing
Lesson 4. Types "what's open time?" → answered from Lesson 4 with a citation. Types "which thinset
should I use for porcelain?" → no coverage in enrolled material → "I couldn't find this in your
course material. Contact your trainer."

### Reference element decisions

Trenning's assistant (img-48, img-49, thumb reference) includes elements NFCAP excludes or defers:

| Element | Decision | Reason |
|---|---|---|
| "View other draft" pager | **Drawn, shows "1 of 1"** | Multi-draft (N× cost per query) has no value for retrieval-grounded answers. Regenerate button (AI00 kit) covers "try again." Draw the UI for reference fidelity; it shows only one draft. |
| Mic input icon | **Illustrative-only (v2)** | Draw in the input bar for reference match. Non-functional — Web Speech API is browser-dependent, no value for text-first trade apprenticeship. |
| Speaker / read-aloud | **Dropped** | Plan boundary: "no read-aloud." Do not draw. |
| Inline diagrams | **Dropped** | Plan boundary: "no generated diagrams." Answers are text with citations, not generated visuals. |
| Inline tables | **Added 2026-12-14 (user decision)** | A learner can ask for a comparison ("make me a table comparing modified and unmodified thinset"). The table is built only from the learner's enrolled course content, carries the same "Based on source" citations as any answer, and can be expanded and downloaded. Diagrams stay dropped unless decided separately. |
| Hamburger (≡) thread history | **Drawn, disabled (v2)** | Draw icon in panel header for reference match. No v1 use case for returning to past threads — "+ New" clears, that's sufficient. |
| "Powered by NFCAP" footer | **Live** | Same position as reference's "Powered by trenning." Brands AI as platform capability. |
| Thumbs up/down | **Live** | AI00 kit X13. Every answer bubble. |
| "+ New" button | **Live** | Panel header. Clears thread, returns to empty state with chips. |
| Progress bar (generating) | **Live** | AI00 kit X03. Indeterminate bar across panel header while generating. |

### Boundaries

- Answers only from enrolled courses; no general-knowledge fallback, no cross-course leakage
- **Not a general chatbot:** no generated diagrams or read-aloud. Generated **tables** are allowed (user decision 2026-12-14) but only from enrolled course content, with citations
- Never gives quiz answers or assessment hints, and is **unavailable during an active quiz attempt**
  (the floating button is absent on the quiz-attempt screen)
- Never comments on evidence, certification, WIOA eligibility or funding — redirects to "contact
  your trainer / coordinator"
- Progress/what's-next answers come from existing data, not model inference — not the "AI-powered
  learner recommendations" in Future Considerations
- **Feature 4 (Quiz Coach) stays separate.** One-shot, results-screen-only, structurally gated.
  Feature 8 does not replace it. If a learner asks "why was my answer wrong?" in the assistant,
  it redirects: "Use the Explain button on your quiz results page." (Decision O4: closed, no.)

**Estimated hours:** 30–40 (needs Feature 0; dual-placement conversation UI, chip data formatting,
progress-data answers, entry points on lesson player and header)

---

## What We Deliberately Keep AI Out Of

| Area | Why |
|---|---|
| **WIOA funding module** | Compliance-sensitive human-judgment workflow. The trainee-to-workforce-board connection is deliberate human contact (email, phone, status updates). AI has no role here. |
| **Certification decisions** | "Every mandatory criterion is Met" is a human judgment on physical evidence photos. The Evidence Review Assistant (Feature 5) assists the reviewer's workflow but never makes the Met/Not Met call. Non-negotiable. |
| **Evidence submission guidance** | "Take a photo showing grout lines at 45°" comes from trade-expert-authored criteria, not AI interpretation. |
| **Attempt-time quiz generation** | A certification quiz must be drawn from reviewed, stable questions — not AI-generated on the fly. The existing random-draw from the reviewed bank is the right design. |
| **Assessment rubric / criteria generation** | NFCAP's assessment criteria must come from flooring trade experts (Phase 3 feature #5). AI-generated rubrics for trade competency assessment are a liability. |

---

## Features Evaluated and Rejected

These were considered (from an industry-wide AI-in-LMS feature survey) and deliberately excluded:

| Feature | Why not for NFCAP |
|---|---|
| AI Writing Assistant (learner) | Learner submissions are photos/videos, not text. Flooring apprentices aren't writing essays. |
| AI Study Planner | One pathway, mostly self-paced. `ThisWeekPanel` already shows what's due. A planner adds complexity for a simple linear progression. |
| AI Study Guide Generator | The course IS the study guide — one structured pathway, not a choose-your-own-adventure. |
| AI Assignment Generator | NFCAP doesn't have written assignments — evidence is photo-based against trade-expert criteria. |
| AI Resource Summarizer | Lessons are already structured blocks, not long documents that need summarizing. (Feature 8's "Explain this lesson" is a conversational answer inside the assistant, not a standalone summarizer.) |
| AI Enrollment Analyst / Forecasting | NFCAP's scale (low thousands) doesn't justify ML-driven enrollment prediction. |
| AI Scheduling Assistant | Appointments are WIOA-side (workforce board) — AI is excluded from WIOA. |
| AI Compliance Assistant | WIOA compliance — out of scope per the WIOA exclusion. |
| AI Workflow Automation | Too vague. Every concrete version is better built as a specific feature. |
| AI Personalized Memory | Complex, high-risk. Remembering wrong things about a learner could mislead them. Overkill for v1. |

---

## Future Considerations (Noted, Not Planned)

- **Learner progress nudges:** contextual "you seem stuck, here's what to focus on" via
  `ThisWeekPanel`. Needs usage data to be meaningful (same gate as the at-risk analytics add-on,
  already 48h in the existing build plan's add-on list).
- **AI-powered learner recommendations:** "based on your progress, you should review Lesson 3
  before attempting the quiz." Needs enough learner data to identify patterns — a post-launch,
  data-dependent feature.

---

## When AI Fails

AI features are an enhancement layer — the LMS works fully without them.

- **API unreachable:** AI entry points (Ask AI button, Draft buttons) show "AI is temporarily
  unavailable" and hide. No other feature is affected. Keyword search continues working.
- **AI gives a wrong answer:** the source citation lets the user verify against the real content.
  The guardrail banners ("if incorrect, contact your trainer") set trainer-as-authority
  expectations. Thumbs-down feedback captures the failure for quality tracking.
- **Cost spike:** usage analytics (Feature 0) + per-user query rate limits prevent runaway costs.
  Rate limits are configurable by admin.

---

## Running Cost Model

Every other feature in the 65-feature build is "build once, serve forever." AI features have a
**per-query marginal cost** — every search question, every draft generation, every quiz explanation
calls an external LLM API.

| Volume | Scenario | Estimated monthly cost |
|---|---|---|
| Low (pilot) | A few hundred queries/month across all users | Single-digit dollars |
| Medium (steady state) | Thousands of queries/month | Tens of dollars |
| High (full adoption) | Tens of thousands of queries/month | Low hundreds of dollars |

**The cost lever:** model tier selection. A smaller/faster model (e.g. Claude Haiku) for search
answers and quiz explanations. A more capable model (e.g. Claude Sonnet) for content authoring and
quiz drafting. Right tool for each task — no need to run the most expensive model on every query.

This is not a risk — it's a different cost shape than the client has seen so far. Worth naming
upfront so it's not a surprise.

---

## Build Phases and Estimates

### AI Phase A — Foundation (ship together)

| # | Feature | Role | Hours |
|---|---|---|---:|
| 0 | Shared AI Layer (retrieval, embedding, context, conversation, feedback, analytics) | Infrastructure | 50–60 |
| 1 | AI-Powered Search | Learner + Admin | 40–50 |
| 2 | Content Authoring Assistant | Admin | 35–45 |
| | **Phase A total** | | **125–155** |

Feature 2 (Content Authoring) does not need the retrieval layer — it sends lesson blocks directly
to the LLM. It could technically ship before the retrieval layer is ready, making it the fastest
path to a visible AI feature.

### AI Phase B — Learner + Admin Value (each independent)

| # | Feature | Role | Hours |
|---|---|---|---:|
| 3 | Quiz Draft Assistant | Admin | 25–30 |
| 4 | AI Quiz Coach | Learner | 20–25 |
| 5 | AI Evidence Review Assistant | Admin | 30–40 |
| 8 | Learner AI Assistant | Learner | 30–40 |
| | **Phase B total** | | **105–135** |

Each feature in Phase B is independent — they can ship in any order.

### AI Phase C — Nice-to-Have (gated)

| # | Feature | Role | Hours |
|---|---|---|---:|
| 6 | AI Communication Drafter | Admin / Coordinator | 15–20 |
| 7 | AI Data Query | Admin | 35–45 |
| | **Phase C total** | | **50–65** |

Feature 7 is gated: builds only after Features 1–3 have been live for 30+ days with >70%
thumbs-up rate. If the retrieval layer proves unreliable, Feature 7 is dropped entirely.

### Total

| Phase | Hours | Cumulative |
|---|---|---|
| AI Phase A | 125–155 | 125–155 |
| AI Phase B | 105–135 | 230–290 |
| AI Phase C | 50–65 | 280–355 |
| **Full AI integration** | **280–355** | |

Comparable in scale to 2 of the existing build phases (e.g. Phase 3 at 260h + Phase 4 at 80h).

---

## Where This Sits in the Roadmap

**Post-Phase 8 (post-launch).** The existing 65-feature build (Phases 0–8, ~1,431h) delivers a
complete, working system without AI. AI is an enhancement layer on top of a system that already
works — not a dependency anything else blocks on.

The one pre-launch consideration: ensure courses are being authored with meaningful text content
alongside video. This is a content-strategy decision, not an engineering one, and it benefits
curriculum quality regardless of AI.

---

## Design Reference

The AI-Powered Search feature's UX (two-mode search bar, Ask AI button, loading states, source
citations, guardrail banners) is modeled on Trenning V2's AI search engine — documented in
`docs/research/TRENNING_AI_REFERENCE.md` with screenshots. The accept/edit/discard review loop
(Content Authoring, Quiz Draft) follows the same Trenning pattern. Trenning is a design reference only, not a product reference — NFCAP's AI scope
is deliberately narrower (Feature 8's assistant is retrieval-grounded and course-only, not a
general-knowledge chatbot; no generated diagrams/read-aloud (course-grounded tables are allowed); no attempt-time generation; no
content auto-commit).
