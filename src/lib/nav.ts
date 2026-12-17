import type { IconName } from '@/components/icons';

export type NavItem = {
  label: string;
  href: string;
  icon: IconName;
  /** Section header rendered above this entry when it differs from the previous entry's
   * section — matches the design canvas's Sidebar.dc.html `.navgroup` labels (e.g. "Learning &
   * curriculum", "System"). Optional: a nav with no sections just renders flat. */
  section?: string;
};

export type NavGroup = {
  label: string;
  icon: IconName;
  children: NavItem[];
  section?: string;
};

export type NavEntry = NavItem | NavGroup;

export function isNavGroup(entry: NavEntry): entry is NavGroup {
  return 'children' in entry;
}

export type Role = 'learner' | 'admin' | 'partner' | 'coordinator';

export const ROLE_LABEL: Record<Role, string> = {
  learner: 'Learner',
  admin: 'Admin',
  partner: 'Partner Staff',
  coordinator: 'WIOA Coordinator',
};

// Order matches the design canvas's LearnerHeader.dc.html nav strip exactly (Home, My Learning,
// Course Catalog, Portfolio, Certificates, Funding) — not an arbitrary IA choice. "Calendar" was
// added after that board (docs/plans/learner-calendar-kickoff.md), between Course Catalog and
// Portfolio.
export const learnerNav: NavItem[] = [
  { label: 'Home', href: '/learner', icon: 'home' },
  { label: 'My Learning', href: '/learner/my-learning', icon: 'book' },
  { label: 'Course Catalog', href: '/learner/explore', icon: 'compass' },
  { label: 'Calendar', href: '/learner/calendar', icon: 'calendar' },
  { label: 'Portfolio', href: '/learner/portfolio', icon: 'briefcase' },
  { label: 'Certificates', href: '/learner/certificates', icon: 'award' },
];

// Shown only when the learner's fundingSource is WIOA_PENDING (docs/wioa/WIOA_INTEGRATION_PLAN.md
// Section 4/7 — fundingSource is a routing/UX signal, this is its one nav-visibility effect).
export const wioaNavItem: NavItem = { label: 'Funding', href: '/learner/funding', icon: 'map-pin' };

// Section labels and grouping match the design canvas's Sidebar.dc.html ("Dashboards" /
// "Learning & curriculum" / "Review & cohorts" / "Funding (WIOA)" / "System").
export const adminNav: NavEntry[] = [
  { label: 'Dashboard', href: '/admin', icon: 'grid', section: 'Dashboards' },
  { label: 'Courses', href: '/admin/courses', icon: 'layers', section: 'Learning & curriculum' },
  { label: 'Pathway', href: '/admin/pathway', icon: 'compass' },
  { label: 'Quiz Bank', href: '/admin/quiz-bank', icon: 'list' },
  { label: 'Review Queue', href: '/admin/reviews', icon: 'check', section: 'Review & cohorts' },
  { label: 'Learners', href: '/admin/learners', icon: 'users' },
  { label: 'Cohorts', href: '/admin/cohorts', icon: 'users' },
  { label: 'Attendance', href: '/admin/attendance', icon: 'clipboard' },
  // WIOA case operations moved to /coordinator and /partner (docs/build/WIOA_BUILD_WORKFLOW.md
  // Phase 3, retiring the Phase 2 /admin/wioa stopgap) — Admin keeps only the reference-data CRUD
  // that has no other owner (workforce boards/contacts, document requirements).
  {
    label: 'WIOA',
    icon: 'map-pin',
    section: 'Funding (WIOA)',
    children: [
      { label: 'Boards', href: '/admin/wioa/boards', icon: 'map-pin' },
      { label: 'Documents', href: '/admin/wioa/document-requirements', icon: 'clipboard' },
      { label: 'Email Template', href: '/admin/wioa/email-template', icon: 'mail' },
      { label: 'Reports', href: '/admin/wioa/reports', icon: 'bar-chart' },
    ],
  },
  { label: 'Announcements', href: '/admin/announcements', icon: 'bell', section: 'System' },
  { label: 'Data Import/Export', href: '/admin/data-io', icon: 'upload' },
  { label: 'Audit Log', href: '/admin/audit', icon: 'lock' },
  { label: 'Roles', href: '/admin/roles', icon: 'user' },
];

