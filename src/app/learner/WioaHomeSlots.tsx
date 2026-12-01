'use client';

import { use } from 'react';
import Link from 'next/link';
import { Badge } from '@/components/ui';
import { Icon } from '@/components/icons';
import { WIOA_STATUS_LABEL } from '@/lib/wioa/status';
import type { WioaHomeData } from './wioa-home-data';

/** The two hero banners from the top of Home — split out of HomeView so they can suspend on
 * `wioaDataPromise` independently of the fast course/progress data around them. See
 * `src/app/learner/wioa-home-data.ts` for why this is a promise rather than resolved props. */
export function WioaHomeBanners({ promise }: { promise: Promise<WioaHomeData | null> }) {
  const data = use(promise);
  if (!data) return null;

  return (
    <>
      {data.pursuingWioaNotStarted && (
        <Link prefetch={false} href="/learner/funding" className="wioa-start-banner">
          <span className="wioa-start-banner-icon">
            <Icon name="briefcase" className="h-5 w-5" />
          </span>
          <span className="wioa-start-banner-txt">
            <strong>Your training funding application hasn&apos;t started yet</strong>
            <span>Step 1 of 3 — contact your local workforce office to begin.</span>
          </span>
          <span className="wioa-start-banner-cta">
            Start my application
            <Icon name="arrow-right" className="h-3.5 w-3.5" />
          </span>
        </Link>
      )}

      {data.pursuingWioaEligibleFundingAvailable && (
        <Link
          prefetch={false}
          href="/learner/funding#funding-section"
          className="wioa-start-banner wioa-start-banner--success"
        >
          <span className="wioa-start-banner-icon">
            <Icon name="check" className="h-5 w-5" />
          </span>
          <span className="wioa-start-banner-txt">
            <strong>You&apos;re approved for WIOA funding</strong>
            <span>Request funding for your course to get it unlocked.</span>
          </span>
          <span className="wioa-start-banner-cta">
            Request funding
            <Icon name="arrow-right" className="h-3.5 w-3.5" />
          </span>
        </Link>
      )}
    </>
  );
}

/** The right-rail "Funding status" card — same promise as `WioaHomeBanners` above, so resolving
 * one resolves both without paying the RLS query cost twice. */
export function WioaStatusPanel({ promise }: { promise: Promise<WioaHomeData | null> }) {
  const data = use(promise);
  const latestWioaCase = data?.latestWioaCase ?? null;

  return (
    <div
      className="lrn-side-panel"
      style={{
        background: latestWioaCase
          ? 'linear-gradient(135deg, #f0fdf4, #f7fffb)'
          : 'var(--surface-muted)',
        borderColor: latestWioaCase ? '#bbf7d0' : 'var(--nfcap-border)',
      }}
    >
      <div className="lrn-side-title">
        <h3 style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
          <Icon name="briefcase" className="h-3.5 w-3.5" />
          Funding status
        </h3>
        {latestWioaCase && <Badge tone="success">{WIOA_STATUS_LABEL[latestWioaCase.status]}</Badge>}
      </div>
      <div style={{ fontSize: 12.5, color: 'var(--ink-muted)', lineHeight: 1.5 }}>
        {latestWioaCase
          ? 'Your WIOA eligibility status.'
          : 'No WIOA funding case on file for your account.'}
      </div>
      <Link
        prefetch={false}
        href="/learner/funding"
        style={{
          fontSize: 12.5,
          color: 'var(--nfcap-accent)',
          fontWeight: 600,
          textDecoration: 'underline',
        }}
      >
        View funding details
      </Link>
    </div>
  );
}

/** Skeleton for `WioaStatusPanel`'s Suspense fallback — same card shape so the layout doesn't
 * jump when the real data streams in. */
export function WioaStatusPanelSkeleton() {
  return (
    <div className="lrn-side-panel" aria-hidden="true">
      <div className="lrn-side-title">
        <h3 style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
          <Icon name="briefcase" className="h-3.5 w-3.5" />
          Funding status
        </h3>
      </div>
      <div
        style={{
          height: 13,
          width: '70%',
          borderRadius: 4,
          background: 'var(--surface-muted)',
        }}
      />
    </div>
  );
}
