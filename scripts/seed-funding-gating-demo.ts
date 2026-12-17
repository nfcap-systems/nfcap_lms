import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';
import { PrismaClient } from '../src/generated/prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';

// Throwaway QC seed for manually verifying the hide-vs-disable FundingDetailsSection reshape
// (docs/plans/coordinator-status-gating-kickoff.md, Finding 3). Creates six demo learners, each
// with a WIOA_ELIGIBLE master case and one WioaCourseCase against the real Tile Setter course —
// one learner per checklist stage — so every GatedField state (collapsed read-only / active
// editable / hidden) and the out-of-order historical-data rule can be opened directly in the
// coordinator UI without manually clicking through each stage by hand. Safe to re-run (upserts the
// learners; recreates the course cases).
//
// Previously used 5 distinct courses to show 5 simultaneously-open cases under one learner's
// coordinator page (the partial unique index only allows one *open* case per masterCase+course
// pair). Now there is only one real course (Tile Setter — docs/.../Course_Schedule_NFCAP_Tile
// Setter.pdf's weekly modules are Sections of it, not separate courses), so each variant needs its
// own learner/master case instead — one card per coordinator page rather than 5 on one page.
//
// Usage: npm run seed-funding-gating-demo
// Cleanup: npm run seed-funding-gating-demo:cleanup  (deletes everything this script created)

const DEMO_PASSWORD = 'Demo1234!';
const VARIANT_EMAILS = [
  'funding-gating-demo-1@demo.nfcap.test',
  'funding-gating-demo-2@demo.nfcap.test',
  'funding-gating-demo-3@demo.nfcap.test',
  'funding-gating-demo-4@demo.nfcap.test',
  'funding-gating-demo-5@demo.nfcap.test',
];
const OUT_OF_ORDER_EMAIL = 'funding-gating-demo-6@demo.nfcap.test';

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { autoRefreshToken: false, persistSession: false } },
);
const pool = new Pool({ connectionString: process.env.DIRECT_URL! });
const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });

async function upsertLearner(email: string): Promise<string> {
  const { data: list, error: listError } = await supabaseAdmin.auth.admin.listUsers();
  if (listError) throw listError;
  const existing = list.users.find((u) => u.email?.toLowerCase() === email.toLowerCase());
  if (existing) {
    await supabaseAdmin.auth.admin.updateUserById(existing.id, {
      app_metadata: { role: 'LEARNER' },
      user_metadata: { name: email.split('@')[0] },
    });
    console.log(`Reusing account ${email}`);
    return existing.id;
  }
  const { data, error } = await supabaseAdmin.auth.admin.createUser({
    email,
    password: DEMO_PASSWORD,
    email_confirm: true,
    user_metadata: { name: email.split('@')[0] },
    app_metadata: { role: 'LEARNER' },
  });
  if (error) throw error;
  console.log(`Created account ${email} — password: ${DEMO_PASSWORD}`);
  return data.user.id;
}

async function upsertMasterCase(learnerId: string) {
  return prisma.wioaCase.upsert({
    where: { learnerId },
    create: { learnerId, status: 'WIOA_ELIGIBLE' },
    update: { status: 'WIOA_ELIGIBLE', closedAt: null },
  });
}

async function makeCourseCase(
  masterCaseId: string,
  learnerId: string,
  courseId: string,
  funding: {
    trainingProgram?: string;
    submittedAt?: Date;
    itaIssuedAt?: Date;
    approvedAmount?: number;
    approvalDate?: Date;
    trainingStartDate?: Date;
  } | null,
) {
  // Close out any existing open case for this (masterCase, course) pair first — the partial
  // unique index (migration 20261127140000) only allows one *open* case per pair, and this
  // script is meant to be safely re-runnable.
  await prisma.wioaCourseCase.updateMany({
    where: { masterCaseId, courseId, closedAt: null },
    data: { closedAt: new Date() },
  });

  const courseCase = await prisma.wioaCourseCase.create({
    data: { masterCaseId, learnerId, courseId, status: 'TRAINING_AUTHORIZATION_PENDING' },
  });

  if (funding) {
    await prisma.etplFundingRequest.create({
      data: {
        wioaCaseId: courseCase.id,
        trainingProgram: funding.trainingProgram,
        submittedAt: funding.submittedAt,
        ...(funding.itaIssuedAt || funding.approvedAmount != null || funding.approvalDate || funding.trainingStartDate
          ? {
              authorization: {
                create: {
                  itaIssuedAt: funding.itaIssuedAt,
                  approvedAmount: funding.approvedAmount,
                  approvalDate: funding.approvalDate,
                  trainingStartDate: funding.trainingStartDate,
                },
              },
            }
          : {}),
      },
    });
  }

  return courseCase;
}

