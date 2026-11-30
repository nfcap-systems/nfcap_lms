import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';
import { PrismaClient } from '../src/generated/prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';

// Fully deletes one account by email: every app-data row keyed on that Supabase auth.users.id
// (across models that use the scalar learnerId/userId app-enforced-FK pattern — see
// prisma/schema.prisma's comments on Enrollment.learnerId), then the Supabase Auth user itself.
// Lets the account go through signup/onboarding again from scratch.
//
// Usage: npx tsx scripts/delete-account.ts <email>

const email = process.argv[2];
if (!email) {
  console.error('Usage: npx tsx scripts/delete-account.ts <email>');
  process.exitCode = 1;
  process.exit();
}

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { autoRefreshToken: false, persistSession: false } },
);
const pool = new Pool({ connectionString: process.env.DIRECT_URL! });
const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });

async function main() {
  const { data: list, error } = await supabaseAdmin.auth.admin.listUsers();
  if (error) throw error;

  const user = list.users.find((u) => u.email?.toLowerCase() === email.toLowerCase());
  if (!user) {
    console.log(`No account for ${email}, nothing to delete.`);
    return;
  }
  const id = user.id;
  console.log(`Deleting account ${email} (${id})...`);

  const notifications = await prisma.notification.deleteMany({ where: { userId: id } });
  const readReceipts = await prisma.readReceipt.deleteMany({ where: { userId: id } });
  const threadParticipants = await prisma.messageThreadParticipant.deleteMany({
    where: { userId: id },
  });
  const eligibilityChecks = await prisma.eligibilityCheckResult.deleteMany({
    where: { learnerId: id },
  });
  const cohortMemberships = await prisma.cohortMembership.deleteMany({ where: { learnerId: id } });
  const courseUnlocks = await prisma.courseUnlock.deleteMany({ where: { learnerId: id } });
  // Cascades: EvidenceSubmission, CriterionAssessment, CompletedLesson, QuizAttempt,
  // Certificate, EnrollmentSnapshot.
  const enrollments = await prisma.enrollment.deleteMany({ where: { learnerId: id } });
  // Cascades: WioaCourseCase, WioaStatusHistory, WioaDocument (+ versions), Appointment,
  // WioaCommunication, WioaFundingStatusHistory, EtplFundingRequest.
  const wioaCases = await prisma.wioaCase.deleteMany({ where: { learnerId: id } });
  const learnerProfiles = await prisma.learnerProfile.deleteMany({ where: { learnerId: id } });

  await supabaseAdmin.auth.admin.deleteUser(id);

  console.log('Deleted:', {
    notifications: notifications.count,
    readReceipts: readReceipts.count,
    threadParticipants: threadParticipants.count,
    eligibilityChecks: eligibilityChecks.count,
    cohortMemberships: cohortMemberships.count,
    courseUnlocks: courseUnlocks.count,
    enrollments: enrollments.count,
    wioaCases: wioaCases.count,
    learnerProfiles: learnerProfiles.count,
    authUser: 1,
  });
  console.log(
    'Note: any evidence files this account uploaded remain in Supabase Storage (not deleted by this script).',
  );
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
    await pool.end();
  });
