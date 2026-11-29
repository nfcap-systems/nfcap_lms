'use server';

// Server-only: the ~41k-row lookup table must never reach the client bundle
// (CLAUDE.md's "fetch the narrowest shape that works" convention) — this file is a Server Action
// module, imported only from client components via the exported function calls below, never as a
// direct import of the JSON itself.
import zipLookup from '@/lib/data/zip-lookup/us-zip-city-state.json';

const ZIP_LOOKUP = zipLookup as unknown as Record<string, [city: string, state: string]>;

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
 * dataset, sorted alphabetically. Empty array if the state code isn't in the dataset. Never sends
 * the whole table — only one state's slice per call (`CLAUDE.md`'s "fetch the narrowest shape that
 * works") (docs/plans/demo-6-signup-prefill-and-polish-plan.md item 6). */
export async function lookupCitiesForState(state: string): Promise<string[]> {
  return getStateCityIndex().get(state) ?? [];
}

// Same pattern as getStateCityIndex above, keyed the other direction — built once, on first call,
// from the same already-loaded ZIP_LOOKUP table, not a second dataset
// (docs/plans/demo-6-signup-prefill-and-polish-plan.md item 8).
let cityZipIndex: Map<string, string[]> | null = null;

function getCityZipIndex(): Map<string, string[]> {
  if (cityZipIndex) return cityZipIndex;
  const byCity = new Map<string, string[]>();
  for (const zip in ZIP_LOOKUP) {
    const [city, state] = ZIP_LOOKUP[zip];
    const key = `${state}|${city}`;
    let zips = byCity.get(key);
    if (!zips) {
      zips = [];
      byCity.set(key, zips);
    }
    zips.push(zip);
  }
  for (const zips of byCity.values()) zips.sort();
  cityZipIndex = byCity;
  return cityZipIndex;
}

/** ZIP codes for a (state, city) pair, sorted, derived from the same bundled GeoNames dataset —
 * the reverse direction of `lookupCitiesForState`. Empty array if the pair isn't in the dataset
 * (shouldn't happen for a city `lookupCitiesForState` itself returned, since both come from the
 * same table). 92.6% of (state, city) pairs resolve to exactly one ZIP; callers auto-fill in that
 * case and only show a picker for the remainder (docs/plans/demo-6-signup-prefill-and-polish-plan.md
 * item 8). */
export async function lookupZipsForCity(state: string, city: string): Promise<string[]> {
  return getCityZipIndex().get(`${state}|${city}`) ?? [];
}
