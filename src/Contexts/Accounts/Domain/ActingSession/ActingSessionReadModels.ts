/** The administrator's open acting session, as they read it (ADR 124): whom they act as, why, and until when. */
export interface ActingSessionView {
  id: string;
  accountId: string;
  accountEmail: string | null;
  reason: string;
  startedAt: string;
  endsAt: string;
}
