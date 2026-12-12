import { Permission } from '@Contexts/Distribution/Domain/Actor';

/**
 * Who may connect, map and read an establishment's connection: Accounts' fact (ADR 26, ADR 80), asked in Distribution's words through
 * this port Distribution owns, answered by an adapter over Accounts' read model (ADR 149), as Hotels asks it. Read when the command or
 * the query runs, never cached (ADR 27).
 */
export interface IEstablishmentActors {
  /** What the account is to the organisation: its owner, a manager, a viewer, or null when it is none of them. */
  permissionIn(accountId: string, organisationId: string): Promise<Permission | null>;
}
