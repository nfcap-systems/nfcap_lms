// shortcut: per server instance, in memory — limits multiply across replicas and reset on restart;
// move to a shared store (Redis/DB) before real traffic (docs/plans/ai-lesson-assistant-build-plan.md).
export const MAX_MESSAGES = 30;
export const WINDOW_MS = 60 * 60 * 1000;

const hits = new Map<string, number[]>();

/** Records one message for the user; false when they are over the rolling-window cap. */
export function allowMessage(userId: string, now = Date.now()): boolean {
  const recent = (hits.get(userId) ?? []).filter((t) => now - t < WINDOW_MS);
  if (recent.length >= MAX_MESSAGES) {
    hits.set(userId, recent);
    return false;
  }
  recent.push(now);
  hits.set(userId, recent);
  return true;
}

export function resetRateLimitForTests() {
  hits.clear();
}
