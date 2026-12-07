'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { showActionError } from '@/lib/toast';
import { Badge, Button, CompletionRing, Field, ProfileHeader, Textarea } from '@/components/ui';
import { Icon } from '@/components/icons';
import type { WioaCaseDetail, WioaDocumentRecord } from '@/lib/data/wioa';
import { PARTNER_ELIGIBILITY_STATUS_LABEL } from '@/lib/wioa/status';
import {
  addWioaCaseNote,
  sendWioaCaseReminder,
  getWioaDocumentUrl,
  setWioaDocumentStatus,
} from '@/lib/actions/wioa';

/** Item 1 (docs/plans/partner-visibility-gaps-kickoff.md) — same tone rule as
 * `PartnerRosterView.tsx`'s `statusTone`. */
function statusTone(status: WioaCaseDetail['status']): 'success' | 'neutral' | 'pending' {
  if (status === 'WIOA_ELIGIBLE') return 'success';
  if (status === 'CLOSED_INELIGIBLE') return 'neutral';
  return 'pending';
}

export type TraineeCourseProgress = {
  courseId: string;
  title: string;
  status: 'complete' | 'in-progress' | 'not-started';
};

const COURSE_STATUS_LABEL: Record<TraineeCourseProgress['status'], string> = {
  complete: 'Complete',
  'in-progress': 'In progress',
  'not-started': 'Not started',
};

const COURSE_STATUS_TONE: Record<
  TraineeCourseProgress['status'],
  'success' | 'pending' | 'neutral'
> = {
  complete: 'success',
  'in-progress': 'pending',
  'not-started': 'neutral',
};

const DOC_STATUS_LABEL: Record<WioaDocumentRecord['status'], string> = {
  MISSING: 'Missing',
  UPLOADED: 'Uploaded',
  UNDER_REVIEW: 'Under review',
  ACCEPTED: 'Accepted',
  REJECTED: 'Rejected',
  NOT_APPLICABLE: 'Not applicable',
};

const DOC_STATUS_TONE: Record<
  WioaDocumentRecord['status'],
  'success' | 'pending' | 'danger' | 'neutral'
> = {
  MISSING: 'danger',
  UPLOADED: 'pending',
  UNDER_REVIEW: 'pending',
  ACCEPTED: 'success',
  REJECTED: 'danger',
  NOT_APPLICABLE: 'neutral',
};

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase() || '?';
}

