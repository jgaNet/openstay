import { createHash } from 'node:crypto';

import { DomainEvent, Exception } from '@Architecture/Domain';

/**
 * A token is 32 random bytes written in base64url, 43 characters (ADR 128): too long to be guessed, so the wrong ones are not
 * counted. The port proposes it; the aggregate checks its shape and keeps it.
 */
export const RESET_TOKEN_FORMAT = /^[A-Za-z0-9_-]{43}$/;

/** A link is asked for once a minute at most: a request sooner is answered the same way and sends nothing (ADR 128). */
export const RESET_REQUEST_INTERVAL_SECONDS = 60;

/**
 * The link an account waits for its new password through (ADR 128): made by the aggregate when it is asked for, kept until it is
 * used, expired, or replaced by a new one. The token itself is kept nowhere: only its hash (ADR 155), so that a copy of the database
 * sets no password.
 */
export interface PendingPasswordReset {
  /** The id of the request the link belongs to, made when it is: one per request. */
  id: string;
  /** The SHA-256 of the token the link carries, in hexadecimal (`resetTokenHash`). */
  tokenHash: string;
  /** The instant it was asked for, an ISO-8601 string: the next one may be asked for a minute later. */
  requestedAt: string;
  /** The instant it stops being valid, an ISO-8601 string. */
  expiresAt: string;
}

/** An account was asked for a new password: Accounts announces it, and Notifications sends the link (ADR 128). */
export class PasswordResetRequestedEvent extends DomainEvent<{
  id: string;
  accountId: string;
  token: string;
  expiresAt: string;
}> {}

/** An account set a new password through the link it was sent: every session before is signed out (ADR 128). */
export class PasswordResetEvent extends DomainEvent<{ id: string; accountId: string; at: string }> {}

/** The token the port proposed is not 43 base64url characters: the source proposed what the domain does not keep. */
export class MalformedPasswordResetToken extends Exception {
  constructor() {
    super({
      service: 'Accounts',
      type: 'MalformedPasswordResetToken',
      message: 'A reset token is 43 base64url characters',
    });
  }
}

/** The one refusal of a link that does not work: an unknown account, a wrong token, a link used, replaced or never asked for. */
export class InvalidPasswordResetLink extends Exception {
  constructor() {
    super({
      service: 'Accounts',
      type: 'InvalidPasswordResetLink',
      message: 'This link does not work: ask for a new one',
    });
  }
}

export class PasswordResetLinkExpired extends Exception {
  constructor() {
    super({
      service: 'Accounts',
      type: 'PasswordResetLinkExpired',
      message: 'This link has expired: ask for a new one',
    });
  }
}

/** What is kept of a token (ADR 155): its SHA-256, in hexadecimal. The token is 32 random bytes: no salt is needed. */
export function resetTokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** Whether two tokens are the same, taking as long whatever the first character that differs. */
export function sameToken(given: string, kept: string): boolean {
  if (given.length !== kept.length) return false;
  let difference = 0;
  for (let i = 0; i < kept.length; i++) difference |= given.charCodeAt(i) ^ kept.charCodeAt(i);
  return difference === 0;
}

/** A stored link is what the aggregate keeps: the hash of a token and two instants. */
export function isStoredReset(reset: PendingPasswordReset): boolean {
  return (
    typeof reset.id === 'string' &&
    reset.id.length > 0 &&
    typeof reset.tokenHash === 'string' &&
    /^[0-9a-f]{64}$/.test(reset.tokenHash) &&
    !Number.isNaN(Date.parse(reset.requestedAt)) &&
    !Number.isNaN(Date.parse(reset.expiresAt))
  );
}
