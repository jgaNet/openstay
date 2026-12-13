import { CommandEvent } from '@Architecture/Domain';

/**
 * The signed-in host proposes the IBAN and the holder they will be paid on directly, to be set once the person has read the proposal
 * on Port Ouvert's page and approved it (ADR 100). The values are the domain's to refuse; the proposal's id is the operation's result.
 */
export class ProposeBankDetailsCommandEvent extends CommandEvent<{ iban: string; holder: string }> {}
