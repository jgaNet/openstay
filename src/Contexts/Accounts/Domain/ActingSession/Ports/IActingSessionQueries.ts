import { ActingSessionView } from '@Contexts/Accounts/Domain/ActingSession/ActingSessionReadModels';

/**
 * The acting sessions as read models (ADR 125): what the transport asks at each request made with a session's token, and what the
 * administrator reads of their open session. Never an aggregate. It lives in the Domain, where the transport may read it (ADR 3).
 */
export interface IActingSessionQueries {
  /** Whether the session is open at `at`: not ended, and before its end. False for a session that does not exist. */
  isOpen(sessionId: string, at: Date): Promise<boolean>;
  /** The administrator's session open at `at`, with the email of the account it acts as; null when none is. */
  findOpenViewOf(administratorId: string, at: Date): Promise<ActingSessionView | null>;
}
