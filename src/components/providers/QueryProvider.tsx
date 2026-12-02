'use client';

import { useState, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

/** Shared TanStack Query provider — scoped per mount point (per `docs/plans/
 * realtime-sync-architecture-kickoff.md` Decision 3: this owns live-widget cache state only,
 * never a general client-side data layer). Currently mounted once, around the Coordinator
 * case-detail pilot (`src/app/coordinator/[caseId]/page.tsx`); any other role layout that later
 * adopts the same real-time pattern can reuse this component as-is rather than writing its own. */
export function QueryProvider({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            refetchOnWindowFocus: false,
          },
        },
      }),
  );

  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}
