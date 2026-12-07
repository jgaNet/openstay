import { EventHandler, ExecutionContext, publishIntegrationEvent } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { RoomTypeTranslatedIntegrationEvent } from '@SharedKernel/Application/IntegrationEvents/HotelsIntegrationEvents';

import { RoomTypeTranslatedEvent } from '@Contexts/Hotels/Domain/RoomType/RoomTypeEvents';

/**
 * The policy on a room type written in a language (the hotel-translations storm, ADR 126): said to Listings as RoomTypeTranslated, with
 * the type's name and description there and the units it had, so that Listings writes each unit as TranslateListing would. The fact goes
 * out through the outbox, with the reaction's transaction.
 */
export class RoomTypeTranslatedHandler extends EventHandler<RoomTypeTranslatedEvent> {
  async execute(event: RoomTypeTranslatedEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { roomTypeId, unitIds, language, name, description, at } = event.payload;
    publishIntegrationEvent(
      RoomTypeTranslatedIntegrationEvent.set({ roomTypeId, unitIds, language, name, description, at }),
      context,
    );
    return Result.ok();
  }
}
