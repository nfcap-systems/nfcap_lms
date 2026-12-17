import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';
import { PrismaClient } from '../src/generated/prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';

// Removes everything scripts/seed-funding-gating-demo.ts created: the six demo Supabase accounts
// (and their WioaCase rows cascade-delete the course cases/funding/authorization with them), plus
// the auth users themselves. Run this once manual verification is done.
//
// Usage: npx tsx scripts/seed-funding-gating-demo-cleanup.ts

const EMAILS = [
  'funding-gating-demo@demo.nfcap.test', // old pre-rename account, cleaned up alongside the rest
  'funding-gating-demo-1@demo.nfcap.test',
  'funding-gating-demo-2@demo.nfcap.test',
  'funding-gating-demo-3@demo.nfcap.test',
  'funding-gating-demo-4@demo.nfcap.test',
  'funding-gating-demo-5@demo.nfcap.test',
  'funding-gating-demo-6@demo.nfcap.test',
];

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

  for (const email of EMAILS) {
    const user = list.users.find((u) => u.email?.toLowerCase() === email.toLowerCase());
    if (!user) {
      console.log(`No account for ${email}, skipping.`);
      continue;
    }
    const deleted = await prisma.wioaCase.deleteMany({ where: { learnerId: user.id } });
    await prisma.learnerProfile.deleteMany({ where: { learnerId: user.id } });
    await supabaseAdmin.auth.admin.deleteUser(user.id);
    console.log(`Deleted ${email} (${deleted.count} master case row(s) cascade-deleted).`);
  }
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
