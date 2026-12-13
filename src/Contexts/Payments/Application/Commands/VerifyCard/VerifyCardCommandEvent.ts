import { CommandEvent } from '@Architecture/Domain';

/**
 * Asks for the signed-in traveller's card to be verified at the provider, never charged (the free-hosting storm). `returnTo` is the path
 * on Port Ouvert's site the provider's page sends them back to; the home page when it is left out.
 * `another` asks a traveller whose card is verified to verify another one, when the provider could not hold a deposit on the first (the
 * event-venues storm).
 */
export class VerifyCardCommandEvent extends CommandEvent<{ returnTo?: string; another?: boolean }> {}