// Partner Staff: scoped to their own assigned cases only, no funding visibility
// (WIOA_INTEGRATION_PLAN.md Section 5a — confirmed, not open).
export const partnerNav: NavItem[] = [
  { label: 'My Cases', href: '/partner', icon: 'clipboard' },
  { label: 'Reports', href: '/partner/reports', icon: 'bar-chart' },
];

// WIOA Coordinator: sees every case plus funding requests/authorizations end to end
// (WIOA_INTEGRATION_PLAN.md Section 5a) — funding section is a placeholder until Phase 4.
export const coordinatorNav: NavItem[] = [
  { label: 'All Cases', href: '/coordinator', icon: 'clipboard' },
  { label: 'Stalled Cases', href: '/coordinator/stalled', icon: 'alert-circle' },
  { label: 'Reports', href: '/coordinator/reports', icon: 'bar-chart' },
];

// `/coordinator/[caseId]` and `/partner/[caseId]` are case-detail drill-downs from "All Cases"/
// "My Cases" with no nav entry of their own — these are their roots' only *reserved* first path
// segments, each with its own distinct nav item that must keep winning over the root's match.
// Keyed by root href; a root not listed here has no reserved segments.
const RESERVED_FIRST_SEGMENTS: Record<string, string[]> = {
  '/coordinator': ['stalled', 'reports', 'account'],
  '/partner': ['reports', 'account'],
};

export function isNavItemActive(pathname: string, href: string): boolean {
  // `/learner` (Home) and `/admin` (Dashboard) are true dashboard roots with their own sibling
  // sections (`/learner/my-learning`, `/admin/courses`, …) — an exact match only, or every sibling
  // page would also light up "Home"/"Dashboard" via the startsWith fallback below.
  if (href === '/learner' || href === '/admin') {
    return pathname === href;
  }

  // `/coordinator` (All Cases) and `/partner` (My Cases) are a third shape — list pages whose only
  // sub-routes are their own detail drill-downs (`/coordinator/[caseId]`), not separate sibling
  // sections. The old exact-match rule was wrong here: opening a case from "All Cases" left the
  // sidebar with nothing highlighted, because the one item that should still read as "you're in
  // this section" was excluded from the normal startsWith rule every other nav item gets (found
  // 2026-12-01). But a plain startsWith is wrong too — `/coordinator/stalled` and
  // `/coordinator/reports` are real siblings with their own nav entries, and `/coordinator` is a
  // prefix of both, which would highlight "All Cases" alongside them. Excluding those reserved
  // first segments keeps the case-detail drill-down matching "All Cases" without also matching its
  // actual siblings.
  const reserved = RESERVED_FIRST_SEGMENTS[href];
  if (reserved) {
    if (pathname === href) return true;
    const rest = pathname.startsWith(`${href}/`) ? pathname.slice(href.length + 1) : null;
    if (rest === null) return false;
    const firstSegment = rest.split('/')[0];
    return !reserved.includes(firstSegment);
  }

  return pathname === href || pathname.startsWith(`${href}/`);
}

export function isNavGroupActive(pathname: string, group: NavGroup): boolean {
  return group.children.some((child) => isNavItemActive(pathname, child.href));
}

export function getActiveNavLabel(
  pathname: string,
  navItems: NavEntry[],
  fallback: string,
): string {
  for (const entry of navItems) {
    if (isNavGroup(entry)) {
      const child = [...entry.children]
        .sort((a, b) => b.href.length - a.href.length)
        .find((item) => isNavItemActive(pathname, item.href));
      if (child) return `${entry.label} ${child.label}`;
    } else if (isNavItemActive(pathname, entry.href)) {
      return entry.label;
    }
  }
  return fallback;
}
