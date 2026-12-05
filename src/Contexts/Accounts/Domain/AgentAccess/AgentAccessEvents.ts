import { DomainEvent } from '@Architecture/Domain';

/** A client acted for the account for the first time (ADR 104): from now on the account sees it among its agents. */
export class AgentAccessGrantedEvent extends DomainEvent<{
  accessId: string;
  accountId: string;
  clientId: string;
  scopes: string[];
}> {}

/** A later call of the client carried scopes the account had not lent it before; the access now records them all. */
export class AgentScopesWidenedEvent extends DomainEvent<{
  accessId: string;
  accountId: string;
  clientId: string;
  scopes: string[];
}> {}

/** The account revoked the client's access: every call of the pair is refused from then on, and the provider is asked to forget the grant. */
export class AgentAccessRevokedEvent extends DomainEvent<{
  accessId: string;
  accountId: string;
  clientId: string;
  by: string;
  at: string;
}> {}
