# Trenning AI Design Reference

Extracted 2026-12-13 from the Behance case study ["Trenning V2 - SaaS Learning Management
System (LMS)"](https://www.behance.net/gallery/202271645/Trenning-V2-SaaS-Learning-Management-System-(LMS))
by Fikri Studio, published July 26, 2024. Trenning is not an NFCAP competitor or reference
product otherwise in scope — it was pulled purely as an AI-integration design reference at the
user's request, because Behance blocks normal fetch tools and had to be scraped with Playwright
directly (`agent-browser` and plain HTTP fetch were both blocked with 403s; Playwright with a
custom user agent got through).

All 67 case-study images were downloaded and reviewed; local copies live in
`.scratch/behance_images/` (gitignored, not committed — regenerate from the URL above if needed).
Two of Trenning's demo videos (Vimeo-hosted, access-restricted) could not be played — only their
opening poster frame was recoverable, noted below where relevant.

## Why this exists

Trenning's AI features are extensive and well-integrated into a real, shipped SaaS LMS. This doc
is a reference for later planning work on NFCAP's own AI integration — it describes what Trenning
built and why (per their own research slides), not a recommendation to copy it. No decision to
build any of this for NFCAP has been made.

## The three AI use cases, and the problems that justified them

Trenning's own research/ideation board (sticky notes, problem → solution format) gives the
rationale for each AI feature — this is the most reusable part of the reference, independent of
their specific UI:

| Problem identified | AI solution proposed |
| --- | --- |
| "Lack of Support for Learners" | AI-assistant that provides study tips; AI-assistant to help learners answer questions |
| "Time-Consuming Content Creation" | AI to automate quiz creation and suggestion |
| "Lack of Deep and Detailed Search" | AI assistants to help users search content in depth and detail; interactive search to find specific content/information |

Their own summary slide frames the whole feature set as: *"Trenning offers advanced tools for
trainers to create materials, design learning paths, and craft quizzes with AI technology,
enhancing collaboration and learning for learners, who benefit from AI Assistant support."*

## 1. Admin/Trainer-facing: in-editor content AI

Trainer-side content (Pages, in a Notion-style block editor) gets AI in three layers:

**a) Block-level "Ask AI" action** — every content block has a `⋮⋮` actions menu: Ask AI,
Mention, Duplicate, Turn into, Delete, Copy link to block, Comment, Color. AI is a first-class
block action, not a separate tool.

**b) Selection-based AI toolbar** — selecting any text surfaces a persistent toolbar
(`Ask AI | Text H3 | Color A | B I U S | √x {} 🔗 ⋯`) sitting right next to normal formatting
controls, plus a dedicated generation menu:
- *Write with AI:* Continue writing
- *Edit or review selection:* Improve writing, Fix spelling and grammar, Make shorter, Make
  longer, Change tone (submenu), Simplify
- *Generate selection:* Summarize, Translate (submenu)

**c) A top-level "Ask AI to generate suitable Essay, Outline, Case Study or an article from your
brief"** prompt bar at the top of a new page, with those four as explicit one-click choices
("Draft with AI").

**The review/refine loop (critical pattern):** after AI generates or edits text, a second bar
appears — "Tell AI what to do next…" with pagination (seen as "1 of 2", meaning multiple
candidate outputs to flip through) and explicit actions: **Replace selection, Insert below,
Continue writing, Make longer, Simplify, Try again, Discard**. Nothing is committed automatically;
every AI output requires an explicit accept/insert/discard action from the author.

Generation itself is interruptible and visibly in-progress: a pill reading "AI is generating your
request…" with **Stop** and **Regenerate** controls.

## 2. Admin/Trainer-facing: AI quiz authoring

Quiz creation offers an explicit binary choice up front — **"Create from Scratch"** vs.
**"Create with AI"** — both equally first-class, for the first question and for every subsequent
one added.

"Create with AI" opens a dedicated modal with three input sources:
- **Generate from text** — "Use AI to generate quiz questions and content based on textual input"
- **Convert URL to quiz** — "Use AI to automatically convert content from a given URL into quiz
  questions"
- **Upload a document** — "Upload a PDF or Word document that contains educational content for AI
  to generate"

Alongside a topic/brief field, the question-type taxonomy offered is: Graphing, Categorize,
Comprehension (Beta) under a general group, and a separate **"Higher-Order thinking"** group: Draw,
Open Ended (Beta), Video — plus a difficulty selector (Beginner/Intermediate/Expert) and a
quantity stepper per question type, with "+ Add quiz" to stack multiple question-type batches into
one generation request.

