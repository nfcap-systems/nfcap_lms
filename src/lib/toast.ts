import { toast } from 'sonner';

/** Server actions following the `WioaActionResult`-style `{ ok, error }` pattern
 * (`CLAUDE.md`'s "Error handling convention") return a single human-readable string. Many of
 * those messages are a short headline plus supporting detail joined with an em dash, e.g.
 * "Cannot mark this case WIOA Eligible — the following documents still need to be accepted: ...".
 * Splitting on that separator turns one raw run-on sentence into a toast title + description
 * instead of a single bold wall of text — the rest of the message is unchanged. */
function splitActionError(message: string): { title: string; description?: string } {
  const separatorIndex = message.indexOf(' — ');
  if (separatorIndex === -1) return { title: message };
  return {
    title: message.slice(0, separatorIndex),
    description: message.slice(separatorIndex + 3),
  };
}

/** Use in place of `toast.error(result.error)` wherever a Server Action's `{ ok, error }` result
 * is shown to the user — gives a structured title/description toast instead of one long string. */
export function showActionError(message: string) {
  const { title, description } = splitActionError(message);
  toast.error(title, description ? { description } : undefined);
}
