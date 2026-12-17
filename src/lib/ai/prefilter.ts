// Deterministic refusal for WIOA / funding / evidence / certification questions — no model call
// (board AI10q). The assistant only knows lesson text, so these are out of scope by design.
const OUT_OF_SCOPE =
  /\b(wioa|funding|funded|grants?|vouchers?|etpl|eligib\w*|workforce\s+board|evidence|certificates?|certif\w*|my\s+case|case\s+manager)\b/i;

export const OUT_OF_SCOPE_REPLY =
  'I can’t help with that. Contact your coordinator for WIOA and funding questions, or your trainer for evidence and certification.';

export function isOutOfScope(question: string): boolean {
  return OUT_OF_SCOPE.test(question);
}
