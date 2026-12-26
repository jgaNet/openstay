import { DomainEvent, Exception } from '@Architecture/Domain';

/**
 * A temporary password (ADR 237) is twelve characters a person can type from an email, without those read for one another (0 and
 * O, 1, l and I): proposed by a port, checked here, and kept only as its hash, like any password.
 */
export const TEMPORARY_PASSWORD_FORMAT = /^[A-HJ-NP-Za-km-z2-9]{12}$/;

/** A temporary password works for seven days from when it is given (ADR 237). */
export const TEMPORARY_PASSWORD_DAYS = 7;

/** What a member's invitation to a trip says, as Trips announced it (ADR 237): it passes through Accounts to the email. */
export interface TripInvitation {
  /** The invitation's id, made by Trips: the notice is built on it. */
  id: string;
  invitedBy: string;
  invitedByName: string;
  tripName: string;
  invitationUrl: string;
}

/**
 * An account was invited to a trip (ADR 237), with the temporary password it signs in with once when it has none of its own,
 * and when that stops working; Accounts announces it, and Notifications sends it.
 */
export class AccountInvitedEvent extends DomainEvent<
  TripInvitation & { accountId: string; temporaryPassword: string | null; expiresAt: string | null }
> {}

/** An invited account replaced its temporary password with its own (ADR 237): its email is verified, its sessions end. */
export class TemporaryPasswordReplacedEvent extends DomainEvent<{ accountId: string; at: string }> {}

/** The temporary password the port proposed is not of its shape: the source proposed what the domain does not keep. */
export class MalformedTemporaryPassword extends Exception {
  constructor() {
    super({
      service: 'Accounts',
      type: 'MalformedTemporaryPassword',
      message: 'A temporary password is 12 letters and digits',
    });
  }
}

/** The temporary password is right, and opens nothing until it is replaced (ADR 237). */
export class PasswordChangeRequired extends Exception {
  constructor() {
    super({
      service: 'Accounts',
      type: 'PasswordChangeRequired',
      message: 'This password is temporary: choose your own to sign in',
    });
  }
}

/** The temporary password is right, and its seven days are over (ADR 237): a new invitation, or a reset, gives another. */
export class TemporaryPasswordExpired extends Exception {
  constructor() {
    super({
      service: 'Accounts',
      type: 'TemporaryPasswordExpired',
      message: 'This temporary password has expired: ask for a new one',
    });
  }
}
