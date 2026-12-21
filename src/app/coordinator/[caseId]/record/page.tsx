import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { getWioaCaseDetail } from '@/lib/data/wioa';
import { getLearnerProgressMap } from '@/lib/data/progress';
import { getCourseBySlug } from '@/lib/data/courses';
import { requireCoordinator } from '@/lib/actions/guard';
import { logAuditEvent } from '@/lib/actions/audit';
import { WIOA_FUNDING_STATUS_LABEL, WIOA_STATUS_LABEL } from '@/lib/wioa/status';
import { formatTimeSpent } from '@/lib/format-time-spent';
import { PrintButton } from './PrintButton';

const fmt = (d: Date | string | null | undefined) =>
  d
    ? new Date(d).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' })
    : '—';
const money = (n: number | null | undefined) => (n == null ? '—' : `$${n.toLocaleString('en-US')}`);
const words = (s: string | null | undefined) =>
  s ? s.toLowerCase().replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase()) : '—';

/** Printable case record for a workforce board (proof of enrollment, attendance/progress and
 * funding milestones). Coordinator-only — includes funding amounts, which Partner Staff must not
 * see (docs/wioa/WIOA_INTEGRATION_PLAN.md §5a). Internal staff NOTEs are left out on purpose.
 * Opening the page is the export, so it is audit-logged here. */
