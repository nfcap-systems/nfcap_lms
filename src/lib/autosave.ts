/** Debounced, per-key serialized autosave for the course editor
 * (docs/superpowers/specs/2026-12-16-course-editor-design.md, goal 3). */

type Result = { ok: true } | { ok: false; error: string };
type Save = () => Promise<Result>;
export type AutosaveStatus = 'idle' | 'saving' | 'saved' | 'error';

type Entry = {
  pending?: Save;
  timer?: ReturnType<typeof setTimeout>;
  running?: Promise<void>;
  failed?: boolean;
};

export function createAutosaver(
  opts: {
    delay?: number;
    onStatus?: (s: AutosaveStatus) => void;
    onError?: (message: string) => void;
  } = {},
) {
  const { delay = 800 } = opts;
  const entries = new Map<string, Entry>();
  let status: AutosaveStatus = 'idle';

  const dirty = () => [...entries.values()].some((e) => e.pending || e.running);
  function report() {
    const all = [...entries.values()];
    const next = all.some((e) => e.failed) ? 'error' : dirty() ? 'saving' : 'saved';
    if (next === status) return;
    status = next;
    opts.onStatus?.(next);
  }

  function run(e: Entry): Promise<void> {
    clearTimeout(e.timer);
    if (e.running) return e.running.then(() => (e.pending && !e.failed ? run(e) : undefined));
    const save = e.pending;
    if (!save) return Promise.resolve();
    e.pending = undefined;
    e.failed = false;
    e.running = (async () => {
      let result: Result;
      try {
        result = await save();
      } catch {
        result = { ok: false, error: 'Could not save. Check your connection.' };
      }
      e.running = undefined;
      if (!result.ok) {
        // Keep it for the next edit or flush to retry, unless a newer edit already replaced it.
        e.pending ??= save;
        e.failed = true;
        opts.onError?.(result.error);
      }
      report();
    })();
    report();
    return e.running;
  }

  return {
    status: () => status,
    dirty,
    schedule(key: string, save: Save, { now = false } = {}) {
      let e = entries.get(key);
      if (!e) entries.set(key, (e = {}));
      const entry = e;
      clearTimeout(entry.timer);
      entry.pending = save;
      entry.failed = false;
      report();
      if (now) void run(entry);
      else entry.timer = setTimeout(() => void run(entry), delay);
    },
    async flush() {
      await Promise.all([...entries.values()].map(run));
    },
    discard(key: string) {
      clearTimeout(entries.get(key)?.timer);
      entries.delete(key);
      report();
    },
  };
}
