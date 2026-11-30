import { Id } from '@Architecture/Domain';

/** What an account is to an organisation, as Accounts answers it: its owner, a manager, a viewer, or nothing (`null`). */
export type Permission = 'owner' | 'manager' | 'viewer';

/**
 * Who acts on an establishment or a room type: the account, and what it is to the organisation the establishment belongs to, read
 * when the command runs (ADR 27). The owner and the managers change; the viewers read; anyone else does neither.
 */
export interface EstablishmentActor {
  readonly id: Id;
  readonly permission: Permission | null;
}

/** Whether the actor opens and changes the organisation's establishments and their room types: its owner or one of its managers. */
export function mayChange(actor: EstablishmentActor): boolean {
  return actor.permission === 'owner' || actor.permission === 'manager';
}

/** Whether the actor reads what the organisation has not published: its owner, a manager or a viewer. */
export function mayRead(actor: EstablishmentActor): boolean {
  return actor.permission !== null;
}
