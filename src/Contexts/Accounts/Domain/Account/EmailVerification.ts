import { DomainEvent } from '@Architecture/Domain';

/** The wrong codes after which the code asked for is spent: even the right one is refused until a new code is asked for (request 76). */
export const WRONG_CODE_LIMIT = 5;

/** A code is six digits, as a string. The port proposes it; the aggregate checks the shape and keeps it. */
export const EMAIL_CODE_FORMAT = /^\d{6}$/;

/**
 * The code an account waits to verify its email with (request 76): made by the aggregate when it is asked for, kept until it is
 * spent (verified, or five wrong codes), expired, or replaced by a new one.
 */
export interface PendingEmailCode {
  /** The id of the request the code belongs to, made when the code is: one per request. */
  id: string;
  code: string;
  /** The instant the code stops being valid, an ISO-8601 string. */
  expiresAt: string;
  /** The wrong codes given so far for this code: below WRONG_CODE_LIMIT while the code is kept. */
  wrongCodes: number;
}

/** An account asked for a code to verify its email: Accounts announces it, and Notifications sends the code (request 76). */
export class EmailVerificationRequestedEvent extends DomainEvent<{
  id: string;
  accountId: string;
  email: string;
  code: string;
}> {}

/** An account verified its email with the code it was sent (request 76). */
export class EmailVerifiedEvent extends DomainEvent<{ accountId: string; email: string; at: string }> {}

/**
 * An account changed its email; the new address is not verified (request 76). It carries the address it left, which is told of the
 * change, with the moment it happened and the id of the fact (ADR 155).
 */
export class EmailChangedEvent extends DomainEvent<{
  id: string;
  accountId: string;
  email: string;
  previousEmail: string;
  at: string;
}> {}