function formatDate(value: Date | string | null | undefined): string {
  if (!value) return '—';
  return new Date(value).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function PartnerDocumentRow({
  doc,
  sendingReminder,
  onSendReminder,
}: {
  doc: WioaDocumentRecord;
  sendingReminder: boolean;
  onSendReminder: () => void;
}) {
  const router = useRouter();
  const [reviewing, setReviewing] = useState(false);
  const [reason, setReason] = useState('');
  const [reviewSubmitting, setReviewSubmitting] = useState(false);

  async function viewDocument() {
    const url = await getWioaDocumentUrl(doc.id);
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  async function review(status: 'ACCEPTED' | 'REJECTED') {
    setReviewSubmitting(true);
    const result = await setWioaDocumentStatus(
      doc.id,
      status,
      status === 'REJECTED' ? reason : undefined,
    );
    setReviewSubmitting(false);
    if (result.ok) {
      setReviewing(false);
      setReason('');
      router.refresh();
    } else {
      showActionError(result.error);
    }
  }

  const reviewable = doc.status === 'UPLOADED' || doc.status === 'UNDER_REVIEW';
  const needsReminder = doc.status === 'MISSING' || doc.status === 'REJECTED';

  return (
    <div className="docrow" key={doc.id}>
      <div className="doc-ic">
        <Icon name="file-text" className="h-4 w-4" />
      </div>
      <div className="doc-main">
        <div className="doc-name">{doc.requirementName}</div>
        <div className="doc-desc">{doc.requirementDescription}</div>
      </div>
      <div className="doc-meta">
        <Badge tone={DOC_STATUS_TONE[doc.status]}>{DOC_STATUS_LABEL[doc.status]}</Badge>
      </div>
      <div className="doc-actions" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ display: 'flex', gap: 8 }}>
          {doc.fileName && (
            <button type="button" className="dtbtn" onClick={viewDocument}>
              View
            </button>
          )}
          {needsReminder && (
            <Button
              variant="primary"
              size="sm"
              disabled={sendingReminder}
              onClick={onSendReminder}
            >
              Send reminder
            </Button>
          )}
          {reviewable && !reviewing && (
            <>
              <Button size="sm" variant="primary" onClick={() => review('ACCEPTED')}>
                Accept
              </Button>
              <Button size="sm" variant="outline" onClick={() => setReviewing(true)}>
                Reject
              </Button>
            </>
          )}
        </div>
        {reviewable && reviewing && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <Field label="Rejection reason" htmlFor={`reason-${doc.id}`}>
              <Textarea
                id={`reason-${doc.id}`}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={2}
              />
            </Field>
            <div style={{ display: 'flex', gap: 8 }}>
              <Button
                size="sm"
                variant="outline"
                disabled={reviewSubmitting}
                onClick={() => review('REJECTED')}
              >
                Confirm reject
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={reviewSubmitting}
                onClick={() => {
                  setReviewing(false);
                  setReason('');
                }}
              >
                Cancel
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function PartnerTraineeDetailView({
  wioaCase,
  courseProgress,
}: {
  wioaCase: WioaCaseDetail;
  /** The single apprenticeship pathway's courses and this learner's real completion status per
   * course (certificateId-present = complete, enrolled-no-certificate = in progress, same
   * convention as HomeView/MyLearningView) — not a fabricated "4 of 4 enrolled" figure. */
  courseProgress: TraineeCourseProgress[];
}) {
  const router = useRouter();
  const [note, setNote] = useState('');
  const [savingNote, setSavingNote] = useState(false);
  const [sendingReminder, setSendingReminder] = useState(false);

  const missingDocs = wioaCase.documents.filter(
    (d) => d.status === 'MISSING' || d.status === 'REJECTED',
  );
  // The board's ring/badge track enrollment, not completion ("1 of 4 courses enrolled") — a
  // learner who's enrolled-but-not-finished still counts here, same convention used elsewhere
  // (HomeView/MyLearningView) for "enrolled."
  const enrolledCount = courseProgress.filter((c) => c.status !== 'not-started').length;
  const enrolledPercent =
    courseProgress.length > 0 ? Math.round((enrolledCount / courseProgress.length) * 100) : 0;
  const notes = wioaCase.communications.filter((c) => c.channel === 'NOTE');
  // Item 2: the next not-yet-completed appointment, if any — `appointments` is ordered oldest to
  // newest, so the first incomplete one is the next one.
  const nextAppointment = wioaCase.appointments.find((a) => !a.completedAt);

  async function saveNote() {
    if (!note.trim()) return;
    setSavingNote(true);
    const result = await addWioaCaseNote(wioaCase.id, note.trim());
    setSavingNote(false);
    if (result.ok) {
      setNote('');
      router.refresh();
    } else {
      showActionError(result.error);
    }
  }

  async function sendReminder() {
    setSendingReminder(true);
    const result = await sendWioaCaseReminder(wioaCase.id);
    setSendingReminder(false);
    if (result.ok) {
      router.refresh();
    } else {
      showActionError(result.error);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="crumbrow">
        <Link href="/partner" style={{ color: 'inherit', textDecoration: 'none' }}>
          My Cases
        </Link>
        <span className="sep">/</span>
        <span className="cur">{wioaCase.learnerName}</span>
      </div>

      <ProfileHeader
        left={
          <>
            <CompletionRing
              percentage={enrolledPercent}
              initials={initials(wioaCase.learnerName)}
            />
            <div style={{ minWidth: 0 }}>
              <h1 className="phdr-name">{wioaCase.learnerName}</h1>
              <p className="phdr-sub">
                {wioaCase.learnerEmail} · {wioaCase.courseTitle}
              </p>
              <div className="pbadges">
                <Badge tone={statusTone(wioaCase.status)} style={{ fontSize: 11.5 }}>
                  {PARTNER_ELIGIBILITY_STATUS_LABEL[wioaCase.status]}
                </Badge>
                {missingDocs.length > 0 && (
                  <Badge tone="danger" style={{ fontSize: 11.5 }}>
                    {missingDocs.length} document{missingDocs.length === 1 ? '' : 's'} missing
                  </Badge>
                )}
                <span className="pbadge">
                  {enrolledCount} of {courseProgress.length} courses enrolled
                </span>
                <span className="pbadge">Case opened {formatDate(wioaCase.createdAt)}</span>
              </div>
              {wioaCase.closedAt && wioaCase.closureReason && (
                <p style={{ fontSize: 12.5, color: 'var(--ink-muted)', marginTop: 6 }}>
                  Closed {formatDate(wioaCase.closedAt)} — {wioaCase.closureReason}
                </p>
              )}
            </div>
          </>
        }
        actions={
          <>
            {/* No Messaging UI exists yet (backend only, Layer 1) — disabled rather than
                fabricated, same honest-disclosure pattern used elsewhere. */}
            <button type="button" className="btn-secondary btn-sm" disabled title="Not yet built">
              <Icon name="mail" className="h-3.5 w-3.5" />
              Message
            </button>
            <Button variant="primary" size="sm" disabled={sendingReminder} onClick={sendReminder}>
              {sendingReminder ? 'Sending…' : 'Send reminder'}
            </Button>
            <button
              type="button"
              className="iconbtn-sm"
              aria-label="More actions"
              disabled
              title="Not yet built"
            >
              •••
            </button>
          </>
        }
      />

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 300px', gap: 24, paddingTop: 4 }}>
        <div className="flex flex-col gap-5">
          {(wioaCase.boardName || nextAppointment || wioaCase.etplInterestDeclaredAt) && (
            <div
              className="panel"
              style={{
                padding: '12px 18px',
                display: 'flex',
                flexDirection: 'column',
                gap: 4,
                fontSize: 12.5,
                color: 'var(--ink-muted)',
              }}
            >
              {/* Item 3 — contactName deliberately omitted: no Email/Call action exists on this
                  screen to pair it with (see the plan). */}
              {wioaCase.boardName && (
                <span>
                  Matched to: {wioaCase.boardName}
                  {wioaCase.ajccName ? ` · ${wioaCase.ajccName}` : ''}
                </span>
              )}
              {nextAppointment && (
                <span>Next appointment: {formatDate(nextAppointment.scheduledAt)}</span>
              )}
              {wioaCase.etplInterestDeclaredAt && (
                <span>
                  Declared interest in apprenticeship funding on{' '}
                  {formatDate(wioaCase.etplInterestDeclaredAt)}
                </span>
              )}
            </div>
          )}

          <div>
            <div className="ov-h">Course progress</div>
            <div className="panel" style={{ padding: '4px 18px' }}>
              {courseProgress.map((c) => (
                <div className="crsrow" key={c.courseId}>
                  <span className="nm">{c.title}</span>
                  <Badge tone={COURSE_STATUS_TONE[c.status]}>{COURSE_STATUS_LABEL[c.status]}</Badge>
                </div>
              ))}
            </div>
          </div>

          <div>
            <div className="ov-h">Required documents</div>
            {wioaCase.documents.length === 0 ? (
              <p style={{ fontSize: 13, color: 'var(--ink-muted)' }}>
                No documents required for this case.
              </p>
            ) : (
              <div className="doccard">
                {wioaCase.documents.map((doc) => (
                  <PartnerDocumentRow
                    key={doc.id}
                    doc={doc}
                    sendingReminder={sendingReminder}
                    onSendReminder={sendReminder}
                  />
                ))}
              </div>
            )}
          </div>
        </div>

        <div>
          <div className="ov-h" style={{ fontSize: 13.5 }}>
            Follow-up notes
          </div>
          <div className="panel" style={{ padding: '12px 16px', marginBottom: 12 }}>
            {notes.length === 0 ? (
              <p style={{ fontSize: 12.5, color: 'var(--ink-muted)' }}>No notes yet.</p>
            ) : (
              notes.map((n) => (
                <div className="noterow" key={n.id}>
                  <div className="note-av">
                    {initials(wioaCase.assignedPartnerStaffName ?? 'Staff')}
                  </div>
                  <div>
                    <div style={{ fontSize: 12.5, fontWeight: 500 }}>{formatDate(n.sentAt)}</div>
                    <div style={{ fontSize: 12, color: 'var(--ink-muted)', marginTop: 2 }}>
                      {n.body}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
          <label className="field-label">Add a note</label>
          <Textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="e.g. Left a voicemail, will follow up Friday"
            style={{ minHeight: 70 }}
          />
          <button
            type="button"
            className="btn-primary btn-sm"
            style={{ marginTop: 8, width: '100%' }}
            disabled={savingNote || !note.trim()}
            onClick={saveNote}
          >
            {savingNote ? 'Saving…' : 'Save note'}
          </button>
        </div>
      </div>
    </div>
  );
}
