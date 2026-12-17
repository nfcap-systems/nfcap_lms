import type { ReactNode } from 'react';

export function EmptyState({
  illustration,
  title,
  description,
  actions,
  padding = '56px 24px',
}: {
  illustration: string;
  title: string;
  description: ReactNode;
  actions?: ReactNode;
  padding?: string;
}) {
  return (
    <div
      style={{
        background: 'var(--surface)',
        border: '1px solid var(--nfcap-border)',
        borderRadius: 'var(--nfcap-radius-lg)',
        boxShadow: 'var(--nfcap-shadow-sm)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        textAlign: 'center',
        gap: 18,
        padding,
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- decorative unDraw SVG; next/image needs dangerouslyAllowSVG for local svg optimization, not worth it for a static illustration */}
      <img src={illustration} alt="" width={200} height={120} style={{ height: 'auto' }} />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxWidth: 430 }}>
        <b style={{ fontSize: 19, fontFamily: 'var(--font-display)', color: 'var(--ink)' }}>
          {title}
        </b>
        <div style={{ fontSize: 13.5, color: 'var(--ink-muted)', lineHeight: 1.6 }}>
          {description}
        </div>
      </div>
      {actions}
    </div>
  );
}
