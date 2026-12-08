import { IResult } from '@Architecture/Domain';

import { Broadcast } from '@Contexts/Messaging/Domain/Broadcast/Broadcast';

/** The broadcasts, saved once and never changed (ADR 132). */
export interface IBroadcastRepository {
  findById(id: string): Promise<Broadcast | null>;
  save(broadcast: Broadcast): Promise<IResult<undefined>>;
}
