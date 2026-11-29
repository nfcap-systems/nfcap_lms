'use client';

import { useActionState, useEffect, useMemo, useState, type CSSProperties } from 'react';
import { useRouter } from 'next/navigation';
import NextLink from 'next/link';
import Image from 'next/image';
import { Center } from '@astryxdesign/core/Center';
import { VStack, HStack } from '@astryxdesign/core/Layout';
import { Card } from '@astryxdesign/core/Card';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { InputGroup, InputGroupText } from '@astryxdesign/core/InputGroup';
import { Selector } from '@astryxdesign/core/Selector';
import { DateInput } from '@astryxdesign/core/DateInput';
import type { ISODateString } from '@astryxdesign/core/Calendar';
import { Typeahead, createStaticSource, type SearchableItem } from '@astryxdesign/core/Typeahead';
import { Button } from '@astryxdesign/core/Button';
import { Link } from '@astryxdesign/core/Link';
import { Divider } from '@astryxdesign/core/Divider';
import { signup, type AuthFormState } from '@/lib/actions/auth';
import { lookupZipCityState, lookupCitiesForState } from '@/lib/actions/zip-lookup';
import { SIGNUP_STEP1_KEY, type SignupStep1 } from '../signup-step1-storage';

const ZIP_PATTERN = /^\d{5}$/;

const pageStyle: CSSProperties = {
  minHeight: '100vh',
  backgroundImage:
    'linear-gradient(rgba(15, 17, 21, 0.6), rgba(15, 17, 21, 0.6)), url(/images/learner/tile-installation.jpg)',
  backgroundSize: 'cover',
  backgroundPosition: 'center',
};

const EMPLOYMENT_OPTIONS = [
  { value: 'Unemployed', label: 'Unemployed' },
  { value: 'Employed part-time', label: 'Employed part-time' },
  { value: 'Employed full-time', label: 'Employed full-time' },
  { value: 'Not in labor force', label: 'Not in labor force' },
];

const UI_STATUS_OPTIONS = [
  { value: 'Currently receiving', label: 'Currently receiving' },
  { value: 'Filed, awaiting decision', label: 'Filed, awaiting decision' },
  { value: 'Exhausted in last 6 months', label: 'Exhausted in last 6 months' },
  { value: 'Not applicable', label: 'Not applicable' },
];

// Label = full state name (not the 2-letter code) — a non-native-English, non-technical
// applicant can't be expected to recognize bare postal codes. Value is the code, matching
// existing storage (docs/plans/demo-5-signup-known-set-plan.md).
const STATE_OPTIONS = [
  { value: 'AL', label: 'Alabama' },
  { value: 'AK', label: 'Alaska' },
  { value: 'AZ', label: 'Arizona' },
  { value: 'AR', label: 'Arkansas' },
  { value: 'CA', label: 'California' },
  { value: 'CO', label: 'Colorado' },
  { value: 'CT', label: 'Connecticut' },
  { value: 'DE', label: 'Delaware' },
  { value: 'DC', label: 'District of Columbia' },
  { value: 'FL', label: 'Florida' },
  { value: 'GA', label: 'Georgia' },
  { value: 'HI', label: 'Hawaii' },
  { value: 'ID', label: 'Idaho' },
  { value: 'IL', label: 'Illinois' },
  { value: 'IN', label: 'Indiana' },
  { value: 'IA', label: 'Iowa' },
  { value: 'KS', label: 'Kansas' },
  { value: 'KY', label: 'Kentucky' },
  { value: 'LA', label: 'Louisiana' },
  { value: 'ME', label: 'Maine' },
  { value: 'MD', label: 'Maryland' },
  { value: 'MA', label: 'Massachusetts' },
  { value: 'MI', label: 'Michigan' },
  { value: 'MN', label: 'Minnesota' },
  { value: 'MS', label: 'Mississippi' },
  { value: 'MO', label: 'Missouri' },
  { value: 'MT', label: 'Montana' },
  { value: 'NE', label: 'Nebraska' },
  { value: 'NV', label: 'Nevada' },
  { value: 'NH', label: 'New Hampshire' },
  { value: 'NJ', label: 'New Jersey' },
  { value: 'NM', label: 'New Mexico' },
  { value: 'NY', label: 'New York' },
  { value: 'NC', label: 'North Carolina' },
  { value: 'ND', label: 'North Dakota' },
  { value: 'OH', label: 'Ohio' },
  { value: 'OK', label: 'Oklahoma' },
  { value: 'OR', label: 'Oregon' },
  { value: 'PA', label: 'Pennsylvania' },
  { value: 'RI', label: 'Rhode Island' },
  { value: 'SC', label: 'South Carolina' },
  { value: 'SD', label: 'South Dakota' },
  { value: 'TN', label: 'Tennessee' },
  { value: 'TX', label: 'Texas' },
  { value: 'UT', label: 'Utah' },
  { value: 'VT', label: 'Vermont' },
  { value: 'VA', label: 'Virginia' },
  { value: 'WA', label: 'Washington' },
  { value: 'WV', label: 'West Virginia' },
  { value: 'WI', label: 'Wisconsin' },
  { value: 'WY', label: 'Wyoming' },
];

