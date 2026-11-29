'use server';

// Server-only: the ~41k-row lookup table must never reach the client bundle
// (CLAUDE.md's "fetch the narrowest shape that works" convention) — this file is a Server Action
// module, imported only from client components via the `lookupZipCityState` function call, never
// as a direct import of the JSON itself.
import zipLookup from '@/lib/data/zip-lookup/us-zip-city-state.json';

const ZIP_LOOKUP = zipLookup as unknown as Record<string, [city: string, state: string]>;

/** ZIP -> {city, state} from a bundled GeoNames dataset (CC BY 4.0), or null if the ZIP isn't in
 * it — callers fall back to manual City/State entry on null, never block submission on it
 * (docs/plans/demo-6-signup-prefill-and-polish-plan.md item 4). */
export async function lookupZipCityState(zip: string): Promise<{ city: string; state: string } | null> {
  const entry = ZIP_LOOKUP[zip];
  if (!entry) return null;
  return { city: entry[0], state: entry[1] };
}

// Built once, on first call, from the same already-loaded ZIP_LOOKUP table — not a second
// committed dataset to keep in sync (docs/plans/demo-6-signup-prefill-and-polish-plan.md item 6).
let stateCityIndex: Map<string, string[]> | null = null;

function getStateCityIndex(): Map<string, string[]> {
  if (stateCityIndex) return stateCityIndex;
  const byState = new Map<string, Set<string>>();
  for (const zip in ZIP_LOOKUP) {
    const [city, state] = ZIP_LOOKUP[zip];
    let cities = byState.get(state);
    if (!cities) {
      cities = new Set();
      byState.set(state, cities);
    }
    cities.add(city);
  }
  stateCityIndex = new Map(
    [...byState.entries()].map(([state, cities]) => [state, [...cities].sort()]),
  );
  return stateCityIndex;
}

/** Distinct city names for a US state/territory code, derived from the same bundled GeoNames ZIP
 * dataset `lookupZipCityState` uses, sorted alphabetically. Empty array if the state code isn't in
 * the dataset. Never sends the whole table — only one state's slice per call (`CLAUDE.md`'s "fetch
 * the narrowest shape that works") (docs/plans/demo-6-signup-prefill-and-polish-plan.md item 6). */
export async function lookupCitiesForState(state: string): Promise<string[]> {
  return getStateCityIndex().get(state) ?? [];
}
