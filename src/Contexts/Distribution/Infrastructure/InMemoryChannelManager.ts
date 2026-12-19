import { IResult, Result } from '@Architecture/Domain';

import { IChannelManager, ReservationMessage } from '@Contexts/Distribution/Application/Ports/IChannelManager';
import { ChannelManagerDidNotAnswer } from '@Contexts/Distribution/Domain/Connection/ConnectionExceptions';

/**
 * A channel manager in memory, for the specs and a server with none: it keeps every reservation it took, in order, and does not answer
 * while `failing` is more than 0, one attempt fewer each time; `attempts` counts every call, taken or not.
 */
export class InMemoryChannelManager implements IChannelManager {
  readonly told: ReservationMessage[] = [];
  failing = 0;
  attempts = 0;

  async tell(reservation: ReservationMessage): Promise<IResult<'told' | 'unconfigured'>> {
    this.attempts += 1;
    if (this.failing > 0) {
      this.failing -= 1;
      return Result.fail(new ChannelManagerDidNotAnswer('the channel manager did not answer'));
    }
    this.told.push({ ...reservation });
    return Result.ok('told');
  }
}
