import { CommandEvent } from '@Architecture/Domain';

/**
 * Asks for the signed-in traveller's card to be verified at the provider, never charged (the free-hosting storm). `returnTo` is the path
 * on OpenStay's site the provider's page sends them back to; the home page when it is left out.
 */
export class VerifyCardCommandEvent extends CommandEvent<{ returnTo?: string }> {}
