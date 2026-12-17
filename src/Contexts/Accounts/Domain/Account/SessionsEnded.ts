import { DomainEvent } from '@Architecture/Domain';

/** The person ended every session of the account: every token issued before is refused from then on (ADR 155). */
export class SessionsEndedEvent extends DomainEvent<{ accountId: string; at: string }> {}
