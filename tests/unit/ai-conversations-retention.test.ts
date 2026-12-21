import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));
vi.mock('@/lib/supabase/wioa-storage', () => ({ deleteWioaDocumentFile: vi.fn() }));
vi.mock('@/lib/actions/audit', () => ({ logAuditEvent: vi.fn() }));

import { AI_RETENTION_DAYS, aiRetentionCutoff } from '@/lib/actions/retention';

describe('aiRetentionCutoff', () => {
  it('is exactly AI_RETENTION_DAYS (90) before now', () => {
    const now = new Date('2026-12-18T12:00:00Z');
    expect(AI_RETENTION_DAYS).toBe(90);
    expect(now.getTime() - aiRetentionCutoff(now).getTime()).toBe(90 * 24 * 3600 * 1000);
  });
});
