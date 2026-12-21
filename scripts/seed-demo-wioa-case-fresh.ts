import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';
import { PrismaClient } from '../src/generated/prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';

// Seeds ONE fresh learner + master case at the start of the pipeline (WORKFORCE_BOARD_MATCHED) so
// you can advance it stage by stage in /coordinator/[caseId] and see each stage's UI. Touches no
// other account; re-running reuses the account and replaces its case.
// Usage: npx tsx scripts/seed-demo-wioa-case-fresh.ts

const EMAIL = 'stages@test.demo';
const PASSWORD = 'Demo1234!';
const ZIP = '94544';

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { autoRefreshToken: false, persistSession: false } },
);
const pool = new Pool({ connectionString: process.env.DIRECT_URL! });
const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });

async function main() {
  const { data: list, error: listError } = await supabaseAdmin.auth.admin.listUsers({ perPage: 1000 });
  if (listError) throw listError;
  const existing = list.users.find((u) => u.email?.toLowerCase() === EMAIL);
  let learnerId: string;
  if (existing) {
    await prisma.wioaCase.deleteMany({ where: { learnerId: existing.id } });
    learnerId = existing.id;
  } else {
    const { data, error } = await supabaseAdmin.auth.admin.createUser({
      email: EMAIL,
      password: PASSWORD,
      email_confirm: true,
      user_metadata: { name: 'Stage Tester' },
      app_metadata: { role: 'LEARNER' },
    });
    if (error) throw error;
    learnerId = data.user.id;
  }

  const j = await prisma.workforceJurisdiction.findFirstOrThrow({
    where: { zip: ZIP, active: true },
    include: { workforceBoard: true },
  });
  const profile = {
    streetAddress: '123 Demo St',
    city: j.city,
    state: 'CA',
    zip: ZIP,
    preferredLanguage: 'English',
    employmentStatus: 'Unemployed',
    unemploymentInsuranceStatus: 'Not applicable',
    trainingApprenticeshipInterest: 'Flooring apprenticeship',
    fundingSource: 'WIOA_PENDING' as const,
    dateOfBirth: new Date('1995-06-15'),
    mobilePhone: '(213) 555-0142',
  };
  await prisma.learnerProfile.upsert({
    where: { learnerId },
    create: { learnerId, ...profile },
    update: profile,
  });

  const c = await prisma.wioaCase.create({
    data: { learnerId, workforceBoardId: j.workforceBoardId, status: 'WORKFORCE_BOARD_MATCHED' },
  });
  const now = Date.now();
  await prisma.wioaStatusHistory.createMany({
    data: (['REGISTERED', 'WORKFORCE_BOARD_MATCHED'] as const).map((status, i) => ({
      masterCaseId: c.id,
      status,
      changedAt: new Date(now - (2 - i) * 864e5),
      changedBy: 'seed-script',
    })),
  });
  const reqs = await prisma.wioaDocumentRequirement.findMany({
    where: { workforceBoardId: j.workforceBoardId, adHoc: false, name: { not: 'EDD Award Letter' } },
  });
  await prisma.wioaDocument.createMany({
    data: reqs.map((r) => ({ masterCaseId: c.id, requirementId: r.id, status: 'MISSING' as const })),
  });

  console.log(`Case ${c.id} — http://localhost:3002/coordinator/${c.id}\nLearner login: ${EMAIL} / ${PASSWORD}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
    await pool.end();
  });