export default async function CaseRecordPage({ params }: { params: Promise<{ caseId: string }> }) {
  await connection();
  const coordinator = await requireCoordinator();
  const { caseId } = await params;
  const c = await getWioaCaseDetail({ userId: coordinator.id, role: 'WIOA_COORDINATOR' }, caseId, {
    includeFunding: true,
  });
  if (!c) notFound();

  await logAuditEvent({
    actor: coordinator,
    action: 'wioa.case_record_exported',
    targetType: 'WioaCase',
    targetId: caseId,
  });

  const progress = await getLearnerProgressMap(c.learnerId);
  const funding = c.fundingRequests ?? [];
  const courses = await Promise.all(funding.map((f) => getCourseBySlug(f.courseId)));

  const events = [
    ...[...c.statusHistory].map((h) => ({
      at: h.changedAt,
      what: `Eligibility: ${WIOA_STATUS_LABEL[h.status]}`,
      by: h.changedByName,
    })),
    ...funding.flatMap((f) =>
      f.fundingStatusHistory.map((h) => ({
        at: h.changedAt,
        what: `Funding (${f.courseTitle}): ${WIOA_FUNDING_STATUS_LABEL[h.status]}`,
        by: '',
      })),
    ),
    ...c.appointments.map((a) => ({
      at: a.scheduledAt,
      what: `${words(a.type)} appointment${a.completedAt ? ' (completed)' : ''}`,
      by: '',
    })),
    ...c.communications
      .filter((m) => m.channel !== 'NOTE')
      .map((m) => ({
        at: m.sentAt,
        what: `${words(m.channel)} to ${m.recipient}${m.subject ? `: ${m.subject}` : ''} (${words(m.status)})`,
        by: '',
      })),
  ].sort((a, b) => +new Date(a.at) - +new Date(b.at));

  return (
    <div className="case-record">
      <style>{`
        .case-record{max-width:820px;margin:0 auto;padding:8px 4px 40px;color:var(--ink);font-size:13px}
        .case-record h1{font-size:22px;font-weight:700;margin:0}
        .case-record h2{font-size:14px;font-weight:700;margin:24px 0 8px;padding-bottom:4px;border-bottom:1px solid var(--nfcap-border)}
        .case-record table{width:100%;border-collapse:collapse}
        .case-record th,.case-record td{text-align:left;padding:5px 8px 5px 0;vertical-align:top;border-bottom:1px solid var(--nfcap-border)}
        .case-record th{font-weight:600;color:var(--ink-muted);font-size:12px}
        .case-record .kv{display:grid;grid-template-columns:170px 1fr;gap:4px 12px}
        .case-record .kv dt{color:var(--ink-muted)}
        .case-record .muted{color:var(--ink-muted)}
        @media print{
          body *{visibility:hidden}
          .case-record,.case-record *{visibility:visible}
          .case-record{position:absolute;left:0;top:0;width:100%;max-width:none}
          .case-record .no-print{display:none}
          .case-record tr{break-inside:avoid}
        }
      `}</style>

      <div className="no-print" style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
        <PrintButton />
      </div>

      <h1>WIOA Case Record</h1>
      <p className="muted">
        Prepared {fmt(new Date())} · NFCAP · Confidential — contains personal information
      </p>

      <h2>Learner and case</h2>
      <dl className="kv">
        <dt>Learner</dt>
        <dd>{c.learnerName}</dd>
        <dt>Email</dt>
        <dd>{c.learnerEmail}</dd>
        <dt>Workforce board</dt>
        <dd>{c.boardName ?? '—'}</dd>
        <dt>AJCC / contact</dt>
        <dd>
          {c.ajccName ?? '—'} / {c.contactName ?? '—'}
        </dd>
        <dt>Current status</dt>
        <dd>{WIOA_STATUS_LABEL[c.status]}</dd>
        <dt>Case opened</dt>
        <dd>{fmt(c.createdAt)}</dd>
        {c.closedAt && (
          <>
            <dt>Case closed</dt>
            <dd>
              {fmt(c.closedAt)}
              {c.closureReason ? ` — ${c.closureReason}` : ''}
            </dd>
          </>
        )}
      </dl>

      <h2>Funding</h2>
      {funding.length === 0 ? (
        <p className="muted">No course funding requested yet.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Course</th>
              <th>Status</th>
              <th>Requested</th>
              <th>Approved</th>
              <th>ITA issued</th>
              <th>Approved on</th>
              <th>Training start</th>
            </tr>
          </thead>
          <tbody>
            {funding.map((f) => (
              <tr key={f.id}>
                <td>{f.courseTitle}</td>
                <td>{WIOA_FUNDING_STATUS_LABEL[f.status]}</td>
                <td>{money(f.funding?.requestedAmount)}</td>
                <td>{money(f.funding?.authorization?.approvedAmount)}</td>
                <td>{fmt(f.funding?.authorization?.itaIssuedAt)}</td>
                <td>{fmt(f.funding?.authorization?.approvalDate)}</td>
                <td>{fmt(f.funding?.authorization?.trainingStartDate)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h2>Training progress</h2>
      {funding.length === 0 ? (
        <p className="muted">No funded course yet, so there is no training to report.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Course</th>
              <th>Enrolled</th>
              <th>Lessons</th>
              <th>Classroom time</th>
              <th>Hands-on time</th>
              <th>Quiz</th>
              <th>Certificate</th>
            </tr>
          </thead>
          <tbody>
            {funding.map((f, i) => {
              const p = progress[f.courseId];
              const total = courses[i]?.sections.reduce((n, s) => n + s.lessons.length, 0) ?? 0;
              return (
                <tr key={f.id}>
                  <td>{f.courseTitle}</td>
                  {p ? (
                    <>
                      <td>{fmt(p.enrolledAt)}</td>
                      <td>
                        {p.completedLessonIds.length} of {total}
                      </td>
                      <td>{formatTimeSpent(p.timeSpentSeconds)}</td>
                      <td>{formatTimeSpent(p.handsOnSecondsSpent)}</td>
                      <td>
                        {p.quizAttempt
                          ? `${p.quizAttempt.passed ? 'Passed' : 'Not passed'} (${p.quizAttempt.scorePercent}%)`
                          : '—'}
                      </td>
                      <td>{p.certificateId ? 'Issued' : '—'}</td>
                    </>
                  ) : (
                    <td colSpan={6} className="muted">
                      Not enrolled yet
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      <h2>Eligibility documents</h2>
      <table>
        <thead>
          <tr>
            <th>Document</th>
            <th>Status</th>
            <th>Uploaded</th>
            <th>Reviewed</th>
          </tr>
        </thead>
        <tbody>
          {c.documents.map((d) => (
            <tr key={d.id}>
              <td>{d.requirementName}</td>
              <td>{words(d.status)}</td>
              <td>{fmt(d.uploadedAt)}</td>
              <td>{fmt(d.reviewedAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2>Activity log</h2>
      <table>
        <thead>
          <tr>
            <th style={{ width: 110 }}>Date</th>
            <th>Event</th>
            <th>By</th>
          </tr>
        </thead>
        <tbody>
          {events.map((e, i) => (
            <tr key={i}>
              <td>{fmt(e.at)}</td>
              <td>{e.what}</td>
              <td>{e.by || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
