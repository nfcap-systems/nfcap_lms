# Docs

Reference material for the NFCAP LMS prototype. Code comments across `src/` and
`prisma/` link to these files by their repo-relative path (`docs/<folder>/<file>`).

**New to this project?** Start with `HANDOFF.md` — it's the single onboarding entry point and
links out to everything below in the order you should read it.

| File | Purpose |
| --- | --- |
| `HANDOFF.md` | Project handoff / onboarding doc — read this first. |

## product/

| File | Purpose |
| --- | --- |
| `product/PRODUCT_CONTEXT.md` | Source of truth for product scope, roles, and feature decisions. |
| `product/NFCAP_SITE.md` | Notes on NFCAP's real (unfinished) marketing site — reference only. |

## design/

| File | Purpose |
| --- | --- |
| `design/NFCAP_DESIGN_SYSTEM.md` | **Dropped as of 2026-11-18** — kept only for its WCAG contrast math, the dual-tone focus-ring technique, and the four course-card states. The real source of truth is the mockup canvas's `FND` boards and `project/nfcap.css`; see `docs/HANDOFF.md` §0. |
| `design/NFCAP_DESIGN_TOKENS.md` | **Stale, superseded** — brand palette/typography scraped from nfcap.org before the real logo was found. Historical reference only (asset URLs, how the placeholder site looked). |

## build/

| File | Purpose |
| --- | --- |
| `build/BUILD_WORKFLOW.md` | General phase plan for the LMS build (historical record of the prototype build). |
| `build/WIOA_BUILD_WORKFLOW.md` | Phase plan + closed decisions for the WIOA funding module. |
| `build/CURRICULUM_BUILDER_REDESIGN_PLAN.md` | Master-detail curriculum editor + block content redesign. |
| `build/PERFORMANCE_PLAN.md` | Performance findings (F1–F9) mapped onto the client scope plan's phases. Read with `client/NFCAP_LMS_Production_Scope_Summary_Client.md`. |

## client/

The approved production build plan. Client-facing — figures and phases here are committed.

| File | Purpose |
| --- | --- |
| `client/NFCAP_LMS_Production_Scope_Summary_Client.md` | **The build plan** — 65 features, 9 phases, ~1,431h. Source of truth for scope and order. |
| `client/NFCAP_LMS_Feature_Detail_Client.md` | Per-feature detail appendix behind that plan. |

## wioa/

| File | Purpose |
| --- | --- |
| `wioa/WIOA_INTEGRATION_PLAN.md` | How the WIOA spec integrates with the LMS — source of truth for the module's shape. |
| `wioa/WIOA_Eligibility_Matching_App_Developer_Specification.pdf` | Original developer spec (source requirements). |
| `wioa/WIOA_REFERENCE_VISUAL.md` | Verbatim transcription of the process-flow infographic. |
| `wioa/wioa-funding-process-flow.png` | The infographic itself (not authored by NFCAP or by us). |
