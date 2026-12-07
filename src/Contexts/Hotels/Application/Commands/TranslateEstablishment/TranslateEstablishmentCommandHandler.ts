import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { actorIn } from '@Contexts/Hotels/Application/Actors';
import { establishmentOf } from '@Contexts/Hotels/Application/Loading';
import { IEstablishmentActors } from '@Contexts/Hotels/Application/Ports/IEstablishmentActors';
import {
  checkEstablishmentDescription,
  checkEstablishmentTranslationLanguage,
} from '@Contexts/Hotels/Domain/Establishment/EstablishmentRules';
import { IEstablishmentRepository } from '@Contexts/Hotels/Domain/Establishment/Ports/IEstablishmentRepository';

import { TranslateEstablishmentCommandEvent } from './TranslateEstablishmentCommandEvent';

/**
 * Writes an establishment's description in a language, as the owner or a manager of its organisation (the hotel-translations storm,
 * ADR 126). Its answer is the establishment's id.
 */
export class TranslateEstablishmentCommandHandler extends CommandHandler<TranslateEstablishmentCommandEvent> {
  constructor(
    private readonly establishments: IEstablishmentRepository,
    private readonly actors: IEstablishmentActors,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: TranslateEstablishmentCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const by = requireSignedIn(context, 'Hotels');
    if (by.isFailure()) return by;

    const establishment = await establishmentOf(this.establishments, payload.establishmentId);
    if (establishment.isFailure()) return establishment;

    const language = checkEstablishmentTranslationLanguage(payload.language);
    if (language.isFailure()) return language;
    const description = checkEstablishmentDescription(payload.description);
    if (description.isFailure()) return description;

    const translated = establishment.data.translate(
      await actorIn(establishment.data.organisationId, by.data, this.actors),
      { language: language.data, description: description.data },
      this.clock(),
    );
    if (translated.isFailure()) return translated;

    const saved = await this.establishments.save(establishment.data);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(establishment.data, context);
    return Result.ok({ id: translated.data });
  }
}
