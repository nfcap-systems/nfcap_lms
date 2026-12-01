'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/cn';
import { isNavItemActive } from '@/lib/nav';
import { Icon, type IconName } from '@/components/icons';

/** A single top-nav link with its own active-state check, so a nav item can be rendered from an
 * async Server Component (which has no usePathname) without losing the 'on' highlight class. */
export function NavLinkItem({
  href,
  label,
  icon,
  badge,
}: {
  href: string;
  label: string;
  /** Matches the other `.toplink` items' icons (2026-12-01) — this was the one nav item (Funding,
   * rendered via `extraNavSlot`/`WioaNavLink`) still text-only after the rest of the desktop nav
   * strip got icons added. Optional only so a hypothetical future caller without a nav-list icon
   * doesn't break; every real caller today has one. */
  icon?: IconName;
  /** A small count badge (e.g. "action needed" on Funding) — omit for no badge. */
  badge?: number;
}) {
  const pathname = usePathname();
  const active = isNavItemActive(pathname, href);
  return (
    <Link
      prefetch={false}
      href={href}
      aria-current={active ? 'page' : undefined}
      className={cn('toplink', active && 'on')}
    >
      {icon && <Icon name={icon} />}
      {label}
      {badge !== undefined && (
        <span className="toplink-badge" aria-label={`${badge} action needed`}>
          {badge}
        </span>
      )}
    </Link>
  );
}
