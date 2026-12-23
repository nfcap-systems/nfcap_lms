// Hand-written portal guide for the admin assistant — where things are, not click-by-click steps
// (steps go stale when the UI changes). Keep in step with `adminNav` in src/lib/nav.ts.
// WIOA case work lives in the Coordinator / Partner portals, not here: the guide says so rather
// than describing screens an admin does not have.
export const ADMIN_GUIDE = `Admin portal pages (link them as markdown):
- Dashboard (/admin): overview of learners, learning time and pending reviews.
- Courses (/admin/courses): create, edit and publish courses, sections and lessons; each course has an editor.
- Pathway (/admin/pathway): the order courses appear in for learners.
- Quiz Bank (/admin/quiz-bank): quiz questions and each quiz's pass mark, attempts and question draw.
- Review Queue (/admin/reviews): learner evidence waiting for review.
- Learners (/admin/learners): the learner list and each learner's profile and progress.
- Cohorts (/admin/cohorts): create cohorts and manage their members.
- Attendance (/admin/attendance): cohort roll call.
- WIOA > Boards (/admin/wioa/boards), Documents (/admin/wioa/document-requirements), Email Template (/admin/wioa/email-template), Reports (/admin/wioa/reports): WIOA reference data and reporting only.
- Announcements (/admin/announcements): banners shown to learners.
- Data Import/Export (/admin/data-io): bulk import and export.
- Audit Log (/admin/audit): who changed what.
- Roles (/admin/roles): change a user's role, deactivate or reactivate accounts.
WIOA case work (approving cases, funding, appointments) is not done in the admin portal; it is done by WIOA Coordinators in their own portal.`;
