import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';
import { PrismaClient } from '../src/generated/prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';

// One-shot reset for ad-hoc WIOA test data: deletes every scattered single-purpose test learner
// account this repo has accumulated across sessions (each one's WioaCase cascade-deletes with
// it), then seeds exactly one fresh learner + master case, mid-pipeline (CALJOBS_COMPLETED, same
// stage as temp_ss/mockups/WIOA-PIPELINE-I-unified-step-component.html) with real statusHistory
// dates so the revamped eligibility status bar has something real to look at immediately. Created
// with email_confirm: true via the Supabase admin API, so there's no signup-confirmation-email
// step to go through before logging in.
//
// Does NOT touch learner@nfcap.demo / learner2@nfcap.demo (seed-demo-learners.ts's own standing
// accounts, used across the whole app, not just WIOA) or any ADMIN/WIOA_COORDINATOR/PARTNER_STAFF
// account.
//
// Usage: npx tsx scripts/seed-demo-wioa-case.ts

const JUNK_LEARNER_EMAILS = [
  'testa@demo.nfcap.test',
  'case-a-test@demo.nfcap.test',
  'systems@nfcap.org',
  'wioa-mapping-test@nfcap.org',
  'wioa.learner@demo.nfcap.test',
];

const DEMO_EMAIL = 'demo@test.demo';
const DEMO_PASSWORD = 'Demo1234!';
const DEMO_ZIP = '94544'; // Alameda County Workforce Development Board

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { autoRefreshToken: false, persistSession: false } },
);
const pool = new Pool({ connectionString: process.env.DIRECT_URL! });
const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });

function daysAgo(n: number): Date {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d;
}

async function main() {
  const { data: list, error: listError } = await supabaseAdmin.auth.admin.listUsers();
  if (listError) throw listError;

  console.log('--- Cleaning up junk WIOA test accounts ---');
  for (const email of JUNK_LEARNER_EMAILS) {
    const user = list.users.find((u) => u.email?.toLowerCase() === email.toLowerCase());
    if (!user) {
      console.log(`  (no account for ${email}, skipping)`);
      continue;
    }
    const deleted = await prisma.wioaCase.deleteMany({ where: { learnerId: user.id } });
    await prisma.learnerProfile.deleteMany({ where: { learnerId: user.id } });
    await supabaseAdmin.auth.admin.deleteUser(user.id);
    console.log(`  Deleted ${email} (${deleted.count} master case row(s) cascade-deleted).`);
  }

  console.log('\n--- Seeding one fresh demo WIOA case ---');
  const existing = list.users.find((u) => u.email?.toLowerCase() === DEMO_EMAIL.toLowerCase());
  let learnerId: string;
  if (existing) {
    // Re-running this script should leave exactly one fresh case, not pile up duplicates.
    await prisma.wioaCase.deleteMany({ where: { learnerId: existing.id } });
    learnerId = existing.id;
    console.log(`Reusing existing account ${DEMO_EMAIL}, cleared its prior case.`);
  } else {
    const { data, error } = await supabaseAdmin.auth.admin.createUser({
      email: DEMO_EMAIL,
      password: DEMO_PASSWORD,
      email_confirm: true,
      user_metadata: { name: 'Demo Learner' },
      app_metadata: { role: 'LEARNER' },
    });
    if (error) throw error;
    learnerId = data.user.id;
    console.log(`Created account ${DEMO_EMAIL}.`);
  }

  const jurisdiction = await prisma.workforceJurisdiction.findFirstOrThrow({
    where: { zip: DEMO_ZIP, active: true },
    include: { workforceBoard: true },
  });

  await prisma.learnerProfile.upsert({
    where: { learnerId },
    create: {
      learnerId,
      streetAddress: '123 Demo St',
      city: jurisdiction.city,
      state: 'CA',
      zip: DEMO_ZIP,
      preferredLanguage: 'English',
      employmentStatus: 'Unemployed',
      unemploymentInsuranceStatus: 'Not applicable',
      trainingApprenticeshipInterest: 'Flooring apprenticeship',
      fundingSource: 'WIOA_PENDING',
      dateOfBirth: new Date('1995-06-15'),
      mobilePhone: '(213) 555-0199',
    },
    update: {
      streetAddress: '123 Demo St',
      city: jurisdiction.city,
      state: 'CA',
      zip: DEMO_ZIP,
      unemploymentInsuranceStatus: 'Not applicable',
      fundingSource: 'WIOA_PENDING',
    },
  });

  const masterCase = await prisma.wioaCase.create({
    data: {
      learnerId,
      workforceBoardId: jurisdiction.workforceBoardId,
      status: 'CALJOBS_COMPLETED',
      createdAt: daysAgo(14),
    },
  });

  // Mid-pipeline (matches temp_ss/mockups/WIOA-PIPELINE-I-unified-step-component.html's own demo
  // case): Registration/Matching/Contact all done with real dates, Eligibility Process in
  // progress at CalJOBS Completed — Application Submitted onward still ahead, documents still
  // MISSING (the checklist only matters once Documents Pending/Submitted is reached).
  await prisma.wioaStatusHistory.createMany({
    data: [
      {
        masterCaseId: masterCase.id,
        status: 'REGISTERED',
        changedAt: daysAgo(14),
        changedBy: 'seed-script',
      },
      {
        masterCaseId: masterCase.id,
        status: 'WORKFORCE_BOARD_MATCHED',
        changedAt: daysAgo(13),
        changedBy: 'seed-script',
      },
      {
        masterCaseId: masterCase.id,
        status: 'INITIAL_CONTACT_SENT',
        changedAt: daysAgo(10),
        changedBy: 'seed-script',
      },
      {
        masterCaseId: masterCase.id,
        status: 'AWAITING_RESPONSE',
        changedAt: daysAgo(10),
        changedBy: 'seed-script',
      },
      {
        masterCaseId: masterCase.id,
        status: 'ORIENTATION_SCHEDULED',
        changedAt: daysAgo(5),
        changedBy: 'seed-script',
      },
      {
        masterCaseId: masterCase.id,
        status: 'ORIENTATION_COMPLETED',
        changedAt: daysAgo(3),
        changedBy: 'seed-script',
      },
      {
        masterCaseId: masterCase.id,
        status: 'CALJOBS_COMPLETED',
        changedAt: daysAgo(1),
        changedBy: 'seed-script',
      },
    ],
  });

  const docRequirements = await prisma.wioaDocumentRequirement.findMany({
    where: {
      workforceBoardId: jurisdiction.workforceBoardId,
      adHoc: false,
      name: { not: 'EDD Award Letter' },
    },
  });
  await prisma.wioaDocument.createMany({
    data: docRequirements.map((r) => ({
      masterCaseId: masterCase.id,
      requirementId: r.id,
      status: 'MISSING' as const,
    })),
  });

  console.log(
    `\nDone. One fresh case for ${jurisdiction.workforceBoard.name}, status CALJOBS_COMPLETED.` +
      `\n\nLogin: ${DEMO_EMAIL} / ${DEMO_PASSWORD}`,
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
