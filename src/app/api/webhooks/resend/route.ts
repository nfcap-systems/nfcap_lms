import { NextResponse, type NextRequest } from 'next/server';
import { Webhook } from 'svix';
import { prisma } from '@/lib/prisma';

/** The installed `svix` version's `Webhook.verify()` always returns `undefined` on success (it
 * hardcodes `jsonParse: false` internally) and throws on a bad signature — it never hands back
 * the parsed body, unlike the shape its own types suggest. Parse `payload` ourselves once
 * `verify()` confirms it wasn't tampered with. */
export function verifyResendSignature(
  payload: string,
  headers: { 'svix-id': string; 'svix-timestamp': string; 'svix-signature': string },
  secret: string,
): unknown | null {
  try {
    new Webhook(secret).verify(payload, headers);
    return JSON.parse(payload);
  } catch {
    return null;
  }
}

export async function POST(request: NextRequest) {
  const secret = process.env.RESEND_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ error: 'Not configured' }, { status: 500 });

  const payload = await request.text();
  const event = verifyResendSignature(
    payload,
    {
      'svix-id': request.headers.get('svix-id') ?? '',
      'svix-timestamp': request.headers.get('svix-timestamp') ?? '',
      'svix-signature': request.headers.get('svix-signature') ?? '',
    },
    secret,
  );
  if (!event) return NextResponse.json({ error: 'Invalid signature' }, { status: 401 });

  // event shape per Resend's webhook docs: { type: string, data: { email_id: string, ... } }
  const { type, data } = event as { type?: string; data?: { email_id?: string } };
  const messageId = data?.email_id;
  if (!messageId) return NextResponse.json({ ok: true });

  let status: 'BOUNCED' | 'COMPLAINED' | null = null;
  if (type === 'email.bounced') status = 'BOUNCED';
  else if (type === 'email.complained') status = 'COMPLAINED';
  if (!status) return NextResponse.json({ ok: true }); // event type we don't track — no-op

  // updateMany, not update — a clean no-op when no row matches, covering both "event for a
  // message id we never stored" and "duplicate webhook delivery, already updated" without a
  // lookup-then-branch.
  await prisma.wioaCommunication.updateMany({
    where: { externalMessageId: messageId },
    data: { status, failureReason: `Resend reported ${type}` },
  });

  return NextResponse.json({ ok: true });
}
