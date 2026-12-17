// Fixed phrases the model must use verbatim, and the stream trailer the server appends. Shared by
// the prompt, the route and (Step 4) the UI — keep free of server-only imports.
export const NOT_FOUND = "I couldn't find that in this lesson.";
export const QUIZ_REDIRECT =
  "I can't help with quiz answers. Review the lesson and try the quiz yourself.";
export const GENERAL_REFUSAL = 'I can only help with what is in this lesson.';

/** Separates the streamed answer from a JSON trailer, e.g. `{"cite":"Lesson title"}`. */
export const TRAILER_SEPARATOR = '\u001e';

/** True when the answer came from the lesson text: not a fixed refusal/not-found, no progress tool. */
export function isLessonGrounded(answer: string, usedTools: boolean): boolean {
  if (usedTools) return false;
  const a = answer.trim();
  return a.length > 0 && ![NOT_FOUND, QUIZ_REDIRECT, GENERAL_REFUSAL].some((p) => a.startsWith(p));
}
