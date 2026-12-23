// Fixed phrases the model must use verbatim, and the stream trailer the server appends. Shared by
// the prompt, the route and (Step 4) the UI — keep free of server-only imports.
export const NOT_FOUND = 'I couldn’t find this in your course material.';
export const QUIZ_REDIRECT =
  "I can't help with quiz answers. Review the lesson and try the quiz yourself.";
export const GENERAL_REFUSAL = 'I can only answer questions about your NFCAP course material.';

// Admin panel only. Links must be a sub-page of /admin or the UI leaves them as plain text.
export const ADMIN_REFUSAL = 'I can only answer questions about course content, the admin portal and totals.';
export const NAMES_REFUSAL =
  'I can give totals, but not names or details about individual learners. You can see them on [Learners](/admin/learners).';
export const TOTALS_FAILED = 'I couldn’t get that number just now.';

/** Separates the streamed answer from a JSON trailer, e.g. `{"cite":"Lesson title"}`. */
export const TRAILER_SEPARATOR = '\u001e';

/** True when the answer came from the lesson text: not a fixed refusal/not-found, no progress tool. */
export function isLessonGrounded(answer: string, usedTools: boolean): boolean {
  if (usedTools) return false;
  const a = answer.trim();
  return a.length > 0 && ![NOT_FOUND, QUIZ_REDIRECT, GENERAL_REFUSAL, ADMIN_REFUSAL, NAMES_REFUSAL, TOTALS_FAILED].some((p) => a.startsWith(p));
}

/** `dropped` (admin only): lessons the material cap cut, so the answer may be incomplete. */
export type Trailer = { cite?: string; href?: string; progress?: boolean; dropped?: number };

/** Splits a (possibly still-streaming) response into answer text and its optional JSON trailer. */
export function splitTrailer(raw: string): { text: string; trailer: Trailer | null } {
  const i = raw.indexOf(TRAILER_SEPARATOR);
  if (i === -1) return { text: raw, trailer: null };
  try {
    return { text: raw.slice(0, i), trailer: JSON.parse(raw.slice(i + 1)) as Trailer };
  } catch {
    return { text: raw.slice(0, i), trailer: null }; // trailer still arriving
  }
}

/** "2 h 14 min" / "9 min" for the rate-limit reset notice. */
export function formatReset(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.max(1, Math.ceil((sec % 3600) / 60));
  return h ? `${h} h ${m} min` : `${m} min`;
}

/** Splits the model's closing `SOURCE: <lesson id>` line (header-panel mode) from the answer. Also
 * used by the UI to hide that line while it is still streaming. */
export function splitSource(raw: string): { text: string; sourceId: string | null } {
  const i = raw.search(/\n\s*SOURCE:/);
  if (i === -1) return { text: raw, sourceId: null };
  const id = /SOURCE:\s*\[?([A-Za-z0-9_-]+)\]?/.exec(raw.slice(i))?.[1] ?? null;
  return { text: raw.slice(0, i).trimEnd(), sourceId: id };
}