// Separated from the real city results at the bottom of the dropdown via its own group heading
// (docs/plans/demo-6-signup-prefill-and-polish-plan.md item 6, point 5) — the bundled GeoNames
// dataset won't have every new incorporation/CDP naming edge case, and a closed list must not
// strand a legitimate applicant the way item 4's "never block submission" principle already
// guards against for ZIP.
const CITY_NOT_LISTED_ID = '__city_not_listed__';
const CITY_NOT_LISTED_ITEM: SearchableItem = {
  id: CITY_NOT_LISTED_ID,
  label: "My city isn't listed",
  auxiliaryData: { group: 'Not listed' },
};

// Curated to Contra Costa County, CA's real top non-English languages (census data), per
// docs/wioa/REAL_WORLD_OUTREACH_EMAILS_CONTEXT.md — not a generic national list.
const LANGUAGE_OPTIONS = [
  { value: 'English', label: 'English' },
  { value: 'Spanish', label: 'Spanish' },
  { value: 'Vietnamese', label: 'Vietnamese' },
  { value: 'Mandarin', label: 'Mandarin' },
  { value: 'Punjabi', label: 'Punjabi' },
  { value: 'Tagalog', label: 'Tagalog' },
  { value: 'Other', label: 'Other' },
];

const TRAINING_INTEREST = 'Flooring & Tile Apprenticeship';

// Strips to digits, caps at 10, rebuilds (XXX) XXX-XXXX progressively as the applicant types.
// Recomputed fully from digits on every keystroke rather than patched in place — the standard
// controlled-input masking approach; backspacing through `)`/`-`/space deletes that punctuation
// plus the digit before it in one backspace, same as most US phone masks
// (docs/plans/demo-6-signup-prefill-and-polish-plan.md item 2).
function formatUsPhoneDigits(digits: string): string {
  if (digits.length === 0) return '';
  if (digits.length < 4) return `(${digits}`;
  if (digits.length < 7) return `(${digits.slice(0, 3)}) ${digits.slice(3)}`;
  return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
}

// Computed at render time, not frozen — must stay 18 years back from "today" indefinitely, not
// from whenever this file was written (docs/plans/demo-6-signup-prefill-and-polish-plan.md).
function dobBounds() {
  const today = new Date();
  const max = new Date(today.getFullYear() - 18, today.getMonth(), today.getDate());
  const min = new Date(today.getFullYear() - 100, today.getMonth(), today.getDate());
  const toISODate = (d: Date) => d.toISOString().slice(0, 10) as ISODateString;
  return { min: toISODate(min), max: toISODate(max) };
}

const initialState: AuthFormState = {};

const twoColGridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: '1fr 1fr',
  gap: 12,
};

// ZIP / City / State order (ZIP drives the other two — see the semantic-order comment at its
// usage site). ZIP is short and fixed-width; City and State both need room for full names.
const threeColGridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: '0.8fr 1.3fr 1.3fr',
  gap: 12,
};

