import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAutosaver } from '@/lib/autosave';

describe('createAutosaver', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const ok = { ok: true } as const;

  it('writes once, with the last value, after two quick edits', async () => {
    const writes: string[] = [];
    const saver = createAutosaver();
    const edit = (v: string) =>
      saver.schedule('a', async () => {
        writes.push(v);
        return ok;
      });
    edit('one');
    await vi.advanceTimersByTimeAsync(400);
    edit('two');
    await vi.advanceTimersByTimeAsync(800);
    expect(writes).toEqual(['two']);
    expect(saver.dirty()).toBe(false);
  });

  it('stays dirty after a failed write and retries it on flush', async () => {
    let fail = true;
    let calls = 0;
    const saver = createAutosaver();
    saver.schedule('a', async () => {
      calls++;
      return fail ? { ok: false, error: 'nope' } : ok;
    });
    await vi.advanceTimersByTimeAsync(800);
    expect(saver.status()).toBe('error');
    expect(saver.dirty()).toBe(true);
    fail = false;
    await saver.flush();
    expect(calls).toBe(2);
    expect(saver.status()).toBe('saved');
  });

  it('treats a thrown write (network down) as a failure', async () => {
    const saver = createAutosaver();
    saver.schedule('a', async () => {
      throw new Error('offline');
    });
    await vi.advanceTimersByTimeAsync(800);
    expect(saver.dirty()).toBe(true);
  });

  it('never runs two writes for one key at once; the later edit lands last', async () => {
    const events: string[] = [];
    let release!: () => void;
    const saver = createAutosaver();
    saver.schedule('a', async () => {
      events.push('start one');
      await new Promise<void>((r) => (release = r));
      events.push('end one');
      return ok;
    });
    await vi.advanceTimersByTimeAsync(800);
    saver.schedule(
      'a',
      async () => {
        events.push('two');
        return ok;
      },
      { now: true },
    );
    await vi.advanceTimersByTimeAsync(0);
    expect(events).toEqual(['start one']);
    expect(saver.dirty()).toBe(true);
    release();
    await saver.flush();
    expect(events).toEqual(['start one', 'end one', 'two']);
  });

  it('drops a pending write when its key is discarded', async () => {
    let calls = 0;
    const saver = createAutosaver();
    saver.schedule('a', async () => {
      calls++;
      return ok;
    });
    saver.discard('a');
    await vi.advanceTimersByTimeAsync(2000);
    expect(calls).toBe(0);
    expect(saver.dirty()).toBe(false);
  });
});
