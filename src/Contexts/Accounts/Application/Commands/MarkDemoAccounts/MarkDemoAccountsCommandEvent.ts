import { CommandEvent } from '@Architecture/Domain';

/**
 * The configuration names the demo accounts (DEMO_EMAILS): at startup, the composition root asks Accounts to mark each one that is a
 * host and not a demo account yet. Nobody calls it: no route and no policy builds it, so it has no caller to require.
 */
export class MarkDemoAccountsCommandEvent extends CommandEvent<{ emails: string[] }> {}