/** Groups Step 2's fields into the 3 numbered sections (Option B from
 * temp_ss/mockups/wioa-signup-form-comparison.html) instead of one long flat list — same fields,
 * same validation, just shorter on screen. */
function FormSection({
  step,
  title,
  isLast,
  children,
}: {
  step: number;
  title: string;
  isLast?: boolean;
  children: React.ReactNode;
}) {
  return (
    <VStack gap={3} style={isLast ? undefined : { marginBottom: 4 }}>
      <VStack gap={2}>
        <HStack gap={2} vAlign="center">
          <Text type="body" weight="bold" size="sm">
            {step}
          </Text>
          <Text type="body" weight="bold" size="sm">
            {title}
          </Text>
        </HStack>
        <Divider />
      </VStack>
      {children}
    </VStack>
  );
}

/** LRN-Signup Step 2 of 2 — the WIOA profile fields, reached only from Step 1
 * (SignupAstryx.tsx) checking "pursuing WIOA." Submits the SAME `signup` server action as Step 1
 * does, with Step 1's fields carried along as hidden inputs — one account-creation call either
 * way, just split across two screens per docs/wioa/WIOA_INTEGRATION_PLAN.md Section 5. */
export function SignupWioaAstryx() {
  const router = useRouter();
  const [state, formAction, pending] = useActionState(signup, initialState);

  // Step 1 must have run first — there's no session yet to carry this any other way pre-auth.
  // Read inside an effect, not a lazy initializer: a lazy initializer runs during render, so on
  // the client's very first render it would read sessionStorage and render the full form while
  // the server (no sessionStorage) rendered null — a hydration mismatch. Starting at null on both
  // sides and filling in on mount keeps the first render identical. Left in sessionStorage rather
  // than cleared on read: Step 1's own "Back" prefill (SignupAstryx.tsx) depends on it still being
  // there if the learner goes back from here. It's per-tab, never reaches the server, and clears
  // itself when the tab closes either way.
  const [step1, setStep1] = useState<SignupStep1 | null>(null);

  // Redirecting (a navigation side effect, not React state) belongs in an effect.
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(SIGNUP_STEP1_KEY);
      const prefill = raw ? (JSON.parse(raw) as SignupStep1) : null;
      if (prefill) {
        // Syncing from sessionStorage, an external store unreadable during SSR — this is the
        // one-time hydration-safe read, not state derived from props/state.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setStep1(prefill);
      } else {
        router.replace('/signup');
      }
    } catch {
      router.replace('/signup');
    }
  }, [router]);

  const [dateOfBirth, setDateOfBirth] = useState<ISODateString | undefined>(undefined);
  const dobLimits = dobBounds();
  const [mobilePhoneDigits, setMobilePhoneDigits] = useState('');
  const [streetAddress, setStreetAddress] = useState('');
  const [city, setCity] = useState('');
  const [state2, setState2] = useState('CA');
  const [zip, setZip] = useState('');
  // Tracks the ZIP that produced the current city/state auto-fill, so a later manual edit to City
  // or State isn't silently overwritten by a stale lookup, and so an unresolved ZIP is visible as
  // "not found" (docs/plans/demo-6-signup-prefill-and-polish-plan.md item 4: fall back to manual
  // entry, never block submission).
  const [zipLookupState, setZipLookupState] = useState<'idle' | 'found' | 'not-found'>('idle');
  // "Edit" escape hatch: an applicant can override an auto-filled City/State that's wrong, without
  // having to change the ZIP that produced it. Resets whenever the ZIP itself changes.
  const [cityStateOverride, setCityStateOverride] = useState(false);
  const zipFormatValid = ZIP_PATTERN.test(zip);
  // Gated on zipFormatValid too, not just zipLookupState, so editing the ZIP away from a resolved
  // one immediately drops the stale "found" message/lock without needing its own effect+setState.
  const zipResolved = zipLookupState === 'found' && zipFormatValid;
  const cityStateLocked = zipResolved && !cityStateOverride;

  useEffect(() => {
    if (!zipFormatValid) return;
    let cancelled = false;
    lookupZipCityState(zip).then((result) => {
      if (cancelled) return;
      if (result) {
        setCity(result.city);
        setState2(result.state);
        setZipLookupState('found');
      } else {
        setZipLookupState('not-found');
      }
    });
    return () => {
      cancelled = true;
    };
  }, [zip, zipFormatValid]);

  // City-as-dependent-dropdown-on-State (docs/plans/demo-6-signup-prefill-and-polish-plan.md item
  // 6) — only relevant off the ZIP-first path (!cityStateLocked); the ZIP-resolved happy path
  // above is untouched. `cityOptions` holds the selected State's distinct city list;
  // `cityListUnavailable` and `cityNotListedChosen` both fall through to the same plain free-text
  // City field (point 3 and point 5 of the plan resolve to one shared fallback UI).
  const [cityOptions, setCityOptions] = useState<string[]>([]);
  const [cityListUnavailable, setCityListUnavailable] = useState(false);
  const [cityNotListedChosen, setCityNotListedChosen] = useState(false);

  useEffect(() => {
    if (cityStateLocked || !state2) return;
    let cancelled = false;
    lookupCitiesForState(state2)
      .then((cities) => {
        if (cancelled) return;
        setCityOptions(cities);
        setCityListUnavailable(false);
      })
      .catch(() => {
        if (cancelled) return;
        setCityListUnavailable(true);
      });
    return () => {
      cancelled = true;
    };
  }, [state2, cityStateLocked]);

  const citySearchSource = useMemo(() => {
    const base = createStaticSource(cityOptions.map((c): SearchableItem => ({ id: c, label: c })));
    return {
      // `base.search` is typed as possibly async (the SearchSource interface allows it, even
      // though createStaticSource's own implementation is synchronous) — awaiting keeps this
      // correct either way rather than assuming the concrete implementation never changes.
      search: async (query: string) => {
        const matches = await base.search(query);
        return [...matches, CITY_NOT_LISTED_ITEM];
      },
      bootstrap: () => [] as SearchableItem[],
    };
  }, [cityOptions]);

  const [preferredLanguage, setPreferredLanguage] = useState('English');
  const [otherLanguage, setOtherLanguage] = useState('');
  const [employmentStatus, setEmploymentStatus] = useState('');
  const [unemploymentInsuranceStatus, setUnemploymentInsuranceStatus] = useState('');

  // @astryxdesign/core's TextInput/Selector/DateInput only set aria-required, never the native
  // `required` attribute (see src/lib/validation.ts), so this form gets no browser-level
  // blocking on its own — these checks replace it. employmentStatus/unemploymentInsuranceStatus/
  // preferredLanguage are deliberately not required here, matching the form's own field markup.
  const zipFormatInvalid = zip.length > 0 && !ZIP_PATTERN.test(zip);
  const canSubmit =
    Boolean(dateOfBirth) &&
    mobilePhoneDigits.length === 10 &&
    streetAddress.trim() !== '' &&
    city.trim() !== '' &&
    state2.trim() !== '' &&
    zip.trim() !== '' &&
    !zipFormatInvalid;

  if (!step1) return null;

  return (
    <Center role="main" axis="both" padding={6} style={pageStyle}>
      <Card padding={8} width="100%" maxWidth={560}>
        <form action={formAction}>
          <input type="hidden" name="name" value={step1.name} />
          <input type="hidden" name="email" value={step1.email} />
          <input type="hidden" name="password" value={step1.password} />
          <input type="hidden" name="pursuingWioa" value="on" />
          <input type="hidden" name="dateOfBirth" value={dateOfBirth ?? ''} />
          <input type="hidden" name="trainingApprenticeshipInterest" value={TRAINING_INTEREST} />
          {/* City's visible control changes shape (locked display / Typeahead / free-text
              fallback) depending on path, so submission goes through one hidden input instead of
              relying on whichever control is currently rendered to carry `htmlName` itself. */}
          <input type="hidden" name="city" value={city} />
          <input
            type="hidden"
            name="mobilePhone"
            value={mobilePhoneDigits.length === 10 ? `+1${mobilePhoneDigits}` : ''}
          />
          <VStack gap={4} hAlign="stretch">
            <VStack gap={3} hAlign="center">
              <Image src="/nfcap-logo.png" alt="NFCAP" width={160} height={18} priority />
              <VStack gap={1} hAlign="center">
                <Text type="display-1" as="h1">
                  WIOA funding details
                </Text>
                <div style={{ textAlign: 'center' }}>
                  <Text as="span" type="body" color="secondary" size="sm">
                    Step 2 of 2 for your{' '}
                  </Text>
                  <Text as="span" type="body" color="secondary" size="sm" weight="bold">
                    {TRAINING_INTEREST}
                  </Text>
                  <Text as="span" type="body" color="secondary" size="sm">
                    {' '}application — these details are used to match you to your local workforce
                    board; they&apos;re not shared anywhere else in the app.
                  </Text>
                </div>
              </VStack>
            </VStack>

            <FormSection step={1} title="Personal & contact">
              <div style={twoColGridStyle}>
                <DateInput
                  label="Date of birth"
                  isRequired
                  width="100%"
                  presentation="native"
                  min={dobLimits.min}
                  max={dobLimits.max}
                  value={dateOfBirth}
                  onChange={setDateOfBirth}
                />

                <InputGroup label="Mobile phone" isRequired style={{ width: '100%' }}>
                  <InputGroupText>+1</InputGroupText>
                  <TextInput
                    label="Number"
                    isLabelHidden
                    type="tel"
                    inputMode="numeric"
                    autoComplete="tel-national"
                    value={formatUsPhoneDigits(mobilePhoneDigits)}
                    onChange={(v) => setMobilePhoneDigits(v.replace(/\D/g, '').slice(0, 10))}
                  />
                </InputGroup>
              </div>

              <Selector
                label="Preferred language"
                width="100%"
                options={LANGUAGE_OPTIONS}
                value={preferredLanguage}
                onChange={(v) => setPreferredLanguage(v ?? '')}
              />
              {preferredLanguage === 'Other' && (
                <TextInput
                  label="Which language?"
                  width="100%"
                  value={otherLanguage}
                  onChange={setOtherLanguage}
                />
              )}
              <input
                type="hidden"
                name="preferredLanguage"
                value={preferredLanguage === 'Other' ? otherLanguage : preferredLanguage}
              />
            </FormSection>

            <FormSection step={2} title="Address">
              <TextInput
                label="Street address"
                htmlName="streetAddress"
                autoComplete="address-line1"
                isRequired
                width="100%"
                value={streetAddress}
                onChange={setStreetAddress}
              />

              {/* ZIP first — it's the field that drives the other two (semantic order: the
                  applicant provides the one piece of information that determines the rest, see
                  docs/plans/demo-6-signup-prefill-and-polish-plan.md item 4). */}
              <div style={threeColGridStyle}>
                <TextInput
                  label="ZIP code"
                  htmlName="zip"
                  inputMode="numeric"
                  autoComplete="postal-code"
                  isRequired
                  width="100%"
                  value={zip}
                  onChange={(v) => {
                    setZip(v);
                    setCityStateOverride(false);
                  }}
                  status={
                    zipFormatInvalid
                      ? { type: 'error', message: 'Enter a 5-digit ZIP code.' }
                      : undefined
                  }
                />
                {cityStateLocked || cityListUnavailable || cityNotListedChosen ? (
                  // Locked (ZIP-resolved, unedited): plain disabled display, unchanged from item
                  // 4. Off that path, the same free-text TextInput is also the fallback for a
                  // failed city-list fetch and for "My city isn't listed" (item 6, points 3 and 5
                  // share this one fallback UI).
                  <TextInput
                    label="City"
                    autoComplete="address-level2"
                    isRequired
                    isDisabled={cityStateLocked}
                    width="100%"
                    value={city}
                    onChange={setCity}
                  />
                ) : !state2 ? (
                  // Grid order stays ZIP/City/State on every path (item 6, point 3) — City is
                  // disabled with a placeholder instead of being reordered after State.
                  <TextInput
                    label="City"
                    isRequired
                    isDisabled
                    width="100%"
                    value=""
                    onChange={() => {}}
                    placeholder="Select a state first"
                  />
                ) : (
                  <Typeahead
                    label="City"
                    isRequired
                    width="100%"
                    searchSource={citySearchSource}
                    // Full state name ("...in California") measured wider than the 3-col
                    // grid's City field and clipped mid-word with no ellipsis (native
                    // placeholder overflow is just hidden, not truncated) — the 2-letter
                    // code keeps this a fixed, short width regardless of which state is
                    // picked, and the State field right next to it already spells it out.
                    placeholder={`Search ${cityOptions.length} cities in ${state2}`}
                    value={city ? { id: city, label: city } : null}
                    onChange={(item) => {
                      if (!item) {
                        setCity('');
                      } else if (item.id === CITY_NOT_LISTED_ID) {
                        setCity('');
                        setCityNotListedChosen(true);
                      } else {
                        setCity(item.label);
                      }
                    }}
                  />
                )}
                <Selector
                  label="State"
                  htmlName="state"
                  isRequired
                  isDisabled={cityStateLocked}
                  width="100%"
                  hasSearch
                  options={STATE_OPTIONS}
                  placeholder="Select one"
                  value={state2}
                  onChange={(v) => {
                    setState2(v ?? '');
                    // A City picked under the previous State must not survive unexamined under
                    // the new one (item 6, point 1) — only relevant off the ZIP-locked path,
                    // which is the only path where this Selector is enabled anyway.
                    setCity('');
                    setCityNotListedChosen(false);
                  }}
                />
              </div>
              {zipResolved && (
                <HStack gap={2} vAlign="center">
                  <Text type="supporting" color="secondary" size="sm">
                    City and State filled in from your ZIP code.
                  </Text>
                  {!cityStateOverride && (
                    <Link
                      href="#"
                      type="supporting"
                      onClick={(e) => {
                        e.preventDefault();
                        setCityStateOverride(true);
                      }}
                    >
                      Not correct? Edit
                    </Link>
                  )}
                </HStack>
              )}
            </FormSection>

            <FormSection step={3} title="Employment status" isLast>
              {/* Both Selectors now carry label + control only, nothing else — that's what kept
                  label row 1 / control row 2 lined up across the two columns (the earlier
                  bottom-align fix matched the select boxes but pushed "Employment status"'s own
                  label out of line with "Unemployment insurance status"'s). The UI-status
                  clarification moves to a shared caption below the row instead of living inside
                  one Selector's `description`, which is what broke the row height in the first
                  place. */}
              <div style={twoColGridStyle}>
                <Selector
                  label="Employment status"
                  htmlName="employmentStatus"
                  width="100%"
                  options={EMPLOYMENT_OPTIONS}
                  placeholder="Select one"
                  value={employmentStatus}
                  onChange={(v) => setEmploymentStatus(v ?? '')}
                />

                <Selector
                  label="Unemployment insurance status"
                  htmlName="unemploymentInsuranceStatus"
                  width="100%"
                  options={UI_STATUS_OPTIONS}
                  placeholder="Select one"
                  value={unemploymentInsuranceStatus}
                  onChange={(v) => setUnemploymentInsuranceStatus(v ?? '')}
                />
              </div>
              <Text type="supporting" color="secondary" size="sm">
                Unemployment insurance status: have you filed for, received, or exhausted UI in
                the last 6 months?
              </Text>
            </FormSection>

            {state.error && (
              <Text type="supporting" color="primary">
                {state.error}
              </Text>
            )}

            <Button
              label={pending ? 'Creating account…' : 'Create account'}
              type="submit"
              variant="primary"
              size="lg"
              isLoading={pending}
              isDisabled={pending || !canSubmit}
            />

            <VStack hAlign="center">
              <Link href="/signup" as={NextLink} type="supporting">
                &larr; Back
              </Link>
            </VStack>
          </VStack>
        </form>
      </Card>
    </Center>
  );
}
