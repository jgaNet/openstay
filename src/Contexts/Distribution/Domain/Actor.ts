import { Id } from '@Architecture/Domain';

/** What an account is to an organisation, as Accounts answers it: its owner, a manager, a viewer, or nothing (`null`). */
export type Permission = 'owner' | 'manager' | 'viewer';

/**
 * Who acts on an establishment's connection: the account, and what it is to the establishment's organisation, read when the command
 * runs (ADR 27). The owner and the managers connect, map, pause, resume and disconnect; the viewers read; anyone else neither.
 */
export interface ConnectionActor {
  readonly id: Id;
  readonly permission: Permission | null;
}

/** Whether the actor changes the organisation's connections: its owner or one of its managers. */
export function mayChange(actor: ConnectionActor): boolean {
  return actor.permission === 'owner' || actor.permission === 'manager';
}

/** Whether the actor reads the organisation's connections: its owner, a manager or a viewer. */
export function mayRead(actor: ConnectionActor): boolean {
  return actor.permission !== null;
}
