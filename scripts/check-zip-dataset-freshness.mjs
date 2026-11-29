#!/usr/bin/env node
/**
 * Non-blocking staleness check for the bundled US ZIP->city/state lookup
 * (src/lib/data/zip-lookup/us-zip-city-state.json, sourced from GeoNames, CC BY 4.0), used by
 * DEMO-6's ZIP autofill (docs/plans/demo-6-signup-prefill-and-polish-plan.md item 4). ZIPs get
 * added/retired over time; rather than rely on anyone remembering a quarterly refresh (which rots
 * silently on a one-builder team), this prints a warning once the dataset is stale — same shape as
 * the existing `prisma migrate status` check this runs alongside in `predev`.
 *
 * Warning only, never fails the command: a stale dataset degrades gracefully (unmatched ZIPs fall
 * back to manual City/State entry), it doesn't break anything.
 */

const STALE_AFTER_DAYS = 100; // quarterly (~90 days) + slack

const { GENERATED_AT } = await import('../src/lib/data/zip-lookup/meta.mjs');

const generated = new Date(GENERATED_AT);
const ageDays = Math.floor((Date.now() - generated.getTime()) / (1000 * 60 * 60 * 24));

if (ageDays > STALE_AFTER_DAYS) {
  console.warn(
    `\n⚠ src/lib/data/zip-lookup/us-zip-city-state.json is ${ageDays} days old (generated ` +
      `${GENERATED_AT}) — past the ${STALE_AFTER_DAYS}-day refresh window. Re-pull from ` +
      'https://download.geonames.org/export/zip/US.zip, regenerate the lookup, and update ' +
      "GENERATED_AT in src/lib/data/zip-lookup/meta.mjs. Doesn't block anything — unmatched ZIPs " +
      'already fall back to manual entry — but the dataset is going stale.\n',
  );
}
