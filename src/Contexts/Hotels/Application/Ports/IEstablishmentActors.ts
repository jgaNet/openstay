import { Permission } from '@Contexts/Hotels/Domain/Actor';
import { OrganisationStanding } from '@Contexts/Hotels/Domain/Establishment/Establishment';

/**
 * Who may act on an organisation's establishments, and whether the organisation may have one: Accounts' facts (ADR 26, ADR 80), asked in
 * Hotels' words through this port Hotels owns, answered by an adapter over Accounts' read model (the hotels storm). Each answer is read
 * when the command or the query runs, never cached (ADR 27).
 */
export interface IEstablishmentActors {
  /** The organisation, its owner and whether the owner declared its trader information; null when there is no such organisation. */
  organisation(organisationId: string): Promise<OrganisationStanding | null>;
  /** What the account is to the organisation: its owner, a manager, a viewer, or null when it is none of them. */
  permissionIn(accountId: string, organisationId: string): Promise<Permission | null>;
  /** The organisations the account owns or is a member of, the most recently created first. */
  organisationIdsOf(accountId: string): Promise<string[]>;
}
