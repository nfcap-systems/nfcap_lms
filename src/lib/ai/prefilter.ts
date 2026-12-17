// Deterministic refusal for WIOA / funding / evidence / certification questions — no model call
// (board AI10q). The assistant only knows lesson text, so these are out of scope by design.
const OUT_OF_SCOPE =
  /\b(wioa|funding|funded|grants?|vouchers?|etpl|eligib\w*|workforce\s+board|evidence|certificates?|certif\w*|my\s+case|case\s+manager)\b/i;

export const OUT_OF_SCOPE_REPLY =
  "I can only help with what's in this lesson. For questions about funding, WIOA, evidence or certification, please contact your NFCAP coordinator.";

export function isOutOfScope(question: string): boolean {
  return OUT_OF_SCOPE.test(question);
}
