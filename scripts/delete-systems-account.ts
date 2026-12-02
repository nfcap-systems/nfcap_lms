import 'dotenv/config';
import { createClient } from '@supabase/supabase-js';
import { PrismaClient } from '../src/generated/prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';

// One-off: delete the systems@nfcap.org test account so signup/WIOA mapping can be re-tested
// against it from scratch. Deletes WioaCase -> LearnerProfile -> the Supabase Auth user itself,
// in that order, since there is no DB-level FK cascade from auth.users down to app tables.

const EMAIL = 'systems@nfcap.org';

const supabaseAdmin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { autoRefreshToken: false, persistSession: false } },
);
const pool = new Pool({ connectionString: process.env.DIRECT_URL! });
const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });

async function main() {
  const { data: list, error: listError } = await supabaseAdmin.auth.admin.listUsers();
  if (listError) throw listError;

  const user = list.users.find((u) => u.email?.toLowerCase() === EMAIL.toLowerCase());
  if (!user) {
    console.log(`No account found for ${EMAIL}, nothing to do.`);
    return;
  }

  const deletedCases = await prisma.wioaCase.deleteMany({ where: { learnerId: user.id } });
  const deletedProfiles = await prisma.learnerProfile.deleteMany({ where: { learnerId: user.id } });
  const { error: deleteError } = await supabaseAdmin.auth.admin.deleteUser(user.id);
  if (deleteError) throw deleteError;

  console.log(
    `Deleted ${EMAIL} (userId ${user.id}): ${deletedCases.count} WioaCase row(s), ` +
      `${deletedProfiles.count} LearnerProfile row(s) cascade-deleted, auth user removed.`,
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
