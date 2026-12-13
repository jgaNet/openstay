import { ExecutionContext, QueryHandler } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';

import { IPushKeyQueries } from '@Contexts/Notifications/Domain/PushSubscription/Ports/IPushKeyQueries';
import { PushKeyView } from '@Contexts/Notifications/Domain/PushSubscription/ReadModels';

/**
 * The key a browser subscribes a device with (ADR 129). Anyone may ask for it: it is public, and a page asks before it knows who is
 * signed in. `publicKey` is null when Port Ouvert pushes nothing: the page then offers no push.
 */
export class GetPushKeyQueryHandler extends QueryHandler<IPushKeyQueries, void, IResult<PushKeyView>> {
  async execute(_: void, __: ExecutionContext): Promise<IResult<PushKeyView>> {
    return Result.ok(await this.queries.pushKey());
  }
}
