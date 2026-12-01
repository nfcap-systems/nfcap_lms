import { getLearnerProfile, getWioaCaseStatusForNav } from '@/lib/data/wioa';
import { wioaNavItem } from '@/lib/nav';
import { NavLinkItem } from './NavLinkItem';

/** The Funding nav item is conditional on LearnerProfile.fundingSource, which lives behind
 * src/lib/db/rls.ts's withRlsContext (its own comment documents ~1.7-2s baseline connection
 * latency in this environment). Kept as its own async component so src/app/learner/layout.tsx can
 * wrap just this in Suspense instead of blocking the whole header/shell on it. */
export async function WioaNavLink({ userId, role }: { userId: string; role: string }) {
  const profile = await getLearnerProfile({ userId, role }, userId);
  if (profile?.fundingSource !== 'WIOA_PENDING') return null;

  // Second round trip, deliberately only paid by learners who opted into WIOA (the branch above
  // already returned null for everyone else) — flags the same "hasn't started yet"/"now eligible"
  // states the Home hero banner shows, so a learner who navigates away from Home before acting
  // still sees it. Deliberately the simple status === 'WIOA_ELIGIBLE' rule, not Home's fuller
  // "any restricted course still unrequested" check — this component stays a single Suspense-
  // isolated round trip rather than adding the courses + funding-requests queries that check would
  // need on every learner page load (docs/plans/demo-4-eligible-learner-notice-kickoff.md, eng
  // review 2026-11-29). A rare false-positive here (badge stays lit after the learner has already
  // requested funding for every available course) is an accepted tradeoff; Home and the Funding
  // page are the fully-correct, authoritative surfaces.
  const status = await getWioaCaseStatusForNav({ userId, role }, userId);
  const badge = status === null || status === 'WIOA_ELIGIBLE' ? 1 : undefined;
  return (
    <NavLinkItem
      href={wioaNavItem.href}
      label={wioaNavItem.label}
      icon={wioaNavItem.icon}
      badge={badge}
    />
  );
}
