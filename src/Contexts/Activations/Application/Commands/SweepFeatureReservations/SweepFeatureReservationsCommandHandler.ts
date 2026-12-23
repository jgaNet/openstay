import { CommandHandler, ExecutionContext } from '@Architecture/Application';
import { IResult, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';

import { ENDING_NOTICE_DAYS } from '@Contexts/Activations/Domain/FeatureActivation/FeatureActivation';
import { IFeatureActivationRepository } from '@Contexts/Activations/Domain/FeatureActivation/Ports/IFeatureActivationRepository';

import { SweepFeatureReservationsCommandEvent } from './SweepFeatureReservationsCommandEvent';

const DAY_MS = 86_400_000;

/**
 * The leader's sweep of the reservations (the feature-reservations storm), at the one clock: each reservation that ends within thirty
 * days and was not told for its end is told, once per end date (FeatureReservationEnding), and each one whose date passed opens to
 * everyone at that date (FeatureOpened). Each activation is saved at the version it was read at, so an administrator's decision taken
 * meanwhile makes the sweep decide again on it. The result is how many were told and opened.
 */
export class SweepFeatureReservationsCommandHandler extends CommandHandler<SweepFeatureReservationsCommandEvent> {
  constructor(
    private readonly activations: IFeatureActivationRepository,
    private readonly clock: Clock,
  ) {
    super();
  }

  async execute(_: SweepFeatureReservationsCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const at = this.clock();
    const due = await this.activations.findReservedEndingBy(new Date(at.getTime() + ENDING_NOTICE_DAYS * DAY_MS));

    const swept = due.filter(activation => activation.sweep(at));
    for (const activation of swept) {
      const saved = await this.activations.save(activation);
      if (saved.isFailure()) return saved;
    }
    for (const activation of swept) this.publishDomainEvents(activation, context);

    const opened = swept.filter(activation => activation.stateAt(at) === 'open').length;
    return Result.ok({ told: swept.length - opened, opened });
  }
}