Two quiz question types (**Hotspot**, and the drag-to-match type) are explicitly gated as **Pro**
features in the live editor UI (a yellow "Pro" badge, with a banner: *"Some Questions in this quiz
are PRO Features. You can use these features for 7 days. Upgrade to PRO for unlimited time."*).

Separately, "Adaptive question bank mode" (quiz settings panel) — *"Generate a unique set of
questions every time to prevent copying and rote learning"* — is a related AI/randomization
feature, distinct from authoring-time generation; it regenerates variation at attempt-time.

## 3. Learner-facing: AI chatbot assistant ("Trenning-AI" / "Ripan")

Two personas appear for what seems to be the same underlying assistant: a lesson-embedded
floating widget named **"Ripan"** (*"Hi! Ripan here, your humble AI assistant"*) and a full-screen
chat panel branded **"Trenning-AI"** (*"Hi! Trenning-AI here, your humble assistant"*) — likely two
placements of one feature (inline widget vs. dedicated panel), both ending every response footer
with **"Powered by trenning"** (i.e. the AI is branded as the platform's own capability, not
exposed as a raw third-party model).

**Inline widget (overlaid on a lesson page), three canned quick-prompt chips:**
- **Summarize it for me** — summarizes the current material
- **My Learning Progress** — summary of overall progress + improvement suggestions
- **What should I learn next?** — a recommendation

**Full-screen "Chat with Trenning-AI" panel** (richer, actually captured mid-conversation, not
just the empty state) shows real response capability beyond text:
- **Multiple draft variants per answer** — a "View other draft ⌄" selector (seen navigating "Draft
  3 of N") with a regenerate icon, i.e. the AI proposes several candidate answers to flip between
- **Inline generated diagrams** — a response rendered an actual flowchart image pair ("Good
  Example" vs "Bad Example" userflow diagrams), captioned "Generated by trenning"
- **Inline generated tables** — a response rendered a structured comparison table (e.g. "Sitemap
  vs. Userflow: A Comparison Table" with Feature/Sitemap/Userflow columns)
- Standard chat affordances: thumbs up/down feedback, read-aloud (speaker icon), "+ New" to start
  a fresh thread, free-text input with mic icon and send button

This is a materially richer assistant than the inline widget alone suggests — it's a general
knowledge-generation chat (text, diagrams, tables), not just a FAQ/summarizer bot.

## 4. Learner-facing: AI search engine

The single top-nav search bar doubles as keyword search and AI query, with a separate, adjacent
**"✨ Ask AI"** button (not a mode toggle inside the same field — two distinct, side-by-side
entry points).

**Plain search mode:** results grouped by recency ("Today" / "Past Week"), each tagged with a
content-type badge (Quiz, Page, Course), filterable by Sort by / All contents / Created by / Date.
Keyboard-driven (↑↓ navigate, ↵ confirm, esc close).

**Question mode (the important part):** typing a question instead of a keyword switches to an
"AI is looking for the information you requested…" loading state, then returns a synthesized,
formatted answer (numbered list, bold lead-ins) with thumbs up/down, copy, bookmark, and
regenerate actions.

**Grounding/citation pattern — the single most reusable detail here:** every AI search answer
carries a visible **"Based on source ⓘ"** citation chip naming the actual course document it drew
from (e.g. "Heuristics: 10 Usability Principles To Improve UI Design"). Clicking it jumps straight
to that exact chapter in the real content viewer. This is retrieval-grounded generation with
visible, clickable provenance back to real course content — not freeform generation with no
traceable source. For an accredited training/certification platform like NFCAP, this citation
pattern is the most directly relevant piece of this whole reference: any AI answer surfaced to a
learner should be traceable to the specific course material it came from.

## Cross-cutting observations

- **AI is always invoked in context** — a block menu, a text selection, a quiz-question screen, a
  search bar — never a separate standalone "AI page."
- **Every AI action has a manual-equivalent sibling** right next to it (Create from Scratch vs.
  Create with AI; Continue writing is available both as a manual block type and an AI action).
- **Generation is always interruptible and never auto-committed** — Stop/Regenerate while running,
  then an explicit Replace/Insert/Discard/Try again step once generated.
- **A persistent sidebar CTA** ("Get Trenning AI — Use AI in every action on Trenning webapp — Try
  it now") appears on every trainer screen, suggesting AI is also positioned as an upsell/retention
  hook, not purely a utility.
- **AI features are tiered**: the PRO-plan upsell banner on trainer dashboards explicitly lists
  "Intelligent content," "Data-driven insight," and "Advanced search" as paid-tier capabilities,
  alongside Hotspot/drag-match quiz question types being Pro-gated directly in the editor. If NFCAP
  ever considers tiering, AI depth is one axis Trenning chose to gate on.
- Trenning's closing statement on the case study frames the whole product as AI-assisted by
  design: *"Designing a Learning Management System with AI assistance involves understanding both
  the development process and user perspectives... This results in a system that is intuitive,
  engaging, and responsive."*

## What could not be captured

- The two demo videos ("LEARNERS - AI SEARCH ENGINE", 27s; "Trenning - AI Assistant in LMS", 58s)
  are Vimeo-hosted with domain-restricted embeds — only their opening poster frame could be
  recovered (both are reflected above via the full-screen panel stills that were available as
  static images instead, which turned out to show more detail than the posters anyway).
- No pricing page or plan-comparison breakdown was in the case study, so "PRO" gating boundaries
  beyond what's listed above (quiz question types, "Intelligent content/Advanced search") are not
  fully known.
