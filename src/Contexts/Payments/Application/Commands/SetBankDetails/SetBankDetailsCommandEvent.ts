import { CommandEvent } from '@Architecture/Domain';

/**
 * The signed-in host sets the IBAN they are paid on directly, and the name of its holder (ADR 72), with their current password
 * (ADR 156). The values are the domain's to refuse, so the request is accepted and its answer is the operation's.
 */
export class SetBankDetailsCommandEvent extends CommandEvent<{ iban: string; holder: string; password: string }> {}
