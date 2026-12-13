import { CommandEvent } from '@Architecture/Domain';

/** Asks to write `text`, as the Port Ouvert team, to an audience: chosen accounts, every host, every traveller or everyone (ADR 133). */
export class MessageAccountsCommandEvent extends CommandEvent<{
  audience: { kind: string; accountIds?: string[] };
  text: string;
  approvalId?: string;
}> {}
