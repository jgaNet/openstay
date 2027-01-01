import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, NotFoundException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { requireSignedIn } from '@SharedKernel/Application/Guards';

import { IAgendaRepository } from '@Contexts/Trips/Domain/Agenda/Ports/IAgendaRepository';
import { IVisitGuideRepository } from '@Contexts/Trips/Domain/VisitGuide/Ports/IVisitGuideRepository';
import { VisitGuide } from '@Contexts/Trips/Domain/VisitGuide/VisitGuide';

import { SaveEntryGuideCommandEvent } from './SaveEntryGuideCommandEvent';

/**
 * The owner of an agenda writes the guide of one of its entries (ADR 243), as a member writes a visit's: the first writes it, the next
 * revise it, all of it at once; the same guide sent again saves nothing and answers the same version. Answers the guide's id and its
 * version. Refused an entry not found, InvalidGuide, GuideChanged. A first guide keeps the card its entry was kept from.
 */
export class SaveEntryGuideCommandHandler extends CommandHandler<SaveEntryGuideCommandEvent> {
  constructor(
    private readonly agendas: IAgendaRepository,
    private readonly guides: IVisitGuideRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute({ payload }: SaveEntryGuideCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const caller = requireSignedIn(context, 'Trips');
    if (caller.isFailure()) return caller;
    const by = caller.data.value;
    const at = this.clock();

    const agenda = await this.agendas.findByOwner(by);
    const entry = agenda?.toSnapshot().entries.find(e => e.id === payload.entryId);
    if (!entry) return Result.fail(new NotFoundException('Trips', 'Agenda entry not found'));

    const found = await this.guides.findByVisit(entry.id);
    if (found && found.ownerId !== by) return Result.fail(new NotFoundException('Trips', 'Agenda entry not found'));
    let guide: VisitGuide;
    let version: number;
    if (found) {
      const revised = found.revise({ by, guide: payload.guide, expectedVersion: payload.expectedVersion, at });
      if (revised.isFailure()) return revised;
      if (!revised.data.changed) return Result.ok({ id: found.id, version: revised.data.version });
      [guide, version] = [found, revised.data.version];
    } else {
      const written = VisitGuide.write({
        ownerId: by,
        visitId: entry.id,
        by,
        guide: payload.guide,
        expectedVersion: payload.expectedVersion,
        sourceId: entry.sourceId ?? null,
        at,
      });
      if (written.isFailure()) return written;
      [guide, version] = [written.data, 1];
    }

    const saved = await this.guides.save(guide);
    if (saved.isFailure()) return saved;
    this.publishDomainEvents(guide, context);
    return Result.ok({ id: guide.id, version });
  }
}
