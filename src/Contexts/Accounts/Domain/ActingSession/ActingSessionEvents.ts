import { DomainEvent } from '@Architecture/Domain';

/**
 * An administrator started acting as an account (ADR 124): for an hour from `startedAt`, until `endsAt`, for the reason they gave.
 * The account is told, and the audit log keeps it.
 */
export class ActingStartedEvent extends DomainEvent<{
  sessionId: string;
  administratorId: string;
  accountId: string;
  reason: string;
  startedAt: string;
  endsAt: string;
}> {}

/** The administrator ended their session acting as the account before its hour was over (ADR 124); the audit log keeps it. */
export class ActingEndedEvent extends DomainEvent<{
  sessionId: string;
  administratorId: string;
  accountId: string;
  reason: string;
  endedAt: string;
}> {}
