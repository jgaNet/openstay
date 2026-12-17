import { TermsStanding } from '@Contexts/Experiences/Domain/Experience/AcceptedTerms';
import { Permission } from '@Contexts/Experiences/Domain/Experience/Organiser';

/**
 * Who organises an experience, whether they may publish one, and who is an administrator: Accounts' facts (ADR 26, ADR 96, ADR 154), asked in Experiences' words
 * through this port Experiences owns, answered by an adapter over Accounts' read model (the experience-catalog storm), as Listings asks
 * of its collaborators. Each answer is read when the command or the query runs, never cached (ADR 27).
 */
export interface IExperienceOrganisers {
  /** What the account is to the organisation: its owner, a manager, a viewer, or null when it is none of them or there is none. */
  permissionIn(accountId: string, organisationId: string): Promise<Permission | null>;
  /** The organisations the account owns or is a member of; its experiences are read through them. */
  organisationIdsOf(accountId: string): Promise<string[]>;
  /** The terms in force and the version the account accepted (request 98). */
  termsOf(accountId: string): Promise<TermsStanding>;
  /** Whether the account is an administrator, who reinstates an experience moderation suspended and reads it while it is. */
  isAdministrator(accountId: string): Promise<boolean>;
}
