import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { actorIn } from '@Contexts/Hotels/Application/Actors';
import { IEstablishmentActors } from '@Contexts/Hotels/Application/Ports/IEstablishmentActors';
import { IUnitListings } from '@Contexts/Hotels/Application/Ports/IUnitListings';
import { Establishment } from '@Contexts/Hotels/Domain/Establishment/Establishment';
import {
  checkDetails,
  checkEstablishmentLanguage,
  checkPlace,
} from '@Contexts/Hotels/Domain/Establishment/EstablishmentRules';
import { IEstablishmentRepository } from '@Contexts/Hotels/Domain/Establishment/Ports/IEstablishmentRepository';

import { OpenEstablishmentCommandEvent } from './OpenEstablishmentCommandEvent';

/**
 * Opens an establishment for an organisation, as its owner or one of its managers, when its owner declared its trader information:
 * Accounts says both, read now (ADR 27, ADR 80). It is opened only in a country a listing may be in, as Listings says it, read now
 * (the room-type-description storm). The answer is the new establishment's id.
 */
export class OpenEstablishmentCommandHandler extends CommandHandler<OpenEstablishmentCommandEvent> {
  constructor(
    private readonly establishments: IEstablishmentRepository,
    private readonly actors: IEstablishmentActors,
    private readonly listings: IUnitListings,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: OpenEstablishmentCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Hotels');
    if (by.isFailure()) return by;

    const organisation = await this.actors.organisation(payload.organisationId);
    if (!organisation) return Result.fail(new NotFoundException('Hotels', 'Organisation not found'));

    const details = checkDetails({ ...payload, receptionHours: payload.receptionHours ?? null });
    if (details.isFailure()) return details;
    const place = checkPlace({ ...payload, currency: payload.currency ?? 'EUR' });
    if (place.isFailure()) return place;

    const language = checkEstablishmentLanguage(payload.language);
    if (language.isFailure()) return language;

    const opened = Establishment.open({
      organisation,
      by: await actorIn(organisation.id, by.data, this.actors),
      details: details.data,
      place: place.data,
      countries: await this.listings.countries(),
      language: language.data,
      at: this.clock(),
    });
    if (opened.isFailure()) return opened;

    const saved = await this.establishments.save(opened.data);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(opened.data, context);
    return Result.ok({ id: opened.data._id.value });
  }
}
