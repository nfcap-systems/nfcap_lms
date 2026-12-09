# Client input tracking + applicant-screening question (2026-12-07)

Not yet sent to client. Planning only, no code changes.

## 9 original open items

- **Closed:** workforce board/ZIP coverage (client has it in sheets); email sending domain (client has DNS access for Resend)
- **Partially closed:** course structure — client provided `Course_Schedule_NFCAP_Tile Setter - Sheet1.pdf` (module→lesson names + hours, one trade only). ETPL program ID/provider ID mapping per course is explicitly deferred/skipped, not currently being pursued. See item #2 in "Still open" below — this doc only covers the schedule shell, not the actual content the schema needs.
- **Closed (self-service, not client input):** WIOA document requirements per board.
  `WioaDocumentRequirement` is keyed to `workforceBoardId`, supports conditional requirements
  (e.g. EDD Award Letter only when `unemploymentInsuranceStatus` applies) and one-off mid-case
  asks, and ships a real admin UI
  (`src/app/admin/wioa/document-requirements/DocumentRequirementsAdminView.tsx`) — Admin/
  Coordinator can set and edit each board's checklist themselves, no client answer or code
  change needed. Checked 2026-12-08.
- **Still open — exact input needed from the client for each:**
  1. **Screening-tracking question.** Track the readiness scorecard result in-system, or keep it
     informal (staff just doesn't send outreach to someone who didn't pass)? See "Applicant-
     screening side investigation" below for full context. Nothing should be built until this is
     answered.
  2. **Course schedules AND content for remaining trades — and the rest of the content shape
     even for Tile Setter.** What we have (`Course_Schedule_NFCAP_Tile Setter - Sheet1.pdf`) is
     only the schedule shell: module (`Section`) → lesson (`Lesson`) names and hours. That is not
     enough to build a course on its own — checked the schema (`prisma/schema.prisma`) for the
     full shape a course actually needs, and none of the rest of it exists yet for any trade,
     including Tile Setter:
     - **Lesson content itself** — the real text/bullet-list/image/video body per lesson
       (`ContentBlock`), not just the lesson title and a duration in minutes.
     - **Quiz questions** — prompt, answer options, and the correct answer per question
       (`QuizQuestion`/`Assessment`), plus whether there's a pass threshold, a max-attempts cap,
       or a randomized subset per attempt (all currently just engineering defaults, same category
       of gap as the policy thresholds further down).
     - **Evidence prompt wording** — the course-level instruction text shown to the learner for
       what to submit as evidence (`Course.evidencePrompt`).
     - Assessment criteria (the per-criterion Met/Not-Met checklist) is tracked separately as the
       next item — don't fold it back in here.
     Same module-schedule PDF, plus lesson content + quiz Q&A + evidence prompt text, needed per
     trade. Worth double-checking with the client whether anything else is missing once this list
     is in front of them — this was derived from the schema, not from a full content audit.
  3. **Assessment criteria for certification.** Per course, the list of real per-criterion
     Met/Not-Met checkpoints (and which are `mandatoryForCertification`) to replace the 2
     `[PLACEHOLDER]` rows every course ships with (`prisma/seed.ts`). This is NFCAP's trade
     experts' content, not ours to author — needs working sessions with them, one trade at a
     time (Phase 3 feature #5).
  4. **WIOA eligibility self-check questions.** Found 2026-12-08 cross-checking the schema — a
     real gap, not previously on this list. `EligibilityQuestion` (learner-facing WIOA self-check,
     `EligibilityCheckView`) needs 4 questions per the design board
     (`LRN10b-EligibilitySelfCheck`, "Question 2 of 4"); only 1 exists
     (`prisma/seed.ts:572-594`), seeded idempotently so a real set can replace it without a
     migration. Same category as certification criteria — this is WIOA compliance-screening
     language, not something engineering should invent.
  5. **Operating states.** The actual list of US states NFCAP funds/operates apprenticeships in —
     affects what the system should accept/validate, currently unconstrained.
  6. **Branding/legal content.** Three separate things, not all certificate-specific — corrected
     2026-12-08, an earlier pass in this doc wrongly said "no logo":
     - **Logo** — `public/nfcap-logo.png` already exists and is wired into login, signup,
       password-reset, and the learner header/sidebar. Not missing. Open question is only
       whether this file is NFCAP's actual approved logo or an engineering placeholder — not
       verified either way, ask the client to confirm rather than assuming.
     - **Certificate wording** — this one is certificate-specific
       (`CertificateDocument.tsx`): generic placeholder text, not NFCAP's reviewed/approved
       certificate copy.
     - **WIOA/EEO notice text** — not certificate-specific at all; this is the legally-required
       Equal Opportunity notice for WIOA-funded programs, which belongs on WIOA-facing pages
       (signup, funding) and doesn't exist anywhere in `src/` yet.

- **Corrected 2026-12-08, cross-checked against `docs/wioa/WIOA_Eligibility_Matching_App_
  Developer_Specification.pdf`:** 2 of the 3 "policy thresholds" aren't engineering guesses after
  all — Section 18 of that spec ("Automation & Follow-Up Rules") literally specifies "No response
  3 business days after initial email" and "Documents pending for 5 days," both of which match
  the code (`src/lib/wioa/follow-up.ts:71`/`:76`) exactly. Only the stalled-case 14-day
  (`src/lib/data/stalledCases.ts:15`) and stale-contact 180-day (`BoardDetailView.tsx:58`)
  thresholds are genuinely unspecified anywhere — those two stay in the "skipped, not blocking"
  bucket below; the 3-day/5-day ones are closed, not skipped, since the spec already answers them.
  Also checked: the spec's `eligibility_requirements`/document checklist (Section 8) matches what
  `WioaDocumentRequirement` already builds — doesn't change that item's closed status. The spec
  does NOT contain the actual WIOA eligibility self-check question text (item #4 above) — it only
  describes the eligibility-tracking data shape, not question wording — so #4 stays open.

- **Skipped for now, not blocking (FYI only, not sent to client as a question):**
  - The 2 remaining unspecified thresholds — stalled-case flag at 14 days no contact
    (`src/lib/data/stalledCases.ts:15`) and stale-contact flag at 180 days
    (`BoardDetailView.tsx:58`). Both hardcoded constants, not wired through config/admin UI, so
    changing them later is a one-line edit. Low-stakes (staff dashboard timing only, no
    compliance/correctness impact) — decided 2026-12-08 not worth blocking on client sign-off;
    revisit only if the client raises it unprompted.
  - Automation behavior (turning on the WIOA follow-up notification cron,
    `runWioaFollowUpNotificationSweep` in `src/lib/actions/wioa-notifications.ts`, currently
    disabled at `.github/workflows/wioa-follow-up-notifications.yml`). Both the dashboard-only
    queue and the real-notification code already exist; the only open thing is a single on/off
    switch, which is our call to flip, not something that needs a client answer first — decided
    2026-12-08.

## Applicant-screening side investigation

Client sent `Scoring sheet for Wood Flooring Specialist - Scoring reference.pdf` thinking it was
the certification criteria. It's actually a pre-admission readiness/tryout scorecard (1-5 rated,
weighted %, decides whether to admit someone into the apprenticeship) — not the per-criterion
Met/Not-Met certification checklist the system needs (still unbuilt/placeholder, see
`docs/build/PHASE_3_PROGRESS.md` feature #5).

**Concept sketch (not built):**
- Confirmed via code (`src/lib/actions/wioa.ts`'s `sendWioaOutreach`) that `WioaCase` is only
  created when staff manually sends the first outreach email, not automatically at signup — even
  though `trainingApprenticeshipInterest` is captured at signup
  (`prisma/schema.prisma:446`). Gives a natural gap: staff could screen before deciding to send
  outreach, with no system changes needed to signup or the funding pipeline.
- If tracked in-system (not decided): new `ScreeningAssessment` table (6 weighted categories
  matching the PDF), a staff entry screen, new precondition on sending outreach / opening a WIOA
  case — NOT on course unlock (`CourseUnlock`/`Course.access`,
  `prisma/schema.prisma:892`/`:65`), since funding and certification are separate concepts from
  readiness screening.

**Open question, unresolved:** does NFCAP want this screening result recorded in-system, or is
"staff just doesn't send outreach to someone who didn't pass" sufficient as-is (fully informal,
like today)? Nothing should be built until this is answered — it may well be "no, keep it
informal."

## Next step

Decide whether to send the consolidated open-items list to the client now, and/or get their
answer on the screening-tracking question, before any schema/code work starts.
