import { getAllCourses } from '@/lib/data/courses';
import { getLearnerProgressMap } from '@/lib/data/progress';
import { getCredentialsForLearner } from '@/lib/data/credentials';
import { getAuthUser } from '@/lib/supabase/server';
import { ProfileRealtimeView } from './ProfileRealtimeView';

export default async function LearnerProfilePage() {
  const user = await getAuthUser();
  const courses = await getAllCourses();
  const progressMap = user ? await getLearnerProgressMap(user.id) : {};
  const credentials = user ? await getCredentialsForLearner(user.id, courses) : [];

  const name = typeof user?.user_metadata?.name === 'string' ? user.user_metadata.name : 'You';
  const email = user?.email ?? 'you@example.com';
  // proxy.ts guarantees a session on this route, so `created_at` is always present in practice —
  // the fallback only covers the type-level possibility of a missing user.
  // Fixed locale, not `undefined` — a server/client locale mismatch here is a hydration-mismatch
  // bug (confirmed 2026-11-30 on /learner/funding, CLAUDE.local.md #11/#10). Matches the 'en-US'
  // convention used elsewhere (HomeView.tsx, LearnerProfileView.tsx).
  const memberSince = new Date(user?.created_at ?? 0).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
  });

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-xl font-semibold text-[var(--ink)]">Profile</h1>
        <p className="mt-1 text-sm text-[var(--ink-muted)]">Your account and training summary.</p>
      </div>

      <ProfileRealtimeView
        userId={user?.id ?? null}
        courses={courses}
        progressMap={progressMap}
        credentials={credentials}
        name={name}
        email={email}
        memberSince={memberSince}
      />
    </div>
  );
}
