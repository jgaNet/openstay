/** Where an approval stands: asked and waiting for the person, granted and waiting for the operation, spent, or past its expiry. */
export type ApprovalStatus = 'requested' | 'granted' | 'used' | 'expired';

/** An approval as the person reads it on their page, and as an agent is answered it: which operation, on which intention, bound by which digest, asked by which client. */
export interface ApprovalView {
  id: string;
  operation: string;
  intentionId: string;
  digest: string;
  /** The client that asked, acting for the account (ADR 104), or null when the person asked themselves. */
  client: { id: string; name: string | null } | null;
  requestedAt: string;
  expiresAt: string;
  grantedAt: string | null;
  usedAt: string | null;
  status: ApprovalStatus;
}
