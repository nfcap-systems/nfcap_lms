import Link from 'next/link';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { getWioaCaseDetail } from '@/lib/data/wioa';
import { requireCoordinator } from '@/lib/actions/guard';
import { WIOA_STATUS_LABEL } from '@/lib/wioa/status';

const fmt = (d: Date | string) =>
  new Date(d).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });

/** Full activity list for a case — the case page's rail only shows the latest few. */
export default async function CaseActivityPage({
  params,
}: {
  params: Promise<{ caseId: string }>;
}) {
  await connection();
  const coordinator = await requireCoordinator();
  const { caseId } = await params;
  const c = await getWioaCaseDetail({ userId: coordinator.id, role: 'WIOA_COORDINATOR' }, caseId);
  if (!c) notFound();

  const items = [...c.statusHistory].reverse().map((h) => ({
    message: `Moved to ${WIOA_STATUS_LABEL[h.status]}`,
    by: h.changedByName,
    at: fmt(h.changedAt),
  }));
  if (c.etplInterestDeclaredAt) {
    items.push({ message: 'ETPL interest declared', by: '—', at: fmt(c.etplInterestDeclaredAt) });
  }

  return (
    <div style={{ maxWidth: 720, margin: '0 auto', padding: '8px 4px 40px' }}>
      <Link href={`/coordinator/${caseId}`} style={{ color: 'var(--ink-muted)', fontSize: 13 }}>
        ← Back to case
      </Link>
      <h1 style={{ fontSize: 22, fontWeight: 700, margin: '8px 0 16px' }}>
        Activity · {c.learnerName}
      </h1>
      {items.map((a, i) => (
        <div
          key={i}
          style={{
            padding: '10px 0',
            borderTop: i === 0 ? 'none' : '1px solid var(--nfcap-border)',
          }}
        >
          <div style={{ color: 'var(--ink)' }}>{a.message}</div>
          <div style={{ fontSize: 12, color: 'var(--ink-muted)', marginTop: 2 }}>
            by {a.by} · {a.at}
          </div>
        </div>
      ))}
    </div>
  );
}
