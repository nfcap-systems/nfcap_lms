import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/prisma';
import {
  enroll,
  submitEvidence,
  setEvidenceStatus,
  getEvidenceFileUrl,
} from '@/lib/actions/progress';
import { mockAuthUser } from '../setup/auth-mock';
import { createCourse, fakeUserId } from '../setup/fixtures';

describe('evidence → certificate', () => {
  let learnerId: string;

  beforeEach(async () => {
    learnerId = fakeUserId();
    mockAuthUser('LEARNER', learnerId);
  });

  async function enrollAndSubmit() {
    const course = await createCourse({ access: 'OPEN' });
    await enroll(course.slug);
    await submitEvidence(course.slug, 'Finished the flooring section.', null);
    return course;
  }

  it('creates a PENDING evidence submission on submit', async () => {
    const course = await enrollAndSubmit();

    const enrollment = await prisma.enrollment.findUniqueOrThrow({
      where: { learnerId_courseId: { learnerId, courseId: course.id } },
      include: { evidenceSubmissions: true },
    });
    expect(enrollment.evidenceSubmissions).toHaveLength(1);
    expect(enrollment.evidenceSubmissions[0].status).toBe('PENDING');
  });

  it('approving evidence issues a certificate', async () => {
    const course = await enrollAndSubmit();
    mockAuthUser('ADMIN', fakeUserId());

    await setEvidenceStatus(learnerId, course.slug, 'approved');

    const enrollment = await prisma.enrollment.findUniqueOrThrow({
      where: { learnerId_courseId: { learnerId, courseId: course.id } },
      include: { certificate: true, evidenceSubmissions: true },
    });
    expect(enrollment.evidenceSubmissions[0].status).toBe('APPROVED');
    expect(enrollment.certificate).not.toBeNull();
    expect(enrollment.certificate?.certificateCode).toContain('NFCAP-');
  });

  it('rejecting evidence after an approval retracts the certificate', async () => {
    const course = await enrollAndSubmit();
    mockAuthUser('ADMIN', fakeUserId());
    await setEvidenceStatus(learnerId, course.slug, 'approved');

    await setEvidenceStatus(learnerId, course.slug, 'rejected');

    const enrollment = await prisma.enrollment.findUniqueOrThrow({
      where: { learnerId_courseId: { learnerId, courseId: course.id } },
      include: { certificate: true, evidenceSubmissions: true },
    });
    expect(enrollment.evidenceSubmissions[0].status).toBe('REJECTED');
    expect(enrollment.certificate).toBeNull();
  });

  it('approving evidence emits an EVIDENCE_REVIEWED notification to the learner (NOTIF-2)', async () => {
    const course = await enrollAndSubmit();
    mockAuthUser('ADMIN', fakeUserId());

    await setEvidenceStatus(learnerId, course.slug, 'approved');

    const notifications = await prisma.notification.findMany({ where: { userId: learnerId } });
    expect(notifications).toHaveLength(1);
    expect(notifications[0]).toMatchObject({
      type: 'EVIDENCE_REVIEWED',
      title: 'Evidence approved',
      link: `/learner/courses/${course.slug}`,
    });
    expect(notifications[0].body).toContain(course.title);
  });

  it('rejecting evidence emits an EVIDENCE_REVIEWED notification with reject-specific copy', async () => {
    const course = await enrollAndSubmit();
    mockAuthUser('ADMIN', fakeUserId());

    await setEvidenceStatus(learnerId, course.slug, 'rejected');

    const notifications = await prisma.notification.findMany({ where: { userId: learnerId } });
    expect(notifications).toHaveLength(1);
    expect(notifications[0].title).toBe('Evidence needs another look');
  });

  it('a non-admin cannot approve evidence', async () => {
    const course = await enrollAndSubmit();
    mockAuthUser('LEARNER', fakeUserId());

    await expect(setEvidenceStatus(learnerId, course.slug, 'approved')).rejects.toThrow(/admin/i);
  });

  it('refuses to update status when there is no evidence submission', async () => {
    const course = await createCourse({ access: 'OPEN' });
    await enroll(course.slug);
    mockAuthUser('ADMIN', fakeUserId());

    const result = await setEvidenceStatus(learnerId, course.slug, 'approved');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/no evidence submission/i);
  });

  it('refuses to sign a file URL for a submission with no attachment', async () => {
    const course = await enrollAndSubmit();
    const enrollment = await prisma.enrollment.findUniqueOrThrow({
      where: { learnerId_courseId: { learnerId, courseId: course.id } },
      include: { evidenceSubmissions: true },
    });

    await expect(getEvidenceFileUrl(enrollment.evidenceSubmissions[0].id)).rejects.toThrow(
      /no file attached/i,
    );
  });

  it('refuses to sign a file URL for a learner who does not own the submission', async () => {
    const course = await enrollAndSubmit();
    const enrollment = await prisma.enrollment.findUniqueOrThrow({
      where: { learnerId_courseId: { learnerId, courseId: course.id } },
      include: { evidenceSubmissions: true },
    });

    mockAuthUser('LEARNER', fakeUserId());

    await expect(getEvidenceFileUrl(enrollment.evidenceSubmissions[0].id)).rejects.toThrow(
      /not your evidence submission/i,
    );
  });
});
