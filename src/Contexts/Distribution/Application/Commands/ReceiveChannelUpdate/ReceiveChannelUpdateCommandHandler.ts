import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';

import { IRoomTypes } from '@Contexts/Distribution/Application/Ports/IRoomTypes';
import { ChannelPriceReference } from '@Contexts/Distribution/Domain/Connection/ChannelPriceBounds';
import { IConnectionRepository } from '@Contexts/Distribution/Domain/Connection/Ports/IConnectionRepository';

import { ReceiveChannelUpdateCommandEvent } from './ReceiveChannelUpdateCommandEvent';

/**
 * Receives what the channel manager sent about a property (ADR 151, webhooks-as-they-come). Anyone may ask for it: the channel manager
 * is nobody signed in, and its key, checked at the transport, is what holds the request. The property is known by the hotel code
 * Akoste gave its connection (ADR 162), which only the host who was given it can have entered in the channel manager: the connection
 * with that code, proven by it if it was pending, says it by room type and night, or records it on its activity and applies it to
 * nothing; an update with a code no connection has is applied to nothing, and only logged. The prices are held to each room type's own nightly price, read from Hotels
 * when the update comes (ADR 156). Answers `{ nights }`, how many nights were said.
 */
export class ReceiveChannelUpdateCommandHandler extends CommandHandler<ReceiveChannelUpdateCommandEvent> {
  static readonly anonymous = true;

  constructor(
    private readonly connections: IConnectionRepository,
    private readonly clock: Clock,
    private readonly roomTypes: IRoomTypes,
  ) {
    super();
  }

  async execute({ payload }: ReceiveChannelUpdateCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { channel, updates } = payload;
    const at = this.clock();
    let nights = 0;
    for (const update of updates) {
      const connection = await this.connections.findByHotelCode(channel, update.hotelCode);
      if (!connection) {
        // The code is a secret: it is not written to the log.
        context.logger?.warn(
          `An update of ${channel} (request ${update.requestId}) with a hotel code no connection has`,
          {
            traceId: context.traceId,
          },
        );
        continue;
      }

      const establishment = await this.roomTypes.ofEstablishment(connection.establishmentId);
      const prices = new Map<string, ChannelPriceReference>(
        (establishment?.roomTypes ?? []).map(each => [
          each.id,
          { nightlyPrice: each.nightlyPrice, currency: each.currency },
        ]),
      );
      nights += connection.receive(update, at, prices);
      const saved = await this.connections.save(connection);
      if (saved.isFailure()) return saved;
      this.publishDomainEvents(connection, context);
    }
    return Result.ok({ nights });
  }
}
