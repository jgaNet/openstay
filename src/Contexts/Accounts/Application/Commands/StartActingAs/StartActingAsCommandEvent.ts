import { CommandEvent } from '@Architecture/Domain';

/**
 * Asks for the caller, an administrator, to act as the account for an hour, for the reason given (ADR 125); with the administrator's
 * approval when an assistant asks for it (ADR 158).
 */
export class StartActingAsCommandEvent extends CommandEvent<{
  accountId: string;
  reason: string;
  approvalId?: string;
}> {}
