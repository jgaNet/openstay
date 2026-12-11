import { CommandEvent } from '@Architecture/Domain';

/**
 * At startup, the composition root asks Accounts to give its welcome stamp to every open account that has none: those made before the
 * stamp existed (ADR 145). Nobody calls it: no route and no policy builds it, so it has no caller to require.
 */
export class WelcomeAccountsCommandEvent extends CommandEvent<Record<string, never>> {}
