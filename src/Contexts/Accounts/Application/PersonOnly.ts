import { ExecutionContext } from '@Architecture/Application';
import { Exception, IResult, Result } from '@Architecture/Domain';

/**
 * What only the person may do, never a client acting for them (ADR 104): grant or refuse an approval, change the email, close the
 * account, turn two-factor sign-in on or off, revoke an access, remove a link. The API declines an agent's token before any route,
 * and no tool exposes these commands; the handler refuses a delegated caller too, so that a tool or a channel added later cannot
 * let an agent approve its own operations or take the account.
 */
export class PersonRequired extends Exception {
  constructor() {
    super({
      service: 'Accounts',
      type: 'PersonRequired',
      message: 'Only the person may do this, never a client acting for them',
    });
  }
}

/**
 * Refuses a call made by a client under a delegation. Asked after `requireSignedIn`, which still says who the caller is: this only
 * says that the caller is the person themselves.
 */
export function refuseDelegated({ auth }: ExecutionContext): IResult<undefined> {
  return auth.clientId ? Result.fail(new PersonRequired()) : Result.ok();
}
