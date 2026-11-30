import { DomainEvent } from '@Architecture/Domain';

/**
 * A subject the authorization server knows was linked to an account (ADR 103): from now on a token with that subject, from
 * that issuer, calls as the account.
 */
export class SubjectLinkedEvent extends DomainEvent<{
  linkId: string;
  accountId: string;
  issuer: string;
  subject: string;
}> {}

/** The account removed the link: a token with that subject proves nothing until it is linked again. */
export class SubjectUnlinkedEvent extends DomainEvent<{ linkId: string; accountId: string }> {}
