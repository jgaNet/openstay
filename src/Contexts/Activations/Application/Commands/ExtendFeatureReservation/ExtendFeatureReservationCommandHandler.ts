import { CommandHandler, ExecutionContext, IOperation } from '@Architecture/Application';
import { IResult, NotAllowedException, Result } from '@Architecture/Domain';
import { Clock } from '@SharedKernel/Application/Clock';
import { Role } from '@SharedKernel/Domain';
import { runOnApproval } from '@SharedKernel/Application/Approvals';

import {
  FeatureNotReserved,
  UnknownFeature,
} from '@Contexts/Activations/Domain/FeatureActivation/FeatureActivationExceptions';
import { IFeatureActivationRepository } from '@Contexts/Activations/Domain/FeatureActivation/Ports/IFeatureActivationRepository';
import { ReservableFeatures } from '@Contexts/Activations/Domain/FeatureActivation/ReservableFeature';
import { IAdministrators } from '@Contexts/Activations/Application/Ports/IAdministrators';
import { IApprovals } from '@Contexts/Activations/Application/Ports/IApprovals';
import { activationDigestNow } from '@Contexts/Activations/Application/Commands/ActivationDigestNow';

import { ExtendFeatureReservationCommandEvent } from './ExtendFeatureReservationCommandEvent';

/**
 * An administrator extends a feature's running reservation (the feature-reservations storm): a new decision, held to twelve months from
 * its own date, ReservationTooLong otherwise, and to an end later than the current one, ReservationEndNotLater otherwise. Only an
 * administrator may. A feature never reserved is refused, FeatureNotReserved; one open, FeatureAlreadyOpen. Its beneficiaries are told
 * again thirty days before the new end. The result is the reservation now.
 */
export class ExtendFeatureReservationCommandHandler extends CommandHandler<ExtendFeatureReservationCommandEvent> {
  constructor(
    private readonly activations: IFeatureActivationRepository,
    private readonly features: ReservableFeatures,
    private readonly administrators: IAdministrators,
    private readonly clock: Clock,
    private readonly approvals: IApprovals,
  ) {
    super();
  }

  /** A decision asked with an approval (ADR 117) uses it first, for the activation as it is now, and gives it back when refused. */
  override async handle(
    operation: IOperation<ExtendFeatureReservationCommandEvent>,
  ): Promise<IOperation<ExtendFeatureReservationCommandEvent>> {
    const { feature, until } = operation.event.payload;
    const at = this.clock();
    return runOnApproval(
      operation,
      this.approvals,
      'ExtendFeatureReservation',
      { id: feature, arguments: { until } },
      () => activationDigestNow(this.activations, feature, at),
      at,
      each => super.handle(each),
    );
  }

  protected async guard(_: ExtendFeatureReservationCommandEvent, context: ExecutionContext): Promise<IResult<unknown>> {
    const { subjectId, role } = context.auth;
    if (!subjectId) return Result.fail(new NotAllowedException('Activations', 'Authentication required'));
    if (role === Role.ADMIN || (await this.administrators.isAdministrator(subjectId))) return Result.ok();
    return Result.fail(new NotAllowedException('Activations', 'Only an administrator extends a reservation'));
  }

  /** Runs once on its approval, ever, whatever crash or retry came between (ADR 203); any number of times without one. */
  protected override runKey(event: ExtendFeatureReservationCommandEvent): string | null {
    return event.payload.approvalId ?? null;
  }

  async execute(
    { payload }: ExtendFeatureReservationCommandEvent,
    context: ExecutionContext,
  ): Promise<IResult<unknown>> {
    // The guard let an administrator through: the caller is one.
    const adminId = context.auth.subjectId!;

    if (!this.features.some(each => each.name === payload.feature)) {
      return Result.fail(new UnknownFeature(payload.feature));
    }
    const activation = await this.activations.findByFeature(payload.feature);
    if (!activation) return Result.fail(new FeatureNotReserved(payload.feature));

    const extended = activation.extend(payload.until, { adminId: adminId, at: this.clock() });
    if (extended.isFailure()) return extended;

    const saved = await this.activations.save(activation);
    if (saved.isFailure()) return saved;

    this.publishDomainEvents(activation, context);
    const { until, beneficiaries } = activation.toSnapshot();
    return Result.ok({ feature: payload.feature, state: 'reserved', until, beneficiaries });
  }
}
