import { describe, expect, it } from 'vitest';
import { Webhook } from 'svix';
import type { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { POST, verifyResendSignature } from '@/app/api/webhooks/resend/route';
import { createWioaMasterCase, fakeUserId } from '../setup/fixtures';

const TEST_SECRET = 'whsec_' + Buffer.from('test-secret-00000000000000').toString('base64');

/** svix's `Webhook.sign()` returns the signature string itself (`v1,<base64>`), not a headers
 * object — building the full header set it expects at verify time. */
function signHeaders(msgId: string, timestamp: Date, payload: string, secret = TEST_SECRET) {
  const signature = new Webhook(secret).sign(msgId, timestamp, payload);
  return {
    'svix-id': msgId,
    'svix-timestamp': String(Math.floor(timestamp.getTime() / 1000)),
    'svix-signature': signature,
  };
}

describe('verifyResendSignature', () => {
  it('returns the parsed event when the signature is valid', () => {
    const payload = JSON.stringify({ type: 'email.bounced', data: { email_id: 'msg_123' } });
    const headers = signHeaders('msg_123', new Date(), payload);
    const result = verifyResendSignature(payload, headers, TEST_SECRET);
    expect(result).toEqual({ type: 'email.bounced', data: { email_id: 'msg_123' } });
  });

  it('returns null when the signature does not match', () => {
    const result = verifyResendSignature(
      JSON.stringify({ type: 'email.bounced', data: { email_id: 'msg_123' } }),
      { 'svix-id': 'msg_123', 'svix-timestamp': String(Math.floor(Date.now() / 1000)), 'svix-signature': 'v1,bogus' },
      TEST_SECRET,
    );
    expect(result).toBeNull();
  });
});

describe('POST /api/webhooks/resend', () => {
  it('marks the matching WioaCommunication row BOUNCED', async () => {
    const learnerId = fakeUserId();
    const masterCase = await createWioaMasterCase({ learnerId });
    const comm = await prisma.wioaCommunication.create({
      data: {
        learnerId,
        masterCaseId: masterCase.id,
        channel: 'EMAIL',
        recipient: 'board@example.test',
        status: 'SENT',
        externalMessageId: 'msg_test_abc',
      },
    });

    const payload = JSON.stringify({ type: 'email.bounced', data: { email_id: 'msg_test_abc' } });
    const headers = signHeaders('msg_test_abc', new Date(), payload, process.env.RESEND_WEBHOOK_SECRET!);
    const request = new Request('http://localhost/api/webhooks/resend', {
      method: 'POST',
      body: payload,
      headers,
    });

    const response = await POST(request as unknown as NextRequest);
    expect(response.status).toBe(200);

    const updated = await prisma.wioaCommunication.findUniqueOrThrow({ where: { id: comm.id } });
    expect(updated.status).toBe('BOUNCED');

    // Resend/Svix don't guarantee exactly-once delivery — the same event arriving twice must not
    // error or leave the row in a different state.
    const secondRequest = new Request('http://localhost/api/webhooks/resend', {
      method: 'POST',
      body: payload,
      headers,
    });
    const secondResponse = await POST(secondRequest as unknown as NextRequest);
    expect(secondResponse.status).toBe(200);
    const stillUpdated = await prisma.wioaCommunication.findUniqueOrThrow({ where: { id: comm.id } });
    expect(stillUpdated.status).toBe('BOUNCED');
  });

  it('no-ops when no row matches the message id', async () => {
    const payload = JSON.stringify({ type: 'email.bounced', data: { email_id: 'msg_no_match' } });
    const headers = signHeaders('msg_no_match', new Date(), payload, process.env.RESEND_WEBHOOK_SECRET!);
    const request = new Request('http://localhost/api/webhooks/resend', {
      method: 'POST',
      body: payload,
      headers,
    });
    const response = await POST(request as unknown as NextRequest);
    expect(response.status).toBe(200); // doesn't throw, doesn't 500
  });

  it('ignores an event type it does not track (e.g. email.delivered)', async () => {
    const learnerId = fakeUserId();
    const masterCase = await createWioaMasterCase({ learnerId });
    const comm = await prisma.wioaCommunication.create({
      data: {
        learnerId,
        masterCaseId: masterCase.id,
        channel: 'EMAIL',
        recipient: 'board@example.test',
        status: 'SENT',
        externalMessageId: 'msg_delivered_1',
      },
    });

    const payload = JSON.stringify({ type: 'email.delivered', data: { email_id: 'msg_delivered_1' } });
    const headers = signHeaders('msg_delivered_1', new Date(), payload, process.env.RESEND_WEBHOOK_SECRET!);
    const request = new Request('http://localhost/api/webhooks/resend', {
      method: 'POST',
      body: payload,
      headers,
    });
    const response = await POST(request as unknown as NextRequest);
    expect(response.status).toBe(200);

    const unchanged = await prisma.wioaCommunication.findUniqueOrThrow({ where: { id: comm.id } });
    expect(unchanged.status).toBe('SENT'); // untouched — not an event this route acts on
  });

  it('returns 401 and changes nothing when the signature is missing/invalid', async () => {
    const learnerId = fakeUserId();
    const masterCase = await createWioaMasterCase({ learnerId });
    const comm = await prisma.wioaCommunication.create({
      data: {
        learnerId,
        masterCaseId: masterCase.id,
        channel: 'EMAIL',
        recipient: 'board@example.test',
        status: 'SENT',
        externalMessageId: 'msg_bad_sig',
      },
    });

    const payload = JSON.stringify({ type: 'email.bounced', data: { email_id: 'msg_bad_sig' } });
    const request = new Request('http://localhost/api/webhooks/resend', {
      method: 'POST',
      body: payload,
      headers: {
        'svix-id': 'msg_bad_sig',
        'svix-timestamp': String(Math.floor(Date.now() / 1000)),
        'svix-signature': 'v1,bogus',
      },
    });
    const response = await POST(request as unknown as NextRequest);
    expect(response.status).toBe(401);

    const unchanged = await prisma.wioaCommunication.findUniqueOrThrow({ where: { id: comm.id } });
    expect(unchanged.status).toBe('SENT');
  });
});
