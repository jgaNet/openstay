import { DomainEvent } from '@Architecture/Domain';

/** An account accepted a version of the terms (request 98). Recorded only when the accepted version changes. */
export class TermsAcceptedEvent extends DomainEvent<{ accountId: string; version: string }> {}