async function main() {
  const course = await prisma.course.findUniqueOrThrow({ where: { slug: 'tile-setter' } });

  const variantLearnerIds = await Promise.all(VARIANT_EMAILS.map(upsertLearner));
  const variantMasters = await Promise.all(variantLearnerIds.map(upsertMasterCase));
  const outOfOrderLearnerId = await upsertLearner(OUT_OF_ORDER_EMAIL);
  const outOfOrderMaster = await upsertMasterCase(outOfOrderLearnerId);

  console.log('\nOne variant per learner (one real course, so one open case per master case):');

  const c1 = await makeCourseCase(variantMasters[0].id, variantLearnerIds[0], course.id, null);
  console.log(`  [1] Fresh, no funding data at all           -> /coordinator/${variantMasters[0].id}  (case ${c1.id})`);

  const c2 = await makeCourseCase(variantMasters[1].id, variantLearnerIds[1], course.id, {
    trainingProgram: 'Tile Setter ETPL Program',
    submittedAt: new Date('2026-10-01'),
  });
  console.log(`  [2] submittedAt only                         -> /coordinator/${variantMasters[1].id}  (case ${c2.id})`);

  const c3 = await makeCourseCase(variantMasters[2].id, variantLearnerIds[2], course.id, {
    trainingProgram: 'Tile Setter ETPL Program',
    submittedAt: new Date('2026-10-01'),
    itaIssuedAt: new Date('2026-10-10'),
  });
  console.log(`  [3] + itaIssuedAt                            -> /coordinator/${variantMasters[2].id}  (case ${c3.id})`);

  const c4 = await makeCourseCase(variantMasters[3].id, variantLearnerIds[3], course.id, {
    trainingProgram: 'Tile Setter ETPL Program',
    submittedAt: new Date('2026-10-01'),
    itaIssuedAt: new Date('2026-10-10'),
    approvalDate: new Date('2026-10-20'),
  });
  console.log(`  [4] + approvalDate, approvedAmount left blank -> /coordinator/${variantMasters[3].id}  (case ${c4.id})`);

  const c5 = await makeCourseCase(variantMasters[4].id, variantLearnerIds[4], course.id, {
    trainingProgram: 'Tile Setter ETPL Program',
    submittedAt: new Date('2026-10-01'),
    itaIssuedAt: new Date('2026-10-10'),
    approvedAmount: 4200,
    approvalDate: new Date('2026-10-20'),
    trainingStartDate: new Date('2026-11-01'),
  });
  console.log(`  [5] Everything filled                        -> /coordinator/${variantMasters[4].id}  (case ${c5.id})`);

  console.log('\nOut-of-order historical data (simulates migrated/seeded data):');
  const c6 = await makeCourseCase(outOfOrderMaster.id, outOfOrderLearnerId, course.id, {
    trainingProgram: 'Tile Setter ETPL Program',
    submittedAt: new Date('2026-09-01'),
    // itaIssuedAt deliberately left unset — trainingStartDate has a value despite its own lock
    // chain (amountAndApprovalLocked / trainingStartLocked) still being true. Checklist step 6:
    // this field must render collapsed-read-only anyway, never hidden, because "has a value"
    // wins over "locked".
    trainingStartDate: new Date('2026-09-15'),
  });
  console.log(`  [6] Out-of-order: trainingStartDate set, itaIssuedAt empty -> /coordinator/${outOfOrderMaster.id}  (case ${c6.id})`);

  console.log(
    `\nSix cases, one coordinator URL each (one real course now, so one open case per master case):` +
      variantMasters.map((m, i) => `\n  [${i + 1}] /coordinator/${m.id}`).join('') +
      `\n  [6] /coordinator/${outOfOrderMaster.id}` +
      `\nEach is the single "Training request" card on that case's Course Funding tab — click Edit.`,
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
