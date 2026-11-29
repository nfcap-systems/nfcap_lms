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
import { Button } from '@astryxdesign/core/Button';
import { Link } from '@astryxdesign/core/Link';
import { Divider } from '@astryxdesign/core/Divider';
import { signup, type AuthFormState } from '@/lib/actions/auth';
import { lookupCitiesForState, lookupZipsForCity } from '@/lib/actions/zip-lookup';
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

// Appended as the last option in City's own dropdown (docs/plans/demo-6-signup-prefill-and-
// polish-plan.md item 6, point 5, restyled to a plain Selector below) — the bundled GeoNames
// dataset won't have every new incorporation/CDP naming edge case, and a closed list must not
// strand a legitimate applicant the way item 4's "never block submission" principle already
// guards against for ZIP.
const CITY_NOT_LISTED_ID = '__city_not_listed__';
const CITY_NOT_LISTED_OPTION = { value: CITY_NOT_LISTED_ID, label: "My city isn't listed" };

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

// State / City / ZIP order (State drives City, City drives ZIP — see the semantic-order comment
// at the usage site; replaces the old ZIP-first flow, docs/plans/demo-6-signup-prefill-and-polish-
// plan.md item 8). State and City both need room for full names; ZIP is short and fixed-width.
const threeColGridStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: '1.2fr 1.2fr 1fr',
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
  // Empty, not a hardcoded 'CA' — a non-empty default silently defeated the "Select a state
  // first" disabled-City placeholder below, so every applicant landed on the full city-search
  // Typeahead before ever touching ZIP (docs/plans/demo-6-signup-prefill-and-polish-plan.md
  // item 7, point 1).
  const [state2, setState2] = useState('');
  const [zip, setZip] = useState('');

  // City-as-dependent-dropdown-on-State (docs/plans/demo-6-signup-prefill-and-polish-plan.md item
  // 6). `cityOptions` holds the selected State's distinct city list; `cityListUnavailable` and
  // `cityNotListedChosen` both fall through to the same plain free-text City field (point 3 and
  // point 5 of the plan resolve to one shared fallback UI).
  const [cityOptions, setCityOptions] = useState<string[]>([]);
  const [cityListUnavailable, setCityListUnavailable] = useState(false);
  const [cityNotListedChosen, setCityNotListedChosen] = useState(false);

  useEffect(() => {
    if (!state2) return;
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
  }, [state2]);

  // ZIP-as-dependent-dropdown-on-City (docs/plans/demo-6-signup-prefill-and-polish-plan.md item 8)
  // — replaces the old ZIP-first autofill entirely. `zipOptions` holds the picked City's ZIP list;
  // 92.6% of cities resolve to exactly one, auto-filled into an editable field (`zipAutoFilled`
  // drives the confirmation line below); the remainder get a real picker. `cityNotListedChosen`/
  // `cityListUnavailable` (item 6's own fallback) drop ZIP into the same unvalidated free-text
  // fallback as City, never blocking submission on a city this dataset doesn't know.
  const [zipOptions, setZipOptions] = useState<string[]>([]);
  const [zipListUnavailable, setZipListUnavailable] = useState(false);
  const [zipAutoFilled, setZipAutoFilled] = useState(false);

  useEffect(() => {
    if (!state2 || !city || cityNotListedChosen) return;
    let cancelled = false;
    lookupZipsForCity(state2, city)
      .then((zips) => {
        if (cancelled) return;
        if (zips.length === 0) {
          // Shouldn't happen for a city this dataset itself produced, but the same
          // never-block-submission principle applies if it ever does.
          setZipListUnavailable(true);
          setZipOptions([]);
          setZipAutoFilled(false);
        } else if (zips.length === 1) {
          setZipListUnavailable(false);
          setZipOptions(zips);
          setZip(zips[0]);
          setZipAutoFilled(true);
        } else {
          setZipListUnavailable(false);
          setZipOptions(zips);
          setZip('');
          setZipAutoFilled(false);
        }
      })
      .catch(() => {
        if (cancelled) return;
        setZipListUnavailable(true);
        setZipOptions([]);
        setZipAutoFilled(false);
      });
    return () => {
      cancelled = true;
    };
  }, [state2, city, cityNotListedChosen]);

  // Plain dropdown, not search-gated (user feedback 2026-11-29: City should behave like State's
  // own Selector — open to a browsable list immediately, search optional via `hasSearch`, not a
  // Typeahead that shows nothing until you type). "My city isn't listed" is just the list's last
  // option, same as State has no special grouping of its own.
  const cityOptionList = useMemo(
    () => [...cityOptions.map((c) => ({ value: c, label: c })), CITY_NOT_LISTED_OPTION],
    [cityOptions],
  );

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
          {/* City's and ZIP's visible controls each change shape depending on path, so submission
              goes through hidden inputs instead of relying on whichever control is currently
              rendered to carry `htmlName` itself. */}
          <input type="hidden" name="city" value={city} />
          <input type="hidden" name="zip" value={zip} />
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
                  {/* Background matched to the input's own wrapper (`--color-background-surface`,
                      the same token Field itself uses) instead of InputGroupText's default muted
                      grey — reads as "+1" inline within one field rather than a separate boxed
                      segment. */}
                  <InputGroupText style={{ backgroundColor: 'var(--color-background-surface)' }}>
                    +1
                  </InputGroupText>
                  <TextInput
                    label="Number"
                    isLabelHidden
                    type="tel"
                    inputMode="numeric"
                    autoComplete="tel-national"
                    placeholder="(XXX) XXX-XXXX"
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

              {/* State drives City, City drives ZIP (semantic order: the applicant provides the
                  one piece of information that determines the next, left to right — replaces the
                  old ZIP-first flow, docs/plans/demo-6-signup-prefill-and-polish-plan.md item 8). */}
              <div style={threeColGridStyle}>
                <Selector
                  label="State"
                  htmlName="state"
                  isRequired
                  width="100%"
                  hasSearch
                  options={STATE_OPTIONS}
                  placeholder="Select one"
                  value={state2}
                  onChange={(v) => {
                    setState2(v ?? '');
                    // A City (and the ZIP it implied) picked under the previous State must not
                    // survive unexamined under the new one (item 6, point 1, extended to ZIP).
                    setCity('');
                    setCityNotListedChosen(false);
                    setZip('');
                    setZipOptions([]);
                    setZipAutoFilled(false);
                  }}
                />
                {cityListUnavailable || cityNotListedChosen ? (
                  // Fallback for a failed city-list fetch and for "My city isn't listed" (item 6,
                  // points 3 and 5 share this one plain free-text City).
                  <TextInput
                    label="City"
                    autoComplete="address-level2"
                    isRequired
                    width="100%"
                    value={city}
                    onChange={setCity}
                  />
                ) : !state2 ? (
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
                  <Selector
                    label="City"
                    isRequired
                    width="100%"
                    hasSearch
                    options={cityOptionList}
                    placeholder="Select one"
                    value={city}
                    onChange={(v) => {
                      // A ZIP implied by the previous City must not survive unexamined under the
                      // new one — the ZIP effect re-resolves once `city` changes, but clearing
                      // immediately avoids a stale ZIP flashing while that fetch is in flight.
                      setZip('');
                      setZipOptions([]);
                      setZipAutoFilled(false);
                      if (v === CITY_NOT_LISTED_ID) {
                        setCity('');
                        setCityNotListedChosen(true);
                      } else {
                        setCity(v ?? '');
                      }
                    }}
                  />
                )}
                {cityListUnavailable || cityNotListedChosen || zipListUnavailable ? (
                  // Same "never block submission" fallback as City itself — once City is free
                  // text, or this city's own ZIP lookup failed/came back empty, there's nothing
                  // to look ZIP up by, so ZIP is too
                  // (docs/plans/demo-6-signup-prefill-and-polish-plan.md item 8, point 3).
                  <TextInput
                    label="ZIP code"
                    inputMode="numeric"
                    autoComplete="postal-code"
                    isRequired
                    width="100%"
                    value={zip}
                    onChange={setZip}
                    status={
                      zipFormatInvalid
                        ? { type: 'error', message: 'Enter a 5-digit ZIP code.' }
                        : undefined
                    }
                  />
                ) : !city ? (
                  <TextInput
                    label="ZIP code"
                    isRequired
                    isDisabled
                    width="100%"
                    value=""
                    onChange={() => {}}
                    placeholder="Select a city first"
                  />
                ) : zipOptions.length > 1 ? (
                  <Selector
                    label="ZIP code"
                    isRequired
                    width="100%"
                    hasSearch
                    options={zipOptions.map((z) => ({ value: z, label: z }))}
                    placeholder="Select one"
                    value={zip}
                    onChange={(v) => setZip(v ?? '')}
                  />
                ) : (
                  // Single-ZIP city (92.6% of them): auto-filled by the effect above, left
                  // editable rather than locked — the confirmation line below says where it came
                  // from, matching the convention every other auto-fill on this form uses.
                  <TextInput
                    label="ZIP code"
                    inputMode="numeric"
                    autoComplete="postal-code"
                    isRequired
                    width="100%"
                    value={zip}
                    onChange={(v) => {
                      setZip(v);
                      setZipAutoFilled(false);
                    }}
                    status={
                      zipFormatInvalid
                        ? { type: 'error', message: 'Enter a 5-digit ZIP code.' }
                        : undefined
                    }
                  />
                )}
              </div>
              {zipAutoFilled && !cityListUnavailable && !cityNotListedChosen && (
                <Text type="supporting" color="secondary" size="sm">
                  ZIP filled in from your city.
                </Text>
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
