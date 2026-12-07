import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { actorIn } from '@Contexts/Hotels/Application/Actors';
import { roomTypeOf } from '@Contexts/Hotels/Application/Loading';
import { IEstablishmentActors } from '@Contexts/Hotels/Application/Ports/IEstablishmentActors';
import { IRoomTypeRepository } from '@Contexts/Hotels/Domain/RoomType/Ports/IRoomTypeRepository';
import { checkRoomTypeText, checkTranslationLanguage } from '@Contexts/Hotels/Domain/RoomType/RoomTypeRules';

import { TranslateRoomTypeCommandEvent } from './TranslateRoomTypeCommandEvent';

/**
 * Writes a room type's name and description in a language, as the owner or a manager of its organisation (the hotel-translations storm,
 * ADR 126). Every unit of it is written the same way, by Listings, once RoomTypeTranslated is said; a unit added later is drafted with
 * it. Its answer is the type's id.
 */
export class TranslateRoomTypeCommandHandler extends CommandHandler<TranslateRoomTypeCommandEvent> {
  constructor(
    private readonly roomTypes: IRoomTypeRepository,
    private readonly actors: IEstablishmentActors,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: TranslateRoomTypeCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Hotels');
    if (by.isFailure()) return by;

    const roomType = await roomTypeOf(this.roomTypes, payload.establishmentId, payload.roomTypeId);
    if (roomType.isFailure()) return roomType;

    const language = checkTranslationLanguage(payload.language);
    if (language.isFailure()) return language;
    const text = checkRoomTypeText(payload);
    if (text.isFailure()) return text;

    const translated = roomType.data.translateType(
      await actorIn(roomType.data.organisationId, by.data, this.actors),
      { language: language.data, ...text.data },
      this.clock(),
    );
    if (translated.isFailure()) return translated;

    const saved = await this.roomTypes.save(roomType.data);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(roomType.data, context);
    return Result.ok({ id: translated.data });
  }
}
